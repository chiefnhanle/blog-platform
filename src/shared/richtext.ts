// The about and contact pages: formatted text with images among it. Stored as JSON, never as
// HTML, so nothing in it can run. Shared by the Worker (validation) and the app.

export const TEXT_SIZES = ["small", "normal", "large", "xlarge", "huge"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

export const TEXT_SIZE_LABELS: Record<TextSize, string> = {
  small: "Small",
  normal: "Normal",
  large: "Large",
  xlarge: "Extra large",
  huge: "Huge",
};

export interface TextRun {
  text: string;
  bold?: true;
  italic?: true;
  underline?: true;
  /** Missing = normal */
  size?: Exclude<TextSize, "normal">;
}

/** One line or paragraph. No runs = a blank line. */
export interface TextBlock {
  align?: "center" | "right";
  runs: TextRun[];
}

export type Side = "left" | "right";

export interface ImageBlock {
  /** Its key in storage */
  image: string;
  alt: string;
  /** In pixels, so its space is kept while it loads */
  width: number;
  height: number;
  /** Width as a % of the page's; null = its own size, up to the page's */
  size: number | null;
  /** Beside the text that follows. Missing = in the middle, on its own. Narrow screens always stack. */
  side?: Side;
}

export type Block = TextBlock | ImageBlock;

export const isImage = (b: Block): b is ImageBlock => "image" in b;
export const imageUrl = (key: string) => `/media/${key}`;

export const IMAGE_SIZE = { min: 10, max: 100 } as const;
/** Beside text, some width is left for the text. */
export const maxImageSize = (side: Side | undefined) => (side ? 66 : IMAGE_SIZE.max);

function cleanImageSize(x: unknown, side: Side | undefined): number | null {
  if (typeof x !== "number" || !Number.isFinite(x)) return side ? 50 : null;
  return Math.min(maxImageSize(side), Math.max(IMAGE_SIZE.min, Math.round(x)));
}

/** A valid image, or null. Whether its key is one to use is for the caller to check. */
function cleanImage(o: Record<string, unknown>): ImageBlock | null {
  const { image, alt, width, height } = o;
  const inPixels = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;
  if (typeof image !== "string" || !image || !inPixels(width) || !inPixels(height)) return null;
  const side = o.side === "left" || o.side === "right" ? o.side : undefined;
  const block: ImageBlock = { image, alt: typeof alt === "string" ? alt.trim() : "", width, height, size: cleanImageSize(o.size, side) };
  if (side) block.side = side;
  return block;
}

const sameStyle = (a: TextRun, b: TextRun) => a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.size === b.size;

/** Whatever came in (JSON from the DB or a request), as valid blocks: no blank lines at either end, no needless runs. */
export function cleanBlocks(x: unknown): Block[] {
  const blocks = (Array.isArray(x) ? x : []).flatMap((b: unknown): Block | [] => {
    const fields = (b && typeof b === "object" ? b : {}) as Record<string, unknown>;
    if ("image" in fields) return cleanImage(fields) ?? [];
    const { align, runs } = fields;
    const block: TextBlock = { runs: [] };
    if (align === "center" || align === "right") block.align = align;
    for (const r of Array.isArray(runs) ? (runs as unknown[]) : []) {
      const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
      if (typeof o.text !== "string" || !o.text) continue;
      const run: TextRun = { text: o.text.replace(/[\r\n]+/g, " ") }; // a line break is a new block
      if (o.bold === true) run.bold = true;
      if (o.italic === true) run.italic = true;
      if (o.underline === true) run.underline = true;
      if (o.size !== "normal" && TEXT_SIZES.includes(o.size as TextSize)) run.size = o.size as TextRun["size"];
      const last = block.runs.at(-1);
      if (last && sameStyle(last, run)) last.text += run.text;
      else block.runs.push(run);
    }
    return block;
  });
  const blank = (b: Block) => !isImage(b) && b.runs.every((r) => !r.text.trim());
  let start = 0;
  let end = blocks.length;
  while (start < end && blank(blocks[start])) start++;
  while (end > start && blank(blocks[end - 1])) end--;
  return blocks.slice(start, end);
}

export function plainText(blocks: Block[]): string {
  return blocks.flatMap((b) => (isImage(b) ? [] : b.runs.map((r) => r.text).join(""))).join("\n");
}

export function fromPlainText(text: string): Block[] {
  return cleanBlocks(text.split(/\r?\n/).map((line) => ({ runs: [{ text: line }] })));
}
