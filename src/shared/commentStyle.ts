// How a comment's text looks. Visitors pick from these lists only, so every comment
// stays readable on the silver pages and no CSS of theirs is ever used.

export const COMMENT_FONTS = {
  plain: { label: "Helvetica Neue", css: "inherit" },
  serif: { label: "Georgia", css: "Georgia, 'Times New Roman', serif" },
  typewriter: { label: "Typewriter", css: "'Courier New', Courier, monospace" },
  script: { label: "Handwriting", css: "'Segoe Script', 'Snell Roundhand', 'Bradley Hand', cursive" },
  comic: { label: "Comic", css: "'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', cursive" },
  poster: { label: "Poster", css: "Impact, Haettenschweiler, 'Arial Narrow Bold', sans-serif" },
} as const;

export const COMMENT_COLORS = {
  charcoal: { label: "Charcoal", css: "#30343a" },
  red: { label: "Red", css: "#761010" },
  orange: { label: "Orange", css: "#642705" },
  gold: { label: "Gold", css: "#4d3600" },
  green: { label: "Green", css: "#0c4320" },
  teal: { label: "Teal", css: "#094146" },
  blue: { label: "Blue", css: "#133481" },
  purple: { label: "Purple", css: "#511988" },
  pink: { label: "Pink", css: "#720e41" },
} as const;

export const COMMENT_SIZES = {
  small: { label: "Small", css: "0.875rem" },
  normal: { label: "Normal", css: "1rem" },
  large: { label: "Large", css: "1.375rem" },
} as const;

export const COMMENT_EFFECTS = {
  none: { label: "No effect" },
  glitter: { label: "Glitter" },
  rainbow: { label: "Rainbow" },
} as const;

export interface CommentStyle {
  font: keyof typeof COMMENT_FONTS;
  color: keyof typeof COMMENT_COLORS;
  size: keyof typeof COMMENT_SIZES;
  effect: keyof typeof COMMENT_EFFECTS;
  bold: boolean;
  italic: boolean;
}

export const PLAIN_STYLE: CommentStyle = { font: "plain", color: "charcoal", size: "normal", effect: "none", bold: false, italic: false };

export function isPlain(style: CommentStyle): boolean {
  return (Object.keys(PLAIN_STYLE) as (keyof CommentStyle)[]).every((k) => style[k] === PLAIN_STYLE[k]);
}

/** Any value in, a valid style out: whatever isn't on the lists becomes plain. */
export function cleanCommentStyle(value: unknown): CommentStyle {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const pick = <T extends object>(list: T, key: unknown, fallback: keyof T): keyof T =>
    typeof key === "string" && Object.hasOwn(list, key) ? (key as keyof T) : fallback;
  return {
    font: pick(COMMENT_FONTS, v.font, PLAIN_STYLE.font),
    color: pick(COMMENT_COLORS, v.color, PLAIN_STYLE.color),
    size: pick(COMMENT_SIZES, v.size, PLAIN_STYLE.size),
    effect: pick(COMMENT_EFFECTS, v.effect, PLAIN_STYLE.effect),
    bold: v.bold === true,
    italic: v.italic === true,
  };
}
