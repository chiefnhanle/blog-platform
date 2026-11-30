import { Hono } from "hono";
import { CategoryError, cleanCategories, DEFAULT_CATEGORIES } from "../shared/categories";
import { tagCounts } from "../shared/tags";
import { LIMITS, type PostDetail, type Profile, type TagCount, type TimelineMonth } from "../shared/types";
import { endSession, isAdmin, requireAdmin, safeEqual, startSession } from "./auth";
import { getPost, getSettings, listComments, listPosts, setSetting } from "./db";
import type { Env } from "./env";
import { mediaUrl, newId, sha256Hex } from "./util";

const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

const api = new Hono<{ Bindings: Env }>();

function clientIp(req: Request) {
  return req.headers.get("cf-connecting-ip") ?? "local";
}

async function putImage(env: Env, file: File, folder: string): Promise<string> {
  const ext = IMAGE_TYPES[file.type];
  if (!ext) throw new Error("Unsupported image type");
  if (file.size > LIMITS.mediaBytes) throw new Error("Image is too large");
  const key = `${folder}/${crypto.randomUUID()}.${ext}`;
  await env.MEDIA.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  return key;
}

// ---------------------------------------------------------------- public

api.get("/profile", async (c) => {
  const origin = new URL(c.req.url).origin;
  const s = await getSettings(c.env.DB);
  const counts = await c.env.DB
    .prepare("SELECT COUNT(*) AS posts FROM posts")
    .first<{ posts: number }>();
  const profile: Profile = {
    handle: c.env.HANDLE,
    displayName: s.display_name || c.env.HANDLE,
    bio: s.bio ?? "",
    avatarUrl: s.avatar_key ? mediaUrl(origin, s.avatar_key) : null,
    headerUrl: s.header_key ? mediaUrl(origin, s.header_key) : null,
    postCount: counts?.posts ?? 0,
    joinedAt: s.joined_at ?? null,
    turnstileSiteKey: c.env.TURNSTILE_SITE_KEY,
    isAdmin: await isAdmin(c),
    categories: readCategories(s),
  };
  return c.json(profile);
});

function readCategories(s: Record<string, string>) {
  if (!s.categories) return DEFAULT_CATEGORIES;
  try {
    return cleanCategories(JSON.parse(s.categories));
  } catch {
    return DEFAULT_CATEGORIES;
  }
}

api.get("/posts", async (c) => {
  const origin = new URL(c.req.url).origin;
  return c.json(await listPosts(c.env.DB, origin, c.req.query("before") ?? null));
});

// Months that have posts, newest first: drives the timeline on the right.
api.get("/timeline", async (c) => {
  const { results } = await c.env.DB
    .prepare("SELECT substr(created_at, 1, 7) AS month, COUNT(*) AS count FROM posts GROUP BY month ORDER BY month DESC")
    .all<TimelineMonth>();
  return c.json(results);
});

// Every #tag used in a caption, most used first: feeds the composer's autocomplete.
// Tags live only in caption text, so count them here rather than in SQL.
api.get("/tags", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT content FROM posts WHERE content LIKE '%#%'").all<{ content: string }>();
  const tags: TagCount[] = tagCounts(results);
  return c.json(tags);
});

api.get("/posts/:id", async (c) => {
  const origin = new URL(c.req.url).origin;
  const post = await getPost(c.env.DB, origin, c.req.param("id"));
  if (!post) return c.json({ error: "Not found" }, 404);
  const detail: PostDetail = { post, comments: await listComments(c.env.DB, post.id, await isAdmin(c)) };
  return c.json(detail);
});

