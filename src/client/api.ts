import type { PostLayout } from "../shared/layout";
import type { ArtVideo, Category, Comment, MediaKind, Post, PostDetail, PostPage, Profile, TimelineMonth } from "../shared/types";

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
  comment: (postId: string, body: { name?: string; body: string; turnstileToken: string }) =>
    request<Comment>(`/posts/${postId}/comments`, { method: "POST", body: json(body) }),

  like: (postId: string, liked: boolean) =>
    request<{ likeCount: number }>(`/posts/${postId}/like`, { method: "POST", body: json({ visitorId: visitorId(), liked }) }),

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
  saveLayouts: (layouts: { id: string; layout: PostLayout }[]) =>
    request("/admin/layouts", { method: "PUT", body: json({ layouts }) }),
  deletePost: (id: string) => request(`/admin/posts/${id}`, { method: "DELETE" }),
  setCommentHidden: (id: string, hidden: boolean) =>
    request(`/admin/comments/${id}`, { method: "PATCH", body: json({ hidden }) }),
  deleteComment: (id: string) => request(`/admin/comments/${id}`, { method: "DELETE" }),
  updateCategories: (categories: Category[]) =>
    request<Category[]>("/admin/categories", { method: "PUT", body: json({ categories }) }),
  art: () => request<{ video: ArtVideo | null }>("/art"),
  /** Show an already-uploaded video on the art page, replacing the current one */
  setArtVideo: (mediaId: string) => request<{ video: ArtVideo }>("/admin/art", { method: "PUT", body: json({ mediaId }) }),
  removeArtVideo: () => request<{ video: null }>("/admin/art", { method: "DELETE" }),
  updateProfile: (form: FormData) => request("/admin/profile", { method: "PUT", body: form }),
};

/**
 * Downscale to at most 2048px and re-encode before upload. Re-encoding through
 * a canvas also strips EXIF, including GPS location.
 */
export async function prepareImage(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  if (file.type === "image/gif") return { blob: file, width: bitmap.width, height: bitmap.height }; // keep animation
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.86 });
  return { blob, width, height };
}

// ---------------------------------------------------------------- likes
// Anonymous: the browser keeps a random id and remembers which posts it liked.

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

export function hasLiked(postId: string): boolean {
  return store<string[]>("liked-posts", []).includes(postId);
}

export function rememberLike(postId: string, liked: boolean) {
  const set = new Set(store<string[]>("liked-posts", []));
  if (liked) set.add(postId);
  else set.delete(postId);
  try {
    localStorage.setItem("liked-posts", JSON.stringify([...set]));
  } catch {}
}
