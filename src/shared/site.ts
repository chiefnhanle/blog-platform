// Who and what the site is, in words: page titles, the descriptions search results show under
// them, and the credit on the landing page. Shared by the Worker (which writes them into each
// page before it's sent, for search engines) and the app (which keeps the title right as
// visitors move around), so the two always agree.

import type { Post } from "./types";

export const SITE = {
  name: "Echo of Lamb",
  author: "Kate Agnew",
  /** Under the headline on the landing page */
  credit: "Design by Kate Agnew",
  /** Shown under the site's name in search results: about 150 characters at most */
  description:
    "Echo of Lamb is a lifetime project by Kate Agnew: photographs, art, writing and video. Echo someone back to them and they will see.",
  /** Dates in titles and descriptions are the owner's dates */
  timeZone: "Australia/Sydney",
  locale: "en-AU",
  shop: "https://echo-of-lamb.square.site/",
};

/** "About · Echo of Lamb"; the landing page is the site's name alone. */
export const pageTitle = (title?: string) => (title ? `${title} · ${SITE.name}` : `${SITE.name} · ${SITE.credit}`);

export const PAGE_TITLES = {
  gallery: "Gallery",
  art: "Lamb",
  about: "About",
  contact: "Contact",
  login: "Sign in",
  settings: "Settings",
  notFound: "Not found",
} as const;

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(SITE.locale, { day: "numeric", month: "long", year: "numeric", timeZone: SITE.timeZone });
}

/** A post's name: the first line of its words, or its date when it has none. */
export function postTitle(post: Pick<Post, "content" | "createdAt">): string {
  const line = post.content.split("\n").map((l) => l.trim()).find(Boolean);
  if (!line) return `Post from ${formatDate(post.createdAt)}`;
  return line.length > 70 ? `${line.slice(0, 69).trimEnd()}…` : line;
}