api.post("/posts/:id/comments", async (c) => {
  const postId = c.req.param("id");
  const body = await c.req.json<{ name?: string; body?: string; turnstileToken?: string }>().catch(() => null);
  const text = body?.body?.trim() ?? "";
  const name = body?.name?.trim().slice(0, LIMITS.commentName) || null;
  if (!text) return c.json({ error: "Comment can't be empty" }, 400);
  if (text.length > LIMITS.commentBody) return c.json({ error: "Comment is too long" }, 400);

  const exists = await c.env.DB.prepare("SELECT 1 FROM posts WHERE id = ?").bind(postId).first();
  if (!exists) return c.json({ error: "Not found" }, 404);

  // Bot check
  const verify = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({
      secret: c.env.TURNSTILE_SECRET_KEY,
      response: body?.turnstileToken ?? "",
      remoteip: clientIp(c.req.raw),
    }),
  }).then((r) => r.json<{ success: boolean }>());
  if (!verify.success) return c.json({ error: "Couldn't verify you're human, try again" }, 400);

  // Rate limit: 5 comments per 10 minutes per IP (stored hashed, never raw)
  const ipHash = await sha256Hex(`${clientIp(c.req.raw)}:${c.env.SESSION_SECRET}`);
  const recent = await c.env.DB
    .prepare("SELECT COUNT(*) AS n FROM comments WHERE ip_hash = ? AND created_at > ?")
    .bind(ipHash, new Date(Date.now() - 10 * 60_000).toISOString())
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= 5) return c.json({ error: "Slow down a little, try again in a few minutes" }, 429);

  const id = newId();
  await c.env.DB
    .prepare("INSERT INTO comments (id, post_id, author_name, body, ip_hash) VALUES (?, ?, ?, ?, ?)")
    .bind(id, postId, name, text, ipHash)
    .run();
  const comments = await listComments(c.env.DB, postId, false);
  return c.json(comments.find((x) => x.id === id), 201);
});

api.post("/posts/:id/like", async (c) => {
  const postId = c.req.param("id");
  const body = await c.req.json<{ visitorId?: string; liked?: boolean }>().catch(() => null);
  const visitorId = body?.visitorId ?? "";
  if (!/^[A-Za-z0-9-]{16,64}$/.test(visitorId) || typeof body?.liked !== "boolean") {
    return c.json({ error: "Bad request" }, 400);
  }
  const exists = await c.env.DB.prepare("SELECT 1 FROM posts WHERE id = ?").bind(postId).first();
  if (!exists) return c.json({ error: "Not found" }, 404);

  const visitorHash = await sha256Hex(`visitor:${visitorId}:${c.env.SESSION_SECRET}`);
  if (body.liked) {
    // Rate limit: 60 likes per 10 minutes per IP
    const ipHash = await sha256Hex(`${clientIp(c.req.raw)}:${c.env.SESSION_SECRET}`);
    const recent = await c.env.DB
      .prepare("SELECT COUNT(*) AS n FROM likes WHERE ip_hash = ? AND created_at > ?")
      .bind(ipHash, new Date(Date.now() - 10 * 60_000).toISOString())
      .first<{ n: number }>();
    if ((recent?.n ?? 0) >= 60) return c.json({ error: "Slow down a little" }, 429);
    await c.env.DB
      .prepare("INSERT OR IGNORE INTO likes (post_id, visitor_hash, ip_hash) VALUES (?, ?, ?)")
      .bind(postId, visitorHash, ipHash)
      .run();
  } else {
    await c.env.DB.prepare("DELETE FROM likes WHERE post_id = ? AND visitor_hash = ?").bind(postId, visitorHash).run();
  }
  const row = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM likes WHERE post_id = ?").bind(postId).first<{ n: number }>();
  return c.json({ likeCount: row?.n ?? 0 });
});

// ---------------------------------------------------------------- session

api.post("/login", async (c) => {
  if (!c.env.ADMIN_PASSWORD || !c.env.SESSION_SECRET) {
    return c.json({ error: "Server isn't configured: set the ADMIN_PASSWORD and SESSION_SECRET secrets" }, 503);
  }
  const ipHash = await sha256Hex(`${clientIp(c.req.raw)}:${c.env.SESSION_SECRET}`);
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const fails = await c.env.DB
    .prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE ip_hash = ? AND created_at > ?")
    .bind(ipHash, since)
    .first<{ n: number }>();
  if ((fails?.n ?? 0) >= 10) return c.json({ error: "Too many attempts, try again later" }, 429);
  const { password } = await c.req.json<{ password?: string }>().catch(() => ({ password: "" }));
  if (!c.env.ADMIN_PASSWORD || !(await safeEqual(password ?? "", c.env.ADMIN_PASSWORD))) {
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO login_attempts (ip_hash) VALUES (?)").bind(ipHash),
      c.env.DB.prepare("DELETE FROM login_attempts WHERE created_at < ?").bind(since),
    ]);
    return c.json({ error: "Wrong password" }, 401);
  }
  await startSession(c);
  return c.json({ ok: true });
});

