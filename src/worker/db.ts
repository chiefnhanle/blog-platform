import { cleanCommentStyle } from "../shared/commentStyle";
import { cleanLayout } from "../shared/layout";
import { postTags, stripTags } from "../shared/tags";
import { OWNER_NAME, type Comment, type MediaItem, type Post } from "../shared/types";
import { mediaUrl } from "./util";

/** Who a post is being read by. Hashtags are only sent to the owner. */
export interface Reader {
  admin: boolean;
  /** Tags the category dropdowns filter by: the only ones visitors get */
  categoryTags: Set<string>;
}

interface PostRow {
  id: string;
  content: string;
  created_at: string;
  layout: string | null;
  comment_count: number;
  like_count: number;
}
interface MediaRow {
  id: string;
  post_id: string;
  r2_key: string;
  content_type: string;
  width: number | null;
  height: number | null;
  alt: string | null;
  kind: string;
  poster_key: string | null;
}
interface CommentRow {
  id: string;
  author_name: string | null;
  avatar_key: string | null;
  style: string | null;
  body: string;
  hidden: number;
  created_at: string;
  edited_at: string | null;
  by_owner: number;
  parent_id: string | null;
  reply_to: string | null;
  like_count: number;
  liked_by_owner: number;
}

/** Comments `c` visitors can see: not hidden, nor a reply to one that is. */
const SHOWN = "c.hidden = 0 AND NOT EXISTS (SELECT 1 FROM comments parent WHERE parent.id = c.parent_id AND parent.hidden = 1)";

const POST_SELECT = `
  SELECT p.id, p.content, p.created_at, p.layout,
    (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND ${SHOWN}) AS comment_count,
    (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count
  FROM posts p`;

async function attachMedia(db: D1Database, origin: string, rows: PostRow[], reader: Reader): Promise<Post[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const { results } = await db
    .prepare(`SELECT * FROM media WHERE post_id IN (${ids.map(() => "?").join(",")}) ORDER BY position`)
    .bind(...ids)
    .all<MediaRow>();
  const byPost = new Map<string, MediaItem[]>();
  for (const m of results) {
    const list = byPost.get(m.post_id) ?? [];
    list.push({
      id: m.id,
      url: mediaUrl(origin, m.r2_key),
      contentType: m.content_type,
      width: m.width,
      height: m.height,
      alt: m.alt,
      kind: m.kind === "page" || m.kind === "video" ? m.kind : "photo",
      posterUrl: m.poster_key ? mediaUrl(origin, m.poster_key) : null,
    });
    byPost.set(m.post_id, list);
  }
  return rows.map((r) => ({
    id: r.id,
    content: reader.admin ? r.content : stripTags(r.content),
    tags: postTags(r).filter((t) => reader.admin || reader.categoryTags.has(t)),
    createdAt: r.created_at,
    media: byPost.get(r.id) ?? [],
    commentCount: r.comment_count,
    likeCount: r.like_count,
    layout: cleanLayout(parseJson(r.layout)),
  }));
}

function parseJson(s: string | null): unknown {
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

export async function listPosts(db: D1Database, origin: string, reader: Reader, before: string | null, limit = 20) {
  const stmt = before
    ? db.prepare(`${POST_SELECT} WHERE p.created_at < ? ORDER BY p.created_at DESC LIMIT ?`).bind(before, limit + 1)
    : db.prepare(`${POST_SELECT} ORDER BY p.created_at DESC LIMIT ?`).bind(limit + 1);
  const { results } = await stmt.all<PostRow>();
  const page = results.slice(0, limit);
  return {
    posts: await attachMedia(db, origin, page, reader),
    nextCursor: results.length > limit ? page[page.length - 1].created_at : null,
  };
}

export async function getPost(db: D1Database, origin: string, reader: Reader, id: string): Promise<Post | null> {
  const row = await db.prepare(`${POST_SELECT} WHERE p.id = ?`).bind(id).first<PostRow>();
  if (!row) return null;
  return (await attachMedia(db, origin, [row], reader))[0];
}

export async function listComments(db: D1Database, origin: string, postId: string, includeHidden: boolean): Promise<Comment[]> {
  const { results } = await db
    .prepare(
      `SELECT c.*,
        (SELECT COUNT(*) FROM comment_likes l WHERE l.comment_id = c.id) AS like_count,
        EXISTS (SELECT 1 FROM comment_likes l WHERE l.comment_id = c.id AND l.by_owner = 1) AS liked_by_owner
      FROM comments c WHERE c.post_id = ? ${includeHidden ? "" : `AND ${SHOWN}`} ORDER BY c.created_at ASC`,
    )
    .bind(postId)
    .all<CommentRow>();
  return results.map((r) => ({
    id: r.id,
    authorName: r.by_owner ? OWNER_NAME : r.author_name,
    avatarUrl: r.avatar_key ? mediaUrl(origin, r.avatar_key) : null,
    style: cleanCommentStyle(parseJson(r.style)),
    body: r.body,
    hidden: r.hidden === 1,
    createdAt: r.created_at,
    editedAt: r.edited_at,
    byOwner: r.by_owner === 1,
    parentId: r.parent_id,
    replyTo: r.reply_to,
    likeCount: r.like_count,
    likedByOwner: r.liked_by_owner === 1,
  }));
}

export async function getSettings(db: D1Database): Promise<Record<string, string>> {
  const { results } = await db.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
  return Object.fromEntries(results.map((r) => [r.key, r.value]));
}

export async function setSetting(db: D1Database, key: string, value: string) {
  await db
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
    .bind(key, value)
    .run();
}
