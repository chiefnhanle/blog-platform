// Tags are #hashtags written in a post's text. Nothing is stored separately:
// every post that has a #word in it is tagged. Shared so the worker and the app
// apply the same rules (the worker uses them to tidy category tags).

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

// Broader than TAG_RE, so nothing that looks like a hashtag slips through: also runs like
// "#a#b" and "#a,#b". Still not URL fragments (example.com/#top) or a # inside a word.
const HIDE_RE = /(?<![\p{L}\p{M}\p{N}_/])#+[\p{L}\p{N}_][\p{L}\p{M}\p{N}_-]*(?:[,;/|·]?#+[\p{L}\p{N}_][\p{L}\p{M}\p{N}_-]*)*/gu;

/**
 * A caption as visitors see it: hashtags removed, along with the spaces, commas
 * and empty lines they leave behind. Links and lines without tags are untouched.
 */
export function stripTags(text: string): string {
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    const stripped = line
      .split(/(https?:\/\/\S+)/)
      .map((part, i) => (i % 2 ? part : part.replace(HIDE_RE, "\0")))
      .join("");
    if (!stripped.includes("\0")) {
      lines.push(line);
      continue;
    }
    const rest = stripped
      .replace(/[([{"'“‘]\s*\0[\s\0,]*[)\]}"'”’]/g, "\0") // (#film)
      .replace(/^(?:\s*\0[\s,;|·]*)+/, "") // leading tags
      .replace(/(?:[\s,;|·]*\0)+\s*$/, "") // trailing tags
      .replace(/(?:[\s,]*\0)+/g, "");
    if (/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(rest)) lines.push(rest.trimEnd());
  }
  return lines.join("\n").trim();
}

/** "#film, travel #Night" → ["film", "travel", "night"] */
export function parseTagQuery(query: string): string[] {
  return [...new Set(query.split(/[\s,]+/).map(normalizeTag).filter(Boolean))];
}

/**
 * A post matches when it has a tag for every term. Terms match as prefixes,
 * so the list narrows while a tag is still being typed ("fil" finds #film).
 */
export function matchesTags(post: Pick<Post, "tags">, terms: string[]): boolean {
  return terms.every((t) => post.tags.some((tag) => tag.startsWith(t)));
}
