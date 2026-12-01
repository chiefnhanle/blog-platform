// The document editor's contents, between blocks (what's saved) and DOM (what the browser edits).
import { isImage, TEXT_SIZES, type Block, type ImageBlock, type Side, type TextBlock, type TextRun, type TextSize } from "../../shared/richtext";

/** The browser's own editing commands number font sizes 1 to 7. */
export const COMMAND_SIZES: Record<TextSize, string> = { small: "2", normal: "3", large: "5", xlarge: "6", huge: "7" };
export const sizeOf = (n: string | null) => TEXT_SIZES.find((s) => COMMAND_SIZES[s] === n);

// ---------------------------------------------------------------- blocks to DOM

export function blockToDom(block: Block, src: (key: string) => string): HTMLElement {
  return isImage(block) ? imageToDom(block, src(block.image)) : textToDom(block);
}

/** An empty line to type on. */
export const newLine = () => textToDom({ runs: [] });

function textToDom(block: TextBlock): HTMLElement {
  const div = document.createElement("div");
  if (block.align) div.style.textAlign = block.align;
  for (const r of block.runs) {
    let node: Node = document.createTextNode(r.text);
    const wrap = (tag: string) => {
      const el = document.createElement(tag);
      el.append(node);
      node = el;
      return el;
    };
    if (r.bold) wrap("b");
    if (r.italic) wrap("i");
    if (r.underline) wrap("u");
    if (r.size) wrap("font").setAttribute("size", COMMAND_SIZES[r.size]);
    div.append(node);
  }
  if (block.runs.length === 0) div.append(document.createElement("br"));
  return div;
}

/** Everything about the image is kept on its figure, for imageFromDom to read back. */
function imageToDom(block: ImageBlock, src: string): HTMLElement {
  const figure = document.createElement("figure");
  figure.className = "doc-image";
  figure.contentEditable = "false";
  figure.tabIndex = 0;
  Object.assign(figure.dataset, { image: block.image, width: String(block.width), height: String(block.height) });
  const img = document.createElement("img");
  img.src = src;
  img.width = block.width;
  img.height = block.height;
  img.draggable = false; // dragged by the editor instead
  figure.append(img);
  for (const corner of ["left", "right"]) {
    const handle = document.createElement("span");
    handle.dataset.handle = corner;
    figure.append(handle);
  }
  setImage(figure, { alt: block.alt, size: block.size, side: block.side });
  return figure;
}

export type ImageSettings = Pick<ImageBlock, "alt" | "size" | "side">;

export function setImage(figure: HTMLElement, { alt, size, side }: ImageSettings) {
  figure.dataset.alt = alt;
  figure.setAttribute("aria-label", alt ? `Image: ${alt}` : "Image");
  figure.querySelector("img")!.alt = alt;
  setOrDelete(figure, "size", size === null ? undefined : String(size));
  setOrDelete(figure, "side", side);
  if (size === null) figure.style.removeProperty("--size");
  else figure.style.setProperty("--size", `${size}%`);
}

function setOrDelete(el: HTMLElement, key: string, value: string | undefined) {
  if (value === undefined) delete el.dataset[key];
  else el.dataset[key] = value;
}

// ---------------------------------------------------------------- DOM to blocks

export const isFigure = (node: Node | null): node is HTMLElement => node instanceof HTMLElement && node.classList.contains("doc-image");

export function imageSettings(figure: HTMLElement): ImageSettings {
  const { alt = "", size, side } = figure.dataset;
  return { alt, size: size === undefined ? null : Number(size), side: side as Side | undefined };
}

function imageFromDom(figure: HTMLElement): ImageBlock {
  const { image = "", width, height } = figure.dataset;
  return { image, width: Number(width), height: Number(height), ...imageSettings(figure) };
}

const BLOCK_TAGS = new Set(["DIV", "P", "LI", "UL", "OL", "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6", "PRE", "CENTER"]);

type Style = Omit<TextRun, "text"> & Pick<TextBlock, "align">;

/** What the browser made of the edits, as blocks. Anything unknown is read as just its words. */
export function domToBlocks(root: HTMLElement): Block[] {
  const blocks: Block[] = [];
  let open: TextBlock | null = null; // the one still being written

  const line = (align: TextBlock["align"]): TextBlock => {
    if (!open) blocks.push((open = align ? { align, runs: [] } : { runs: [] }));
    return open;
  };

  const walk = (node: Node, style: Style) => {
    if (node instanceof Text) {
      const { align, ...format } = style;
      const lines = node.data.replace(/ /g, " ").split("\n");
      lines.forEach((part, i) => {
        if (i > 0) {
          line(align);
          open = null;
        }
        if (part) line(align).runs.push({ text: part, ...format });
      });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.classList.contains("doc-image")) {
      blocks.push(imageFromDom(node));
      open = null;
      return;
    }
    if (node.tagName === "BR") {
      line(style.align);
      open = null;
      return;
    }
    const block = node !== root && BLOCK_TAGS.has(node.tagName);
    if (block) open = null;
    const inner = readStyle(node, style);
    node.childNodes.forEach((child) => walk(child, inner));
    if (block) open = null;
  };

  walk(root, {});
  return blocks;
}

function readStyle(el: HTMLElement, outer: Style): Style {
  const s: Style = { ...outer };
  const { fontWeight, fontStyle, textDecorationLine, textAlign } = el.style;
  const set = (key: "bold" | "italic" | "underline", on: boolean) => {
    if (on) s[key] = true;
    else delete s[key];
  };
  if (el.tagName === "B" || el.tagName === "STRONG") set("bold", true);
  if (fontWeight) set("bold", fontWeight === "bold" || Number(fontWeight) >= 600);
  if (el.tagName === "I" || el.tagName === "EM") set("italic", true);
  if (fontStyle) set("italic", fontStyle === "italic");
  if (el.tagName === "U" || textDecorationLine.includes("underline")) set("underline", true);
  const size = el.tagName === "FONT" ? sizeOf(el.getAttribute("size")) : undefined;
  if (size === "normal") delete s.size;
  else if (size) s.size = size;
  const align = textAlign || el.getAttribute("align") || (el.tagName === "CENTER" ? "center" : "");
  if (align === "center" || align === "right") s.align = align;
  else if (align) delete s.align;
  return s;
}
