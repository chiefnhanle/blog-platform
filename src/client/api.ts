import type { CommentStyle } from "../shared/commentStyle";
import type { PostLayout } from "../shared/layout";
import type { SocialLinks } from "../shared/socials";
import { isImage, type Block } from "../shared/richtext";
import { LIMITS, type ArtVideo, type Category, type Comment, type MediaKind, type OwnerPage, type OwnerPageName, type Post, type PostDetail, type PostPage, type Profile, type TimelineMonth } from "../shared/types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: init?.body && !(init.body instanceof FormData) ? { "content-type": "application/json", ...init.headers } : init?.headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

const json = (body: unknown) => JSON.stringify(body);

export const api = {
  profile: () => request<Profile>("/profile"),
  posts: (before?: string) => request<PostPage>(`/posts${before ? `?before=${encodeURIComponent(before)}` : ""}`),
  timeline: () => request<TimelineMonth[]>("/timeline"),
  post: (id: string) => request<PostDetail>(`/posts/${id}`),
  /** `avatar` is a data: URL from prepareAvatar */
  comment: (
    postId: string,
    body: { name?: string; body: string; avatar?: string; style: CommentStyle; replyTo?: string; turnstileToken?: string },
  ) =>
    request<Comment>(`/posts/${postId}/comments`, { method: "POST", body: json({ ...body, visitorId: visitorId() }) }),
  likeComment: (id: string, liked: boolean) =>
    request<{ likeCount: number }>(`/comments/${id}/like`, { method: "POST", body: json({ visitorId: visitorId(), liked }) }),
  editComment: (id: string, body: string) =>
    request(`/comments/${id}`, { method: "PATCH", body: json({ body, visitorId: visitorId() }) }),

  like: (postId: string, liked: boolean) =>
    request<{ likeCount: number }>(`/posts/${postId}/like`, { method: "POST", body: json({ visitorId: visitorId(), liked }) }),

  /** Emails the owner */
  contact: (body: { name: string; email: string; message: string; turnstileToken: string }) =>
    request<{ ok: true }>("/contact", { method: "POST", body: json(body) }),

  login: (password: string) => request("/login", { method: "POST", body: json({ password }) }),
  logout: () => request("/logout", { method: "POST" }),

  uploadMedia: (file: Blob, width: number, height: number, kind: MediaKind = "photo") => {
    const form = new FormData();
    form.set("kind", kind);
    form.set("file", file);
    form.set("width", String(width));
    form.set("height", String(height));
    return request<{ id: string; url: string }>("/admin/media", { method: "POST", body: form });
  },
  /** Raw file as the body; the Worker shrinks it to ≤12 MB with Media Transformations (can take a while). */
  uploadVideo: (file: File, width: number, height: number) =>
    request<{ id: string; url: string }>(`/admin/video?width=${width}&height=${height}`, {
      method: "POST",
      body: file,
      headers: { "content-type": file.type || "video/mp4" },
    }),
  createPost: (content: string, media: { id: string; alt?: string }[], layout: PostLayout) =>
    request<Post>("/admin/posts", { method: "POST", body: json({ content, media, layout }) }),
  /** `createdAt` is left as it was if missing */
  updatePost: (id: string, post: { content: string; media: { id: string; alt?: string }[]; layout: PostLayout; createdAt?: string }) =>
    request<Post>(`/admin/posts/${id}`, { method: "PUT", body: json(post) }),
  saveLayouts: (layouts: { id: string; layout: PostLayout }[]) =>
    request("/admin/layouts", { method: "PUT", body: json({ layouts }) }),
  deletePost: (id: string) => request(`/admin/posts/${id}`, { method: "DELETE" }),
  setCommentHidden: (id: string, hidden: boolean) =>
    request(`/admin/comments/${id}`, { method: "PATCH", body: json({ hidden }) }),
  deleteComment: (id: string) => request(`/admin/comments/${id}`, { method: "DELETE" }),
  updateCategories: (categories: Category[]) =>
    request<Category[]>("/admin/categories", { method: "PUT", body: json({ categories }) }),
  /** The photo behind a category option */
  setOptionPhoto: (tag: string, photo: Blob) => {
    const form = new FormData();
    form.set("photo", photo);
    return request(`/admin/option-photos/${encodeURIComponent(tag)}`, { method: "PUT", body: form });
  },
  removeOptionPhoto: (tag: string) => request(`/admin/option-photos/${encodeURIComponent(tag)}`, { method: "DELETE" }),
  updateSocials: (links: SocialLinks) => request<SocialLinks>("/admin/socials", { method: "PUT", body: json(links) }),
  art: () => request<{ video: ArtVideo | null }>("/art"),
  /** Show an already-uploaded video on the art page, replacing the current one */
  setArtVideo: (mediaId: string) => request<{ video: ArtVideo }>("/admin/art", { method: "PUT", body: json({ mediaId }) }),
  uploadArtVideo,
  removeArtVideo: () => request<{ video: null }>("/admin/art", { method: "DELETE" }),
  /** The owner's words and image on the about or contact page */
  ownerPage: (page: OwnerPageName) => request<OwnerPage>(`/${page}`),
  /** Saves the page as it is now. Images added to it are in `files`, by their block's key. */
  updateOwnerPage: (page: OwnerPageName, blocks: Block[], files: Map<string, Blob>) => {
    const form = new FormData();
    form.set("blocks", JSON.stringify(blocks));
    for (const b of blocks) {
      const file = isImage(b) && files.get(b.image);
      if (file) form.set(b.image, file);
    }
    return request<OwnerPage>(`/admin/${page}`, { method: "PUT", body: form });
  },
  updateProfile: (form: FormData) => request("/admin/profile", { method: "PUT", body: form }),
};