api.post("/logout", (c) => {
  endSession(c);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- admin

api.use("/admin/*", requireAdmin);

api.post("/admin/media", async (c) => {
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return c.json({ error: "No file" }, 400);
  let key: string;
  try {
    key = await putImage(c.env, file, "media");
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
  const id = crypto.randomUUID();
  const num = (k: string) => (form.get(k) ? Number(form.get(k)) || null : null);
  await c.env.DB
    .prepare("INSERT INTO media (id, r2_key, content_type, width, height, kind) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, key, file.type, num("width"), num("height"), form.get("kind") === "page" ? "page" : "photo")
    .run();
  return c.json({ id, url: mediaUrl(new URL(c.req.url).origin, key) }, 201);
});

api.post("/admin/posts", async (c) => {
  const body = await c.req.json<{ content?: string; media?: { id: string; alt?: string }[] }>();
  const content = body.content?.trim() ?? "";
  const media = (body.media ?? []).slice(0, LIMITS.mediaPerPost);
  if (!content && media.length === 0) return c.json({ error: "Post is empty" }, 400);
  if (content.length > LIMITS.postContent) return c.json({ error: "Post is too long" }, 400);

  const id = newId();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO posts (id, content) VALUES (?, ?)").bind(id, content),
    ...media.map((m, i) =>
      c.env.DB
        .prepare("UPDATE media SET post_id = ?, alt = ?, position = ? WHERE id = ? AND post_id IS NULL")
        .bind(id, m.alt?.trim() || null, i, m.id),
    ),
  ]);
  const s = await getSettings(c.env.DB);
  if (!s.joined_at) await setSetting(c.env.DB, "joined_at", new Date().toISOString());

  return c.json(await getPost(c.env.DB, new URL(c.req.url).origin, id), 201);
});

api.delete("/admin/posts/:id", async (c) => {
  const id = c.req.param("id");
  const { results: media } = await c.env.DB
    .prepare("SELECT r2_key FROM media WHERE post_id = ?")
    .bind(id)
    .all<{ r2_key: string }>();
  const res = await c.env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(id).run();
  if (!res.meta.changes) return c.json({ error: "Not found" }, 404);
  if (media.length) await c.env.MEDIA.delete(media.map((m) => m.r2_key));
  return c.json({ ok: true });
});

api.patch("/admin/comments/:id", async (c) => {
  const { hidden } = await c.req.json<{ hidden: boolean }>();
  await c.env.DB.prepare("UPDATE comments SET hidden = ? WHERE id = ?").bind(hidden ? 1 : 0, c.req.param("id")).run();
  return c.json({ ok: true });
});

api.delete("/admin/comments/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

api.put("/admin/profile", async (c) => {
  const form = await c.req.formData();
  const displayName = form.get("displayName");
  const bio = form.get("bio");
  if (typeof displayName === "string") await setSetting(c.env.DB, "display_name", displayName.trim().slice(0, LIMITS.displayName));
  if (typeof bio === "string") await setSetting(c.env.DB, "bio", bio.trim().slice(0, LIMITS.bio));
  const old = await getSettings(c.env.DB);
  for (const field of ["avatar", "header"] as const) {
    const file = form.get(field);
    if (file instanceof File && file.size > 0) {
      try {
        const key = await putImage(c.env, file, "profile");
        await setSetting(c.env.DB, `${field}_key`, key);
        if (old[`${field}_key`]) await c.env.MEDIA.delete(old[`${field}_key`]);
      } catch (e) {
        return c.json({ error: (e as Error).message }, 400);
      }
    }
  }
  return c.json({ ok: true });
});

api.put("/admin/categories", async (c) => {
  const body = await c.req.json<{ categories?: unknown }>().catch(() => null);
  let categories;
  try {
    categories = cleanCategories(body?.categories);
  } catch (e) {
    if (e instanceof CategoryError) return c.json({ error: e.message }, 400);
    throw e;
  }
  await setSetting(c.env.DB, "categories", JSON.stringify(categories));
  return c.json(categories);
});

export default api;
