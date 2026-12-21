import { Hono, type Context } from "hono";
import { CategoryError, cleanCategories, DEFAULT_CATEGORIES } from "../shared/categories";
import { cleanCommentStyle, isPlain } from "../shared/commentStyle";
import { cleanLayout } from "../shared/layout";
import { cleanBlocks, fromPlainText, isImage, plainText, type Block } from "../shared/richtext";
import { cleanSocials, NO_SOCIALS, SocialError } from "../shared/socials";
import { LIMITS, OWNER_NAME, type ArtVideo, type OwnerPage, type OwnerPageName, type PostDetail, type Profile, type TimelineMonth } from "../shared/types";
import { endSession, isAdmin, requireAdmin, safeEqual, startSession } from "./auth";
import { getPost, getSettings, listComments, listPosts, setSetting, type Reader } from "./db";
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

/** Checks a Turnstile token with Cloudflare. */
async function isHuman(c: Context<{ Bindings: Env }>, token: unknown): Promise<boolean> {
  const verify = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({
      secret: c.env.TURNSTILE_SECRET_KEY,
      response: typeof token === "string" ? token : "",
      remoteip: clientIp(c.req.raw),
    }),
  }).then((r) => r.json<{ success: boolean }>());
  return verify.success;
}

/** A commenter's salted hash, from the random id their browser keeps to itself; null if it isn't one. */
async function commenterHash(env: Env, visitorId: unknown): Promise<string | null> {
  if (typeof visitorId !== "string" || !/^[A-Za-z0-9-]{16,64}$/.test(visitorId)) return null;
  return sha256Hex(`commenter:${visitorId}:${env.SESSION_SECRET}`);
}

/** Whether a visitor's name could pass for the owner's: "EoL", "e.o.l.", "Ｅｏｌ"… */
function isOwnerName(name: string): boolean {
  return name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") === OWNER_NAME.toLowerCase();
}

/** What's wrong with a comment's text, if anything. */
function commentProblem(text: string): string | null {
  if (!text) return "Comment can't be empty";
  return text.length > LIMITS.commentBody ? "Comment is too long" : null;
}

async function putImage(env: Env, file: File, folder: string): Promise<string> {
  const ext = IMAGE_TYPES[file.type];
  if (!ext) throw new Error("Unsupported image type");
  if (file.size > LIMITS.mediaBytes) throw new Error("Image is too large");
  const key = `${folder}/${crypto.randomUUID()}.${ext}`;
  await env.MEDIA.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  return key;
}

/**
 * A commenter's picture, sent as a JPEG data: URL. Anyone can send one, so the bytes
 * are checked too, not just what it says it is. Throws if it isn't acceptable.
 */
function readAvatar(value: unknown): Uint8Array | null {
  if (value === undefined || value === null) return null;
  const prefix = "data:image/jpeg;base64,";
  if (typeof value !== "string" || !value.startsWith(prefix)) throw new Error("Unsupported picture");
  if (value.length > prefix.length + Math.ceil(LIMITS.commentAvatarBytes / 3) * 4) throw new Error("Picture is too large");
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(value.slice(prefix.length)), (ch) => ch.charCodeAt(0));
  } catch {
    throw new Error("Unsupported picture");
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Error("Unsupported picture");
  return bytes;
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
    optionPhotos: Object.fromEntries(readOptionPhotos(s).map(({ tag, key }) => [tag, mediaUrl(origin, key)])),
    socials: readSocials(s),
  };
  return c.json(profile);
});

interface ArtRow {
  id: string;
  r2_key: string;
  poster_key: string | null;
}

/** The art page's video: a media row that belongs to no post, named by the art_media_id setting. */
async function getArtRow(env: Env): Promise<ArtRow | null> {
  return env.DB
    .prepare("SELECT m.id, m.r2_key, m.poster_key FROM settings s JOIN media m ON m.id = s.value WHERE s.key = 'art_media_id'")
    .first<ArtRow>();
}

function toArtVideo(row: ArtRow, origin: string): ArtVideo {
  return { url: mediaUrl(origin, row.r2_key), posterUrl: row.poster_key ? mediaUrl(origin, row.poster_key) : null };
}

/** Delete a video that's no longer on the art page (never one a post uses). */
async function deleteArtMedia(env: Env, row: ArtRow) {
  const res = await env.DB.prepare("DELETE FROM media WHERE id = ? AND post_id IS NULL").bind(row.id).run();
  if (res.meta.changes) await env.MEDIA.delete(row.poster_key ? [row.r2_key, row.poster_key] : [row.r2_key]);
}

