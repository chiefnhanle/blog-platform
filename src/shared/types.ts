// Shapes returned by /api/*, shared by the Worker and the React app.

import type { CommentStyle } from "./commentStyle";
import type { PostLayout } from "./layout";
import type { SocialLinks } from "./socials";
import type { Block } from "./richtext";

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
  /** Photos behind category options, by tag */
  optionPhotos: Record<string, string>;
  socials: SocialLinks;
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
  /** Videos only: a still frame shown before playing */
  posterUrl: string | null;
}

export type MediaKind = "photo" | "page" | "video";

export interface Post {
  id: string;
  /** Visitors get this without its #hashtags */
  content: string;
  /** The owner gets every tag; visitors only those the category dropdowns filter by */
  tags: string[];
  createdAt: string;
  media: MediaItem[];
  commentCount: number;
  likeCount: number;
  /** Its tile in the gallery: shape and relative size */
  layout: PostLayout;
}

export interface Comment {
  id: string;
  authorName: string | null;
  avatarUrl: string | null;
  style: CommentStyle;
  body: string;
  hidden: boolean;
  createdAt: string;
  editedAt: string | null;
  /** Written by the owner, signed in */
  byOwner: boolean;
  /** Replies: the comment this is under, and the reply it answers, if it answers one */
  parentId: string | null;
  replyTo: string | null;
  likeCount: number;
  likedByOwner: boolean;
}

/** Who the owner is in the comments */
export const OWNER_NAME = "EoL";

export interface TimelineMonth {
  month: string; // "2026-11"
  count: number;
}

/** The video on the art page */
export interface ArtVideo {
  url: string;
  posterUrl: string | null;
}

/** What the owner put on the about page, or above the form on the contact page */
export interface OwnerPage {
  /** The words without their formatting, or the images */
  text: string;
  blocks: Block[];
}

export type OwnerPageName = "about" | "contact";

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
  commentAvatarBytes: 200 * 1024, // the browser shrinks pictures to 192px first
  postContent: 2000,
  mediaPerPost: 100, // a carousel: photos and/or PDF pages
  mediaBytes: 12 * 1024 * 1024, // per image or video as stored and served
  videoUploadBytes: 100 * 1024 * 1024, // Cloudflare Media Transformations input limit
  videoSeconds: 60, // longest video Media Transformations will output
  artVideoBytes: 500 * 1024 * 1024, // art page only: bigger or longer videos are stored and played as they are
  artPartBytes: 20 * 1024 * 1024, // ...and sent in pieces, as Cloudflare caps each request at 100 MB
  pageText: { about: 10_000, contact: 5000 }, // the owner's text on those pages
  pageImages: 20,
  pageAlt: 300,
  contactName: 80,
  contactEmail: 254,
  contactMessage: 5000,
  bio: 300,
  displayName: 50,
  categories: 6,
  categoryOptions: 12,
  categoryLabel: 24,
} as const;
