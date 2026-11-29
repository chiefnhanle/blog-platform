import type { Comment, Post, PostDetail, PostPage, Profile } from "../shared/types";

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
  post: (id: string) => request<PostDetail>(`/posts/${id}`),
  comment: (postId: string, body: { name?: string; body: string; turnstileToken: string }) =>
    request<Comment>(`/posts/${postId}/comments`, { method: "POST", body: json(body) }),

  login: (password: string) => request("/login", { method: "POST", body: json({ password }) }),
  logout: () => request("/logout", { method: "POST" }),

  uploadMedia: (file: Blob, width: number, height: number) => {
    const form = new FormData();
    form.set("file", file);
    form.set("width", String(width));
    form.set("height", String(height));
    return request<{ id: string; url: string }>("/admin/media", { method: "POST", body: form });
  },
  createPost: (content: string, media: { id: string; alt?: string }[]) =>
    request<Post>("/admin/posts", { method: "POST", body: json({ content, media }) }),
  deletePost: (id: string) => request(`/admin/posts/${id}`, { method: "DELETE" }),
  setCommentHidden: (id: string, hidden: boolean) =>
    request(`/admin/comments/${id}`, { method: "PATCH", body: json({ hidden }) }),
  deleteComment: (id: string) => request(`/admin/comments/${id}`, { method: "DELETE" }),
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