api.get("/art", async (c) => {
  const row = await getArtRow(c.env);
  return c.json({ video: row ? toArtVideo(row, new URL(c.req.url).origin) : null });
});

// The about and contact pages: settings <page>_text (plain words) and <page>_rich (everything, as
// JSON). Pages saved before images could go among the text have one in <page>_image, shown first
// (and maybe no <page>_rich); saving one again moves it into <page>_rich.

function parseSetting(value: string | undefined): unknown {
  try {
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

export function readPageBlocks(s: Record<string, string>, page: OwnerPageName): Block[] {
  const rich = parseSetting(s[`${page}_rich`]);
  const blocks = rich ? cleanBlocks(rich) : fromPlainText(s[`${page}_text`] ?? "");
  const first = parseSetting(s[`${page}_image`]) as Record<string, unknown> | null;
  return first ? [...cleanBlocks([{ ...first, image: first.key }]), ...blocks] : blocks;
}

const toOwnerPage = (blocks: Block[]): OwnerPage => ({ text: plainText(blocks), blocks });

const imageKeys = (blocks: Block[]) => new Set(blocks.filter(isImage).map((b) => b.image));

for (const page of ["about", "contact"] as const) {
  api.get(`/${page}`, async (c) => c.json(toOwnerPage(readPageBlocks(await getSettings(c.env.DB), page))));
}

export function readSocials(s: Record<string, string>) {
  if (!s.socials) return NO_SOCIALS;
  try {
    return cleanSocials(JSON.parse(s.socials));
  } catch {
    return NO_SOCIALS;
  }
}

const OPTION_PHOTO = "option_photo:"; // settings keys: option_photo:<tag> = R2 key

function readOptionPhotos(s: Record<string, string>) {
  return Object.entries(s)
    .filter(([name]) => name.startsWith(OPTION_PHOTO))
    .map(([name, key]) => ({ tag: name.slice(OPTION_PHOTO.length), key }));
}

async function deleteOptionPhoto(env: Env, { tag, key }: { tag: string; key: string }) {
  await env.DB.prepare("DELETE FROM settings WHERE key = ?").bind(OPTION_PHOTO + tag).run();
  await env.MEDIA.delete(key);
}

function readCategories(s: Record<string, string>) {
  if (!s.categories) return DEFAULT_CATEGORIES;
  try {
    return cleanCategories(JSON.parse(s.categories));
  } catch {
    return DEFAULT_CATEGORIES;
  }
}

async function getReader(c: Context<{ Bindings: Env }>): Promise<Reader> {
  const [admin, s] = await Promise.all([isAdmin(c), getSettings(c.env.DB)]);
  return { admin, categoryTags: new Set(readCategories(s).flatMap((cat) => cat.options.map((o) => o.tag))) };
}

api.get("/posts", async (c) => {
  const origin = new URL(c.req.url).origin;
  return c.json(await listPosts(c.env.DB, origin, await getReader(c), c.req.query("before") ?? null));
});

// Months that have posts, newest first: drives the timeline on the right.
api.get("/timeline", async (c) => {
  const { results } = await c.env.DB
    .prepare("SELECT substr(created_at, 1, 7) AS month, COUNT(*) AS count FROM posts GROUP BY month ORDER BY month DESC")
    .all<TimelineMonth>();
  return c.json(results);
});

api.get("/posts/:id", async (c) => {
  const origin = new URL(c.req.url).origin;
  const reader = await getReader(c);
  const post = await getPost(c.env.DB, origin, reader, c.req.param("id"));
  if (!post) return c.json({ error: "Not found" }, 404);
  const detail: PostDetail = { post, comments: await listComments(c.env.DB, origin, post.id, reader.admin) };
  return c.json(detail);
});

api.post("/posts/:id/comments", async (c) => {
  const postId = c.req.param("id");
  const body = await c.req
    .json<{ name?: string; body?: string; avatar?: unknown; style?: unknown; replyTo?: unknown; visitorId?: unknown; turnstileToken?: string }>()
    .catch(() => null);
  const text = body?.body?.trim() ?? "";
  const name = body?.name?.trim().slice(0, LIMITS.commentName) || null;
  const problem = commentProblem(text);
  if (problem) return c.json({ error: problem }, 400);
  const owner = await isAdmin(c); // shown as OWNER_NAME
  if (!owner && name && isOwnerName(name)) return c.json({ error: "That name is taken" }, 400);
  const style = cleanCommentStyle(body?.style);
  let avatar: Uint8Array | null;
  try {
    avatar = readAvatar(body?.avatar);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }

  const exists = await c.env.DB.prepare("SELECT 1 FROM posts WHERE id = ?").bind(postId).first();
  if (!exists) return c.json({ error: "Not found" }, 404);

  // The comment being answered, if any. Replies go one level deep.
  let answered: { id: string; parent_id: string | null } | null = null;
  if (body?.replyTo !== undefined) {
    answered = await c.env.DB
      .prepare("SELECT id, parent_id FROM comments WHERE id = ? AND post_id = ? AND hidden = 0")
      .bind(String(body.replyTo), postId)
      .first<{ id: string; parent_id: string | null }>();
    if (!answered) return c.json({ error: "That comment is gone" }, 404);
  }
  const parentId = answered && (answered.parent_id ?? answered.id);
  const replyTo = answered?.parent_id ? answered.id : null;

  // Bot check
  if (!owner && !(await isHuman(c, body?.turnstileToken))) return c.json({ error: "Couldn't verify you're human, try again" }, 400);

  // Rate limit: 30 comments per 10 minutes per IP (stored hashed, never raw). Roomy because
  // people on the same Wi-Fi or mobile carrier can share an IP; Turnstile handles bots.
  const ipHash = await sha256Hex(`${clientIp(c.req.raw)}:${c.env.SESSION_SECRET}`);
  const recent = await c.env.DB
    .prepare("SELECT COUNT(*) AS n FROM comments WHERE ip_hash = ? AND created_at > ?")
    .bind(ipHash, new Date(Date.now() - 10 * 60_000).toISOString())
    .first<{ n: number }>();
  if (!owner && (recent?.n ?? 0) >= 30) return c.json({ error: "Slow down a little, try again in a few minutes" }, 429);

  const id = newId();
  const avatarKey = avatar && `comments/${crypto.randomUUID()}.jpg`;
  if (avatar && avatarKey) await c.env.MEDIA.put(avatarKey, avatar, { httpMetadata: { contentType: "image/jpeg" } });
  try {
    await c.env.DB
      .prepare(
        `INSERT INTO comments (id, post_id, parent_id, reply_to, by_owner, author_name, avatar_key, style, body, ip_hash, author_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        postId,
        parentId,
        replyTo,
        owner ? 1 : 0,
        owner ? OWNER_NAME : name,
        avatarKey,
        isPlain(style) ? null : JSON.stringify(style),
        text,
        ipHash,
        await commenterHash(c.env, body?.visitorId),
      )
      .run();
  } catch (e) {
    if (avatarKey) await c.env.MEDIA.delete(avatarKey);
    throw e;
  }
  const comments = await listComments(c.env.DB, new URL(c.req.url).origin, postId, false);
  return c.json(comments.find((x) => x.id === id), 201);
});

// Edit your own comment's text. Not one the owner has hidden.
api.patch("/comments/:id", async (c) => {
  const body = await c.req.json<{ body?: unknown; visitorId?: unknown }>().catch(() => null);
  const text = typeof body?.body === "string" ? body.body.trim() : "";
  const problem = commentProblem(text);
  if (problem) return c.json({ error: problem }, 400);
  const { meta } = await c.env.DB
    .prepare("UPDATE comments SET body = ?, edited_at = ? WHERE id = ? AND author_hash = ? AND hidden = 0")
    .bind(text, new Date().toISOString(), c.req.param("id"), await commenterHash(c.env, body?.visitorId))
    .run();
  return meta.changes ? c.json({ ok: true }) : c.json({ error: "This comment can't be edited" }, 403);
});

api.post("/comments/:id/like", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json<{ visitorId?: unknown; liked?: unknown }>().catch(() => null);
  const owner = await isAdmin(c); // one like, whichever device they're on
  const visitorHash = owner ? "owner" : await commenterHash(c.env, body?.visitorId);
  if (!visitorHash || typeof body?.liked !== "boolean") return c.json({ error: "Bad request" }, 400);
  const exists = await c.env.DB.prepare("SELECT 1 FROM comments WHERE id = ? AND hidden = 0").bind(id).first();
  if (!exists) return c.json({ error: "Not found" }, 404);

  if (body.liked) {
    // Rate limit: 60 likes per 10 minutes per IP, as on posts
    const ipHash = await sha256Hex(`${clientIp(c.req.raw)}:${c.env.SESSION_SECRET}`);
    const recent = await c.env.DB
      .prepare("SELECT COUNT(*) AS n FROM comment_likes WHERE ip_hash = ? AND created_at > ?")
      .bind(ipHash, new Date(Date.now() - 10 * 60_000).toISOString())
      .first<{ n: number }>();
    if (!owner && (recent?.n ?? 0) >= 60) return c.json({ error: "Slow down a little" }, 429);
    await c.env.DB
      .prepare("INSERT OR IGNORE INTO comment_likes (comment_id, visitor_hash, ip_hash, by_owner) VALUES (?, ?, ?, ?)")
      .bind(id, visitorHash, ipHash, owner ? 1 : 0)
      .run();
  } else {
    await c.env.DB.prepare("DELETE FROM comment_likes WHERE comment_id = ? AND visitor_hash = ?").bind(id, visitorHash).run();
  }
  const row = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM comment_likes WHERE comment_id = ?").bind(id).first<{ n: number }>();
  return c.json({ likeCount: row?.n ?? 0 });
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

// ---------------------------------------------------------------- contact

// Emails the owner. Nothing is stored; replying to the email answers the visitor.
api.post("/contact", async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  const read = (key: string) => {
    const value = body?.[key];
    return typeof value === "string" ? value.trim() : "";
  };
  const name = read("name").replace(/\s+/g, " "); // one line: it goes in the subject
  const email = read("email");
  const message = read("message");
  if (!name || !message) return c.json({ error: "Please fill in your name and a message" }, 400);
  if (name.length > LIMITS.contactName || message.length > LIMITS.contactMessage) return c.json({ error: "That's too long" }, 400);
  if (email.length > LIMITS.contactEmail || !/^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:"]+$/.test(email)) {
    return c.json({ error: "Please check your email address" }, 400);
  }
  if (!(await isHuman(c, body?.turnstileToken))) return c.json({ error: "Couldn't verify you're human, try again" }, 400);

  const ipHash = await sha256Hex(`${clientIp(c.req.raw)}:${c.env.SESSION_SECRET}`);
  const { success } = await c.env.CONTACT_LIMIT.limit({ key: ipHash });
  if (!success) return c.json({ error: "Slow down a little, try again in a minute" }, 429);

  try {
    await c.env.EMAIL.send({
      to: c.env.CONTACT_TO,
      from: { email: c.env.CONTACT_FROM, name: "Echo of Lamb contact form" },
      replyTo: email,
      subject: `Message from ${name}`,
      text: `Name: ${name}\nEmail: ${email}\n\n${message}\n`,
    });
  } catch (e) {
    console.error("Contact email failed:", (e as { code?: string }).code, (e as Error).message);
    return c.json({ error: `Your message couldn't be sent. Please email ${c.env.CONTACT_TO} instead.` }, 502);
  }
  return c.json({ ok: true });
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

// Widths to try, largest first, until the video fits in LIMITS.mediaBytes.
// Media Transformations has no bitrate or quality setting, so size is only
// controlled by resolution (it also caps output at 60s; the composer rejects
// longer videos before upload).
const VIDEO_WIDTHS = [1280, 720, 480];

/**
 * Upload a video: the raw file is the request body (streamed straight into R2,
 * never held in memory). It's shrunk with Media Transformations to the largest
 * width that fits in 12 MB, a poster frame is taken, both are stored, and the
 * original is deleted. Query: ?width=&height= of the source, from the browser.
 */
api.post("/admin/video", async (c) => {
  const type = c.req.header("content-type") ?? "";
  const size = Number(c.req.header("content-length"));
  if (!type.startsWith("video/")) return c.json({ error: "Not a video" }, 400);
  if (!size || size > LIMITS.videoUploadBytes) return c.json({ error: "Videos can be up to 100 MB" }, 400);
  if (!c.req.raw.body) return c.json({ error: "No file" }, 400);

  const id = crypto.randomUUID();
  const srcKey = `video-src/${id}`;
  await c.env.MEDIA.put(srcKey, c.req.raw.body, { httpMetadata: { contentType: type } });
  const source = async () => {
    const obj = await c.env.MEDIA.get(srcKey);
    if (!obj) throw new Error("Upload went missing");
    return obj.body;
  };

  try {
    let video: ArrayBuffer | null = null;
    let width = 0;
    for (const w of VIDEO_WIDTHS) {
      const out = c.env.TRANSFORM.input(await source()).transform({ width: w, fit: "scale-down" }).output({ mode: "video" });
      const bytes = await new Response(await out.media()).arrayBuffer();
      if (bytes.byteLength <= LIMITS.mediaBytes) {
        video = bytes;
        width = w;
        break;
      }
    }
    if (!video) return c.json({ error: "This video is still over 12 MB at 480px wide. Try a shorter clip." }, 400);

    const frame = c.env.TRANSFORM.input(await source()).transform({ width, fit: "scale-down" }).output({ mode: "frame", time: "0s", format: "jpg" });
    const poster = await new Response(await frame.media()).arrayBuffer();

    const key = `media/${id}.mp4`;
    const posterKey = `media/${id}.jpg`;
    await Promise.all([
      c.env.MEDIA.put(key, video, { httpMetadata: { contentType: "video/mp4" } }),
      c.env.MEDIA.put(posterKey, poster, { httpMetadata: { contentType: "image/jpeg" } }),
    ]);

    // Output size: the source scaled down to `width` (never up), keeping its shape
    const srcW = Number(c.req.query("width")) || null;
    const srcH = Number(c.req.query("height")) || null;
    const scale = srcW && srcW > width ? width / srcW : 1;
    const outW = srcW ? Math.round(srcW * scale) : null;
    const outH = srcH ? Math.round(srcH * scale) : null;

    await c.env.DB
      .prepare("INSERT INTO media (id, r2_key, content_type, width, height, kind, poster_key) VALUES (?, ?, 'video/mp4', ?, ?, 'video', ?)")
      .bind(id, key, outW, outH, posterKey)
      .run();
    return c.json({ id, url: mediaUrl(new URL(c.req.url).origin, key) }, 201);
  } catch (e) {
    console.error("video transform failed", e);
    return c.json({ error: `Couldn't process this video (${(e as Error).message}). MP4 (H.264) works best.` }, 400);
  } finally {
    await c.env.MEDIA.delete(srcKey);
  }
});

api.post("/admin/posts", async (c) => {
  const body = await c.req.json<{ content?: string; media?: { id: string; alt?: string }[]; layout?: unknown }>();
  const content = body.content?.trim() ?? "";
  const media = (body.media ?? []).slice(0, LIMITS.mediaPerPost);
  if (!content && media.length === 0) return c.json({ error: "Post is empty" }, 400);
  if (content.length > LIMITS.postContent) return c.json({ error: "Post is too long" }, 400);

  const id = newId();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO posts (id, content, layout) VALUES (?, ?, ?)").bind(id, content, JSON.stringify(cleanLayout(body.layout))),
    ...media.map((m, i) =>
      c.env.DB
        .prepare("UPDATE media SET post_id = ?, alt = ?, position = ? WHERE id = ? AND post_id IS NULL")
        .bind(id, m.alt?.trim() || null, i, m.id),
    ),
  ]);
  const s = await getSettings(c.env.DB);
  if (!s.joined_at) await setSetting(c.env.DB, "joined_at", new Date().toISOString());

  return c.json(await getPost(c.env.DB, new URL(c.req.url).origin, await getReader(c), id), 201);
});

/** A date and time from the owner, in the form the database sorts by; null if it isn't one or hasn't happened yet. */
function cleanPostDate(x: unknown): Date | null {
  const date = new Date(typeof x === "string" ? x : NaN);
  const time = date.getTime();
  return time >= Date.UTC(1900, 0, 1) && time <= Date.now() + 60_000 ? date : null;
}

// Edit a post: its words, date, tile, and which photos and videos it has, in which order.
api.put("/admin/posts/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req
    .json<{ content?: unknown; media?: { id?: unknown; alt?: unknown }[]; layout?: unknown; createdAt?: unknown }>()
    .catch(() => null);
  if (!body || typeof body.content !== "string" || !Array.isArray(body.media)) return c.json({ error: "Bad request" }, 400);
  const content = body.content.trim();
  const media = body.media.map((m) => ({ id: String(m?.id), alt: typeof m?.alt === "string" ? m.alt.trim().slice(0, 1500) : "" }));
  if (!content && media.length === 0) return c.json({ error: "Post is empty" }, 400);
  if (content.length > LIMITS.postContent) return c.json({ error: "Post is too long" }, 400);
  if (media.length > LIMITS.mediaPerPost) return c.json({ error: `A post can hold up to ${LIMITS.mediaPerPost} images` }, 400);
  if (new Set(media.map((m) => m.id)).size !== media.length) return c.json({ error: "The same image is there twice" }, 400);

  const old = await c.env.DB.prepare("SELECT created_at FROM posts WHERE id = ?").bind(id).first<{ created_at: string }>();
  if (!old) return c.json({ error: "Not found" }, 404);

  let createdAt = old.created_at;
  if (body.createdAt !== undefined && body.createdAt !== createdAt) {
    const date = cleanPostDate(body.createdAt);
    if (!date) return c.json({ error: "The date can't be in the future" }, 400);
    // Lists page by date, so no two posts may share one: move on a millisecond if taken
    for (;;) {
      createdAt = date.toISOString();
      const taken = await c.env.DB.prepare("SELECT 1 FROM posts WHERE created_at = ? AND id <> ?").bind(createdAt, id).first();
      if (!taken) break;
      date.setTime(date.getTime() + 1);
    }
  }

  const { results: had } = await c.env.DB
    .prepare("SELECT id, r2_key, poster_key FROM media WHERE post_id = ?")
    .bind(id)
    .all<{ id: string; r2_key: string; poster_key: string | null }>();
  const keep = new Set(media.map((m) => m.id));
  const removed = had.filter((m) => !keep.has(m.id));
  await c.env.DB.batch([
    c.env.DB
      .prepare("UPDATE posts SET content = ?, layout = ?, created_at = ?, updated_at = ? WHERE id = ?")
      .bind(content, JSON.stringify(cleanLayout(body.layout)), createdAt, new Date().toISOString(), id),
    // Its own, or newly uploaded: never another post's
    ...media.map((m, i) =>
      c.env.DB
        .prepare("UPDATE media SET post_id = ?, alt = ?, position = ? WHERE id = ? AND (post_id IS NULL OR post_id = ?)")
        .bind(id, m.alt || null, i, m.id, id),
    ),
    ...removed.map((m) => c.env.DB.prepare("DELETE FROM media WHERE id = ? AND post_id = ?").bind(m.id, id)),
  ]);
  // Only once nothing points at them
  const keys = removed.flatMap((m) => (m.poster_key ? [m.r2_key, m.poster_key] : [m.r2_key]));
  if (keys.length) await c.env.MEDIA.delete(keys);

  return c.json(await getPost(c.env.DB, new URL(c.req.url).origin, await getReader(c), id));
});

// Save tile shapes and sizes from the gallery's edit view, all at once.
api.put("/admin/layouts", async (c) => {
  const body = await c.req.json<{ layouts?: { id?: unknown; layout?: unknown }[] }>().catch(() => null);
  const list = Array.isArray(body?.layouts) ? body.layouts.filter((l) => typeof l?.id === "string").slice(0, 500) : [];
  if (list.length === 0) return c.json({ error: "Nothing to save" }, 400);
  await c.env.DB.batch(
    list.map((l) => c.env.DB.prepare("UPDATE posts SET layout = ? WHERE id = ?").bind(JSON.stringify(cleanLayout(l.layout)), l.id as string)),
  );
  return c.json({ ok: true });
});

api.delete("/admin/posts/:id", async (c) => {
  const id = c.req.param("id");
  const { results: media } = await c.env.DB
    .prepare("SELECT r2_key, poster_key FROM media WHERE post_id = ?")
    .bind(id)
    .all<{ r2_key: string; poster_key: string | null }>();
  const { results: avatars } = await c.env.DB
    .prepare("SELECT avatar_key FROM comments WHERE post_id = ? AND avatar_key IS NOT NULL")
    .bind(id)
    .all<{ avatar_key: string }>();
  const res = await c.env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(id).run();
  if (!res.meta.changes) return c.json({ error: "Not found" }, 404);
  const keys = [
    ...media.flatMap((m) => (m.poster_key ? [m.r2_key, m.poster_key] : [m.r2_key])),
    ...avatars.map((a) => a.avatar_key),
  ];
  if (keys.length) await c.env.MEDIA.delete(keys);
  return c.json({ ok: true });
});

api.patch("/admin/comments/:id", async (c) => {
  const { hidden } = await c.req.json<{ hidden: boolean }>();
  await c.env.DB.prepare("UPDATE comments SET hidden = ? WHERE id = ?").bind(hidden ? 1 : 0, c.req.param("id")).run();
  return c.json({ ok: true });
});

api.delete("/admin/comments/:id", async (c) => {
  // Its replies go with it
  const id = c.req.param("id");
  const { results } = await c.env.DB
    .prepare("SELECT avatar_key FROM comments WHERE (id = ? OR parent_id = ?) AND avatar_key IS NOT NULL")
    .bind(id, id)
    .all<{ avatar_key: string }>();
  await c.env.DB.prepare("DELETE FROM comments WHERE id = ? OR parent_id = ?").bind(id, id).run();
  if (results.length) await c.env.MEDIA.delete(results.map((r) => r.avatar_key));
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

for (const page of ["about", "contact"] as const) {
  api.put(`/admin/${page}`, async (c) => {
    const form = await c.req.formData().catch(() => null);
    const sent = form?.get("blocks");
    const parsed = typeof sent === "string" ? parseSetting(sent) : null;
    if (!form || !Array.isArray(parsed)) return c.json({ error: "No text" }, 400);
    const blocks = cleanBlocks(parsed);
    const text = plainText(blocks);
    const max = LIMITS.pageText[page];
    if (text.length > max) return c.json({ error: `The text is too long (${text.length} of ${max} characters)` }, 400);
    const images = blocks.filter(isImage);
    if (images.length > LIMITS.pageImages) return c.json({ error: `A page can have up to ${LIMITS.pageImages} images` }, 400);

    // Every image is one the page already has, or a file sent along under its key
    const before = imageKeys(readPageBlocks(await getSettings(c.env.DB), page));
    const stored = new Map<string, string>();
    try {
      for (const b of images) {
        b.alt = b.alt.slice(0, LIMITS.pageAlt);
        if (before.has(b.image)) continue;
        const file = form.get(b.image);
        if (!(file instanceof File)) throw new Error("An image is missing");
        const key = stored.get(b.image) ?? (await putImage(c.env, file, page));
        stored.set(b.image, key);
        b.image = key;
      }
    } catch (e) {
      if (stored.size > 0) await c.env.MEDIA.delete([...stored.values()]);
      return c.json({ error: (e as Error).message }, 400);
    }

    await setSetting(c.env.DB, `${page}_text`, text);
    await setSetting(c.env.DB, `${page}_rich`, JSON.stringify(blocks));
    await setSetting(c.env.DB, `${page}_image`, "");
    // Only once nothing points at them
    const after = imageKeys(blocks);
    const unused = [...before].filter((key) => !after.has(key));
    if (unused.length > 0) await c.env.MEDIA.delete(unused);
    return c.json(toOwnerPage(blocks));
  });
}

// Put a video uploaded with /admin/video on the art page, replacing the current one.
api.put("/admin/art", async (c) => {
  const body = await c.req.json<{ mediaId?: unknown }>().catch(() => null);
  if (typeof body?.mediaId !== "string") return c.json({ error: "No video" }, 400);
  const row = await c.env.DB
    .prepare("SELECT id, r2_key, poster_key FROM media WHERE id = ? AND kind = 'video' AND post_id IS NULL")
    .bind(body.mediaId)
    .first<ArtRow>();
  if (!row) return c.json({ error: "Video not found" }, 404);
  const old = await getArtRow(c.env);
  await setSetting(c.env.DB, "art_media_id", row.id);
  if (old && old.id !== row.id) await deleteArtMedia(c.env, old);
  return c.json({ video: toArtVideo(row, new URL(c.req.url).origin) });
});

// Art videos too big or too long for Media Transformations: sent in pieces (an R2
// multipart upload) and stored as they are. Start, send parts, then complete, which
// adds the media row; PUT /admin/art puts it on the page.
const ART_TYPES: Record<string, string> = { "video/mp4": "mp4", "video/webm": "webm" };
const ART_KEY = /^media\/[0-9a-f-]{36}\.(mp4|webm)$/;

function artUpload(env: Env, key: unknown, uploadId: unknown) {
  if (typeof key !== "string" || !ART_KEY.test(key) || typeof uploadId !== "string" || !uploadId) return null;
  return env.MEDIA.resumeMultipartUpload(key, uploadId);
}

api.post("/admin/art/upload", async (c) => {
  const body = await c.req.json<{ type?: unknown; size?: unknown }>().catch(() => null);
  const type = String(body?.type);
  const ext = Object.hasOwn(ART_TYPES, type) ? ART_TYPES[type] : null;
  if (!ext) return c.json({ error: "Videos over 100 MB or 60 seconds need to be MP4 or WebM" }, 400);
  const size = Number(body?.size);
  if (!(size > 0) || size > LIMITS.artVideoBytes) return c.json({ error: "Videos can be up to 500 MB" }, 400);
  const up = await c.env.MEDIA.createMultipartUpload(`media/${crypto.randomUUID()}.${ext}`, { httpMetadata: { contentType: type } });
  return c.json({ key: up.key, uploadId: up.uploadId }, 201);
});

api.put("/admin/art/upload", async (c) => {
  const up = artUpload(c.env, c.req.query("key"), c.req.query("uploadId"));
  const n = Number(c.req.query("part"));
  const size = Number(c.req.header("content-length"));
  const maxParts = Math.ceil(LIMITS.artVideoBytes / LIMITS.artPartBytes);
  if (!up || !Number.isInteger(n) || n < 1 || n > maxParts || !c.req.raw.body || !size || size > LIMITS.artPartBytes) {
    return c.json({ error: "Bad upload part" }, 400);
  }
  const { partNumber, etag } = await up.uploadPart(n, c.req.raw.body);
  return c.json({ partNumber, etag });
});

api.post("/admin/art/upload/complete", async (c) => {
  const form = await c.req.formData();
  const up = artUpload(c.env, form.get("key"), form.get("uploadId"));
  let parts: R2UploadedPart[] | null = null;
  try {
    parts = JSON.parse(String(form.get("parts")));
  } catch {}
  if (!up || !Array.isArray(parts) || parts.length === 0) return c.json({ error: "Bad upload" }, 400);
  const obj = await up.complete(parts);
  let posterKey: string | null = null;
  try {
    const poster = form.get("poster");
    if (poster instanceof File) posterKey = await putImage(c.env, poster, "media");
    const id = crypto.randomUUID();
    const num = (k: string) => Number(form.get(k)) || null;
    await c.env.DB
      .prepare("INSERT INTO media (id, r2_key, content_type, width, height, kind, poster_key) VALUES (?, ?, ?, ?, ?, 'video', ?)")
      .bind(id, up.key, up.key.endsWith(".webm") ? "video/webm" : "video/mp4", num("width"), num("height"), posterKey)
      .run();
    return c.json({ id }, 201);
  } catch (e) {
    await c.env.MEDIA.delete(posterKey ? [obj.key, posterKey] : [obj.key]);
    throw e;
  }
});

api.delete("/admin/art/upload", async (c) => {
  await artUpload(c.env, c.req.query("key"), c.req.query("uploadId"))?.abort();
  return c.json({ ok: true });
});

api.delete("/admin/art", async (c) => {
  const old = await getArtRow(c.env);
  await c.env.DB.prepare("DELETE FROM settings WHERE key = 'art_media_id'").run();
  if (old) await deleteArtMedia(c.env, old);
  return c.json({ video: null });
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
  // Photos go with their options
  const tags = new Set(categories.flatMap((cat) => cat.options.map((o) => o.tag)));
  for (const photo of readOptionPhotos(await getSettings(c.env.DB))) {
    if (!tags.has(photo.tag)) await deleteOptionPhoto(c.env, photo);
  }
  return c.json(categories);
});

api.put("/admin/option-photos/:tag", async (c) => {
  const tag = c.req.param("tag");
  const s = await getSettings(c.env.DB);
  if (!readCategories(s).some((cat) => cat.options.some((o) => o.tag === tag))) return c.json({ error: "No such option" }, 400);
  const file = (await c.req.formData()).get("photo");
  if (!(file instanceof File)) return c.json({ error: "No photo" }, 400);
  let key: string;
  try {
    key = await putImage(c.env, file, "options");
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
  await setSetting(c.env.DB, OPTION_PHOTO + tag, key);
  const old = s[OPTION_PHOTO + tag];
  if (old) await c.env.MEDIA.delete(old);
  return c.json({ ok: true });
});

api.delete("/admin/option-photos/:tag", async (c) => {
  const tag = c.req.param("tag");
  const photo = readOptionPhotos(await getSettings(c.env.DB)).find((p) => p.tag === tag);
  if (photo) await deleteOptionPhoto(c.env, photo);
  return c.json({ ok: true });
});

api.put("/admin/socials", async (c) => {
  const body = await c.req.json<unknown>().catch(() => null);
  let socials;
  try {
    socials = cleanSocials(body);
  } catch (e) {
    if (e instanceof SocialError) return c.json({ error: e.message }, 400);
    throw e;
  }
  await setSetting(c.env.DB, "socials", JSON.stringify(socials));
  return c.json(socials);
});

export default api;
