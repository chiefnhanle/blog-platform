// Shapes returned by /api/*, shared by the Worker and the React app.

export interface Profile {
  handle: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  headerUrl: string | null;
  postCount: number;
  joinedAt: string | null;
  turnstileSiteKey: string;
  isAdmin: boolean;
  categories: Category[];
}

export interface Category {
  /** URL param name, e.g. ?type=film */
  key: string;
  label: string;
  options: { label: string; tag: string }[];
}

export interface MediaItem {
  id: string;
  url: string;
  contentType: string;
  width: number | null;
  height: number | null;
  alt: string | null;
  /** "page" = rendered from a PDF; a post with pages scrolls down like a document */
  kind: MediaKind;
}

export type MediaKind = "photo" | "page";

export interface Post {
  id: string;
  content: string;
  createdAt: string;
  media: MediaItem[];
  commentCount: number;
  likeCount: number;
}

export interface Comment {
  id: string;
  authorName: string | null;
  body: string;
  hidden: boolean;
  createdAt: string;
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface TimelineMonth {
  month: string; // "2026-11"
  count: number;
}

export interface PostPage {
  posts: Post[];
  nextCursor: string | null;
}

export interface PostDetail {
  post: Post;
  comments: Comment[];
}

export const LIMITS = {
  commentBody: 1000,
  commentName: 40,
  postContent: 2000,
  mediaPerPost: 100, // a carousel: photos and/or PDF pages
  mediaBytes: 15 * 1024 * 1024,
  bio: 300,
  displayName: 50,
  categories: 6,
  categoryOptions: 12,
  categoryLabel: 24,
} as const;