/**
 * Send a large art video in pieces and store it as it is. Each piece is tried
 * three times; if the upload fails for good, what was sent is thrown away.
 */
async function uploadArtVideo(
  file: File,
  info: { width: number; height: number; poster: Blob | null },
  onProgress: (fraction: number) => void,
): Promise<{ id: string }> {
  const { key, uploadId } = await request<{ key: string; uploadId: string }>("/admin/art/upload", {
    method: "POST",
    body: json({ type: file.type, size: file.size }),
  });
  const query = `key=${encodeURIComponent(key)}&uploadId=${encodeURIComponent(uploadId)}`;
  try {
    const parts: { partNumber: number; etag: string }[] = [];
    for (let start = 0; start < file.size; start += LIMITS.artPartBytes) {
      const body = file.slice(start, start + LIMITS.artPartBytes);
      const send = () =>
        request<{ partNumber: number; etag: string }>(`/admin/art/upload?${query}&part=${parts.length + 1}`, {
          method: "PUT",
          body,
          headers: { "content-type": "application/octet-stream" },
        });
      parts.push(await send().catch(send).catch(send));
      onProgress((start + body.size) / file.size);
    }
    const form = new FormData();
    form.set("key", key);
    form.set("uploadId", uploadId);
    form.set("parts", json(parts));
    form.set("width", String(info.width));
    form.set("height", String(info.height));
    if (info.poster) form.set("poster", info.poster, "poster.jpg");
    return await request<{ id: string }>("/admin/art/upload/complete", { method: "POST", body: form });
  } catch (e) {
    await request(`/admin/art/upload?${query}`, { method: "DELETE" }).catch(() => {});
    throw e;
  }
}

/**
 * Downscale to at most `maxSide` px and re-encode before upload. Re-encoding through
 * a canvas also strips EXIF, including GPS location.
 */
export async function prepareImage(file: File, maxSide = 2048): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  if (file.type === "image/gif") return { blob: file, width: bitmap.width, height: bitmap.height }; // keep animation
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.86 });
  return { blob, width, height };
}

/** The middle of a picture as a 192px square JPEG data: URL. Re-encoding strips EXIF, as above. */
export async function prepareAvatar(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("That picture couldn't be read. Try a JPEG or PNG.");
  });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 192;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; // JPEG has no transparency
  ctx.fillRect(0, 0, 192, 192);
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 192, 192);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.86);
}

// ---------------------------------------------------------------- likes and own comments
// Anonymous: the browser keeps a random id, and remembers which posts it liked and which comments are its own.

function store<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

function visitorId(): string {
  let id = store<string | null>("visitor-id", null);
  if (!id) {
    id = crypto.randomUUID();
    try {
      localStorage.setItem("visitor-id", JSON.stringify(id));
    } catch {}
  }
  return id;
}

function remembers(key: string, id: string): boolean {
  return store<string[]>(key, []).includes(id);
}

function remember(key: string, id: string, on: boolean) {
  const set = new Set(store<string[]>(key, []));
  if (on) set.add(id);
  else set.delete(id);
  try {
    localStorage.setItem(key, JSON.stringify([...set]));
  } catch {}
}

export const hasLiked = (postId: string) => remembers("liked-posts", postId);
export const rememberLike = (postId: string, liked: boolean) => remember("liked-posts", postId, liked);
export const hasLikedComment = (id: string) => remembers("liked-comments", id);
export const rememberCommentLike = (id: string, liked: boolean) => remember("liked-comments", id, liked);
export const isOwnComment = (id: string) => remembers("own-comments", id);
export const rememberComment = (id: string) => remember("own-comments", id, true);
