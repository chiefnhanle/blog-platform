// Tags are #hashtags written in a post's text. Nothing is stored separately:
// every post that has a #word in it is tagged. Shared so the worker can count
// tags for the composer's autocomplete (GET /api/tags) with the same rules.

import type { Post } from "./types";

// A # at the start or after whitespace/opening punctuation (so URL fragments
// like example.com/#top are not tags), followed by letters, digits, _ or -.
const TAG_RE = /(^|[\s([{"'“‘])#([\p{L}\p{N}_][\p{L}\p{N}_-]*)/gu;

export function normalizeTag(raw: string): string {
  return raw.replace(/^#+/, "").toLowerCase();
}

/** Text split into plain runs and tags, for rendering tags as links. */
export function splitTags(text: string): ({ text: string } | { tag: string; raw: string })[] {
  const out: ({ text: string } | { tag: string; raw: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(TAG_RE)) {
    const start = m.index + m[1].length; // position of the "#"
    if (start > last) out.push({ text: text.slice(last, start) });
    out.push({ tag: normalizeTag(m[2]), raw: `#${m[2]}` });
    last = start + 1 + m[2].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** A #tag being typed right before the caret: "nice #fil|" → { tag: "fil", start } (start = index of "#"). */
export function tagAtCaret(text: string, caret: number): { tag: string; start: number } | null {
  const m = /(^|[\s([{"'“‘])#([\p{L}\p{N}_-]*)$/u.exec(text.slice(0, caret));
  return m ? { tag: normalizeTag(m[2]), start: m.index + m[1].length } : null;
}

export function postTags(post: Pick<Post, "content">): string[] {
  return [...new Set([...post.content.matchAll(TAG_RE)].map((m) => normalizeTag(m[2])))];
}

/** "#film, travel #Night" → ["film", "travel", "night"] */
export function parseTagQuery(query: string): string[] {
  return [...new Set(query.split(/[\s,]+/).map(normalizeTag).filter(Boolean))];
}

/**
 * A post matches when it has a tag for every term. Terms match as prefixes,
 * so the list narrows while a tag is still being typed ("fil" finds #film).
 */
export function matchesTags(post: Pick<Post, "content">, terms: string[]): boolean {
  if (terms.length === 0) return true;
  const tags = postTags(post);
  return terms.every((t) => tags.some((tag) => tag.startsWith(t)));
}

/** Tags across the given posts, most used first. */
export function tagCounts(posts: Pick<Post, "content">[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const p of posts) for (const t of postTags(p)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
