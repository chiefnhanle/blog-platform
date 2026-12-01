import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TEXT_SIZE_LABELS, TEXT_SIZES, type TextBlock, type TextRun, type TextSize } from "../../shared/richtext";
import { Linkified } from "./PostCard";
import { Icon, type IconName } from "./ui";

// Sizes on the page and in the editor: .rich-text in styles.css

/** Formatted text, as visitors see it. */
export function RichText({ blocks }: { blocks: TextBlock[] }) {
  return (
    <div className="rich-text">
      {blocks.map((b, i) => (
        <p key={i} style={b.align && { textAlign: b.align }}>
          {b.runs.length === 0 ? (
            <br />
          ) : (
            b.runs.map((r, j) => (
              <span
                key={j}
                data-size={r.size}
                className={[r.bold && "font-bold", r.italic && "italic", r.underline && "underline"].filter(Boolean).join(" ") || undefined}
              >
                <Linkified text={r.text} />
              </span>
            ))
          )}
        </p>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- editor

/** The browser's own editing commands number font sizes 1 to 7. */
const COMMAND_SIZES: Record<TextSize, string> = { small: "2", normal: "3", large: "5", xlarge: "6", huge: "7" };
const sizeOf = (n: string | null) => TEXT_SIZES.find((s) => COMMAND_SIZES[s] === n);

type Command = "bold" | "italic" | "underline" | "justifyLeft" | "justifyCenter" | "justifyRight";
const BUTTONS: { command: Command; label: string; icon: IconName }[] = [
  { command: "bold", label: "Bold", icon: "bold" },
  { command: "italic", label: "Italic", icon: "italic" },
  { command: "underline", label: "Underline", icon: "underline" },
  { command: "justifyLeft", label: "Align left", icon: "alignLeft" },
  { command: "justifyCenter", label: "Centre", icon: "alignCenter" },
  { command: "justifyRight", label: "Align right", icon: "alignRight" },
];

/**
 * A text box with bold, italic, underline, sizes and alignment, on the browser's own editing
 * (so undo, shortcuts and phone keyboards work). The browser owns what's inside it: it's filled
 * once from `initial`, and read back into blocks on every change.
 */
export function RichTextEditor({
  initial,
  onChange,
  label,
  placeholder,
}: {
  initial: TextBlock[];
  onChange: (blocks: TextBlock[]) => void;
  label: string;
  placeholder: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const start = useRef(initial);
  const selection = useRef<Range | null>(null); // the last one in the box: the size menu takes the focus
  const [active, setActive] = useState<Partial<Record<Command, boolean>>>({});
  const [size, setSize] = useState<TextSize | "">("normal"); // "" = mixed
  const [empty, setEmpty] = useState(initial.length === 0);

  useLayoutEffect(() => {
    box.current!.replaceChildren(...start.current.map(blockToDom));
    document.execCommand("defaultParagraphSeparator", false, "div");
  }, []);

  const refresh = () => {
    setActive(Object.fromEntries(BUTTONS.map(({ command }) => [command, document.queryCommandState(command)])));
    const value = document.queryCommandValue("fontSize");
    setSize(value === "" ? "" : (sizeOf(value) ?? "normal"));
  };

  useEffect(() => {
    const onSelect = () => {
      const s = document.getSelection();
      if (!s?.rangeCount || !box.current?.contains(s.anchorNode) || !box.current.contains(s.focusNode)) return;
      selection.current = s.getRangeAt(0).cloneRange();
      refresh();
    };
    document.addEventListener("selectionchange", onSelect);
    return () => document.removeEventListener("selectionchange", onSelect);
  }, []);

  const read = () => {
    const blocks = domToBlocks(box.current!);
    setEmpty(blocks.length <= 1 && blocks.every((b) => b.runs.length === 0));
    onChange(blocks);
  };

  const run = (command: string, value?: string) => {
    const saved = selection.current;
    box.current!.focus();
    if (saved) {
      const s = document.getSelection()!;
      s.removeAllRanges();
      s.addRange(saved);
    }
    document.execCommand("styleWithCSS", false, "false");
    document.execCommand(command, false, value);
    read();
    refresh();
  };

  const button = "flex h-9 w-9 items-center justify-center rounded-md hover:bg-bg aria-pressed:bg-accent aria-pressed:text-white";

  return (
    <div className="rounded-md border border-line bg-bg focus-within:border-accent focus-within:ring-1 focus-within:ring-accent">
      {/* Stays in reach while a long text scrolls */}
      <div
        role="toolbar"
        aria-label="Text formatting"
        className="sticky top-0 z-10 flex flex-wrap items-center gap-1 rounded-t-md border-b border-line bg-card p-1.5"
      >
        <select
          value={size}
          onChange={(e) => run("fontSize", COMMAND_SIZES[e.target.value as TextSize])}
          aria-label="Text size"
          className="h-9 rounded-md border border-line bg-bg px-2 text-base"
        >
          {size === "" && <option value="">Mixed</option>}
          {TEXT_SIZES.map((s) => (
            <option key={s} value={s}>
              {TEXT_SIZE_LABELS[s]}
            </option>
          ))}
        </select>
        {BUTTONS.map(({ command, label, icon }) => (
          <button
            key={command}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={active[command] ?? false}
            onMouseDown={(e) => e.preventDefault()} // keeps the selection
            onClick={() => run(command)}
            className={button}
          >
            <Icon name={icon} size={18} />
          </button>
        ))}
        <button
          type="button"
          title="Clear formatting"
          aria-label="Clear formatting"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => run("removeFormat")}
          className={button}
        >
          <Icon name="clearFormat" size={18} />
        </button>
      </div>
      <div
        ref={box}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        data-placeholder={placeholder}
        data-empty={empty || undefined}
        onInput={read}
        // Words only: other sites' fonts and colours stay out
        onPaste={(e) => {
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
        }}
        onDrop={(e) => e.preventDefault()}
        className="rich-text min-h-72 px-3 py-2 outline-none"
      />
    </div>
  );
}

function blockToDom(block: TextBlock): HTMLElement {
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

const BLOCK_TAGS = new Set(["DIV", "P", "LI", "UL", "OL", "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6", "PRE", "CENTER"]);

type Style = Omit<TextRun, "text"> & Pick<TextBlock, "align">;

/** What the browser made of the edits, as blocks. Anything unknown is read as just its words. */
function domToBlocks(root: HTMLElement): TextBlock[] {
  const blocks: TextBlock[] = [];
  let open = false; // is the last block still being written?

  const line = (align: TextBlock["align"]): TextBlock => {
    if (!open) blocks.push(align ? { align, runs: [] } : { runs: [] });
    open = true;
    return blocks[blocks.length - 1];
  };

  const walk = (node: Node, style: Style) => {
    if (node instanceof Text) {
      const { align, ...format } = style;
      const lines = node.data.replace(/ /g, " ").split("\n");
      lines.forEach((part, i) => {
        if (i > 0) {
          line(align);
          open = false;
        }
        if (part) line(align).runs.push({ text: part, ...format });
      });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.tagName === "BR") {
      line(style.align);
      open = false;
      return;
    }
    const block = node !== root && BLOCK_TAGS.has(node.tagName);
    if (block) open = false;
    const inner = readStyle(node, style);
    node.childNodes.forEach((child) => walk(child, inner));
    if (block) open = false;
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
