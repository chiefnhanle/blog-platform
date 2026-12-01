// Formatted text on the about and contact pages. Stored as JSON, never as HTML, so nothing
// in it can run. Shared by the Worker (validation) and the app.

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

/** The width of an image as a percentage of the page's column */
export const IMAGE_SIZE = { min: 10, max: 100, step: 5 } as const;

export function cleanImageSize(x: unknown): number | null {
  const n = typeof x === "string" && x ? Number(x) : x;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  return Math.min(IMAGE_SIZE.max, Math.max(IMAGE_SIZE.min, Math.round(n)));
}

const sameStyle = (a: TextRun, b: TextRun) => a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.size === b.size;

/** Whatever came in (JSON from the DB or a request), as valid blocks: no blank lines at either end, no needless runs. */
export function cleanBlocks(x: unknown): TextBlock[] {
  const blocks = (Array.isArray(x) ? x : []).map((b: unknown): TextBlock => {
    const { align, runs } = (b && typeof b === "object" ? b : {}) as Record<string, unknown>;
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
  const blank = (b: TextBlock) => b.runs.every((r) => !r.text.trim());
  let start = 0;
  let end = blocks.length;
  while (start < end && blank(blocks[start])) start++;
  while (end > start && blank(blocks[end - 1])) end--;
  return blocks.slice(start, end);
}

export function plainText(blocks: TextBlock[]): string {
  return blocks.map((b) => b.runs.map((r) => r.text).join("")).join("\n");
}

export function fromPlainText(text: string): TextBlock[] {
  return cleanBlocks(text.split(/\r?\n/).map((line) => ({ runs: [{ text: line }] })));
}
