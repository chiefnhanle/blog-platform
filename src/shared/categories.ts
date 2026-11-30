// Categories are the dropdowns above the feed. Each option stands for a #tag in
// post captions, so picking one shows only posts with that tag. The owner edits
// them in Settings; they're stored as JSON in the settings table.

import { normalizeTag } from "./tags";
import { LIMITS, type Category } from "./types";

// Used until the owner saves their own
export const DEFAULT_CATEGORIES: Category[] = [
  {
    key: "type",
    label: "Type",
    options: [
      { label: "Film", tag: "film" },
      { label: "Digital", tag: "digital" },
      { label: "Phone", tag: "phone" },
    ],
  },
  {
    key: "subject",
    label: "Subject",
    options: [
      { label: "City", tag: "city" },
      { label: "Landscape", tag: "landscape" },
      { label: "Wildlife", tag: "wildlife" },
      { label: "Portrait", tag: "portrait" },
    ],
  },
  {
    key: "trip",
    label: "Trip",
    options: [
      { label: "Travel", tag: "travel" },
      { label: "Hiking", tag: "hiking" },
      { label: "Road trip", tag: "roadtrip" },
    ],
  },
  {
    key: "light",
    label: "Light",
    options: [
      { label: "Sunrise", tag: "sunrise" },
      { label: "Golden hour", tag: "goldenhour" },
      { label: "Night", tag: "night" },
    ],
  },
];

/** "Golden Hour!" → "goldenhour": what a caption #tag can contain. */
export function toTag(raw: string): string {
  return normalizeTag(raw.trim())
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .replace(/^-+/, "");
}

const RESERVED_KEYS = new Set(["view", "tags"]); // other URL params on the home page

/** Input the owner needs to fix; the message is shown in Settings. */
export class CategoryError extends Error {}

/**
 * Check and tidy what the settings form sent. Blank rows are skipped; anything
 * half-filled is an error rather than being dropped, so nothing disappears on
 * save without the owner knowing. An option with no tag gets one from its name;
 * a category's URL key comes from its name. A named category may have no options
 * yet (it's kept, but not shown above the feed until it has some).
 */
export function cleanCategories(input: unknown): Category[] {
  if (!Array.isArray(input)) throw new CategoryError("Categories must be a list");
  const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
  const keys = new Set<string>();
  const out: Category[] = [];
  for (const raw of input) {
    const label = str(raw?.label, LIMITS.categoryLabel);
    const options: Category["options"] = [];
    const tags = new Set<string>();
    for (const o of Array.isArray(raw?.options) ? raw.options : []) {
      const rawTag = str(o?.tag, LIMITS.categoryLabel);
      const optLabel = str(o?.label, LIMITS.categoryLabel) || rawTag.replace(/^#+/, "");
      if (!optLabel) continue; // blank row
      const tag = toTag(rawTag) || toTag(optLabel);
      if (!tag) throw new CategoryError(`"${optLabel}" needs a tag made of letters or numbers`);
      if (tags.has(tag)) throw new CategoryError(`${label || "A category"} uses #${tag} twice`);
      tags.add(tag);
      options.push({ label: optLabel, tag });
    }
    if (!label) {
      if (options.length === 0) continue; // blank category
      throw new CategoryError("Give every category a name");
    }
    if (options.length > LIMITS.categoryOptions)
      throw new CategoryError(`${label} has more than ${LIMITS.categoryOptions} options`);

    const base = toTag(label) || "category";
    let key = base;
    for (let n = 2; keys.has(key) || RESERVED_KEYS.has(key); n++) key = `${base}${n}`;
    keys.add(key);
    out.push({ key, label, options });
  }
  if (out.length > LIMITS.categories) throw new CategoryError(`At most ${LIMITS.categories} categories`);
  return out;
}

/** Every tag a category option stands for. */
export function categoryTags(categories: Category[]): string[] {
  return categories.flatMap((c) => c.options.map((o) => o.tag));
}
