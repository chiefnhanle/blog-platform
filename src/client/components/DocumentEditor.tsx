import { type ClipboardEvent, type DragEvent, type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { IMAGE_SIZE, imageUrl, maxImageSize, TEXT_SIZE_LABELS, TEXT_SIZES, type Block, type Side, type TextSize } from "../../shared/richtext";
import { LIMITS } from "../../shared/types";
import { prepareImage } from "../api";
import { blockToDom, COMMAND_SIZES, domToBlocks, imageSettings, isFigure, newLine, setImage, sizeOf, type ImageSettings } from "./documentDom";
import { Icon, type IconName } from "./ui";

type Command = "bold" | "italic" | "underline" | "justifyLeft" | "justifyCenter" | "justifyRight";
const BUTTONS: { command: Command; label: string; icon: IconName }[] = [
  { command: "bold", label: "Bold", icon: "bold" },
  { command: "italic", label: "Italic", icon: "italic" },
  { command: "underline", label: "Underline", icon: "underline" },
  { command: "justifyLeft", label: "Align left", icon: "alignLeft" },
  { command: "justifyCenter", label: "Centre", icon: "alignCenter" },
  { command: "justifyRight", label: "Align right", icon: "alignRight" },
];

const SIDES: { side: Side | undefined; label: string; icon: IconName }[] = [
  { side: "left", label: "Image on the left, text beside it", icon: "alignLeft" },
  { side: undefined, label: "Image in the middle", icon: "alignCenter" },
  { side: "right", label: "Image on the right, text beside it", icon: "alignRight" },
];

/** How far (px) the pointer goes before a press on an image becomes a drag */
const DRAG_FROM = 6;
/** Dragging this near the top or bottom of the window scrolls it */
const SCROLL_EDGE = 90;

/**
 * A page of text and images, edited like a document: text with the browser's own editing (so
 * undo, shortcuts and phone keyboards work); images dragged anywhere among it and resized by
 * their corners. The browser owns what's inside: it's filled once from `initial`, and read back
 * into blocks on every change. Added images go in `files`, under the key their block has.
 */
export function DocumentEditor({
  initial,
  files,
  onChange,
  onError,
  label,
  placeholder,
}: {
  initial: Block[];
  files: Map<string, Blob>;
  onChange: (blocks: Block[]) => void;
  onError: (message: string | null) => void;
  label: string;
  placeholder: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const start = useRef(initial);
  const previews = useRef<string[]>([]); // object URLs, to let go of
  const selection = useRef<Range | null>(null); // the last one in the text: the toolbar takes the focus
  const draggingText = useRef(false);
  const [active, setActive] = useState<Partial<Record<Command, boolean>>>({});
  const [size, setSize] = useState<TextSize | "">("normal"); // "" = mixed
  const [empty, setEmpty] = useState(initial.length === 0);
  const [image, setSelectedImage] = useState<{ figure: HTMLElement; settings: ImageSettings; percent: number } | null>(null);
  const [dropMark, setDropMark] = useState<{ top: number; left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    box.current!.replaceChildren(...start.current.map((b) => blockToDom(b, imageUrl)));
    keepLastLine();
    document.execCommand("defaultParagraphSeparator", false, "div");
    const urls = previews.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  // ---------------------------------------------------------------- reading

  const read = () => {
    const blocks = domToBlocks(box.current!);
    setEmpty(blocks.length <= 1 && blocks.every((b) => "runs" in b && b.runs.length === 0));
    onChange(blocks);
  };

  /** There's always somewhere to type after the last image. */
  const keepLastLine = () => {
    if (isFigure(box.current!.lastElementChild)) box.current!.append(newLine());
  };

  const changed = () => {
    keepLastLine();
    read();
    if (image) select(image.figure.isConnected ? image.figure : null);
  };

  /** The box's own child that holds a node: a paragraph or an image. */
  const blockOf = (node: Node | null | undefined): HTMLElement | null => {
    while (node && node.parentNode !== box.current) node = node.parentNode;
    return node instanceof HTMLElement ? node : null;
  };

  // ---------------------------------------------------------------- text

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

  const restoreSelection = () => {
    const saved = selection.current;
    box.current!.focus();
    if (!saved) return;
    const s = document.getSelection()!;
    s.removeAllRanges();
    s.addRange(saved);
  };

  const run = (command: string, value?: string) => {
    restoreSelection();
    document.execCommand("styleWithCSS", false, "false");
    document.execCommand(command, false, value);
    read();
    refresh();
  };

  // ---------------------------------------------------------------- images

  const select = (figure: HTMLElement | null) => {
    box.current!.querySelectorAll<HTMLElement>("[data-selected]").forEach((el) => delete el.dataset.selected);
    if (!figure) return setSelectedImage(null);
    figure.dataset.selected = "";
    setSelectedImage({ figure, settings: imageSettings(figure), percent: percentOf(figure) });
  };

  /** Its size, or what its own size comes to. */
  const percentOf = (figure: HTMLElement) => {
    const own = (figure.getBoundingClientRect().width / contentBox(box.current!).width) * 100;
    return imageSettings(figure).size ?? Math.min(IMAGE_SIZE.max, Math.max(IMAGE_SIZE.min, Math.round(own)));
  };

  const update = (figure: HTMLElement, change: Partial<ImageSettings>) => {
    const next = { ...imageSettings(figure), ...change };
    // Beside text an image needs a size, and has to leave room for the text
    if (next.side && next.size === null) next.size = Math.min(50, percentOf(figure));
    if (next.size !== null) next.size = Math.min(next.size, maxImageSize(next.side));
    setImage(figure, next);
    select(figure);
    read();
  };

  const remove = (figure: HTMLElement) => {
    figure.remove();
    select(null);
    keepLastLine();
    read();
  };

  /** Adds pictures before a block, or after the one being written in. */
  const add = async (list: Iterable<File>, at?: { before: Element | null; side?: Side }) => {
    const here = at ?? { before: blockOf(selection.current?.startContainer)?.nextElementSibling ?? null };
    onError(null);
    for (const file of list) {
      if (box.current!.querySelectorAll(".doc-image").length >= LIMITS.pageImages) return onError(`A page can have up to ${LIMITS.pageImages} images.`);
      try {
        const { blob, width, height } = await prepareImage(file);
        if (!box.current) return; // closed meanwhile
        const key = `new-${crypto.randomUUID()}`;
        const url = URL.createObjectURL(blob);
        files.set(key, blob);
        previews.current.push(url);
        const figure = blockToDom({ image: key, alt: "", width, height, size: null }, () => url);
        box.current.insertBefore(figure, here.before?.parentNode === box.current ? here.before : null);
        update(figure, { side: here.side });
        keepLastLine();
        read();
      } catch {
        onError(`"${file.name}" couldn't be read. Try a JPEG or PNG.`);
      }
    }
  };

  /** Moves a paragraph or image past the one above or below. */
  const nudge = (block: HTMLElement | null, by: -1 | 1) => {
    const other = by < 0 ? block?.previousElementSibling : block?.nextElementSibling;
    if (!block || !other) return;
    const saved = selection.current && rangeEnds(selection.current);
    if (by < 0) other.before(block);
    else other.after(block);
    if (saved && !isFigure(block)) {
      // Moving it dropped the selection
      const range = document.createRange();
      range.setStart(saved.startContainer, saved.startOffset);
      range.setEnd(saved.endContainer, saved.endOffset);
      selection.current = range;
      restoreSelection();
    }
    block.scrollIntoView({ block: "nearest" });
    changed();
  };

  // ---------------------------------------------------------------- dragging

  /** Where something dropped here would go. The left and right thirds put it beside the text. */
  const dropAt = (x: number, y: number, moving?: Element) => {
    const { left, width } = contentBox(box.current!);
    const side: Side | undefined = x < left + width / 3 ? "left" : x > left + (width * 2) / 3 ? "right" : undefined;
    const others = Array.from(box.current!.children).filter((el) => el !== moving);
    const before = others.find((el) => {
      const r = el.getBoundingClientRect();
      return y < r.top + r.height / 2;
    });
    const edge = before ? before.getBoundingClientRect().top : (others.at(-1)?.getBoundingClientRect().bottom ?? 0);
    return { before: before ?? null, side, edge };
  };

  const markDrop = ({ side, edge }: ReturnType<typeof dropAt>) => {
    const outer = box.current!.parentElement!.getBoundingClientRect();
    const { left, width } = contentBox(box.current!);
    const w = side ? width / 2 : width;
    setDropMark({ top: edge - outer.top, left: left - outer.left + (side === "right" ? width - w : 0), width: w });
  };

  const onPointerDown = (e: PointerEvent) => {
    const target = e.target as HTMLElement;
    const figure = target.closest<HTMLElement>(".doc-image");
    if (!figure) return select(null);
    if (e.button !== 0) return;
    // On a touch screen the first tap selects, so a swipe over an image still scrolls the page
    if (e.pointerType === "touch" && figure.dataset.selected === undefined) return;
    e.preventDefault();
    figure.focus({ preventScroll: true });
    if (target.dataset.handle) resize(figure, target.dataset.handle as Side, e);
    else move(figure, e);
  };

  const move = (figure: HTMLElement, from: PointerEvent) => {
    let drop: ReturnType<typeof dropAt> | null = null;
    follow(figure, from, {
      onMove: (e) => {
        if (!drop && Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) < DRAG_FROM) return;
        if (e.clientY < SCROLL_EDGE) window.scrollBy(0, -12);
        else if (e.clientY > window.innerHeight - SCROLL_EDGE) window.scrollBy(0, 12);
        figure.dataset.moving = "";
        drop = dropAt(e.clientX, e.clientY, figure);
        markDrop(drop);
      },
      onEnd: (done) => {
        delete figure.dataset.moving;
        setDropMark(null);
        if (!done || !drop) return;
        box.current!.insertBefore(figure, drop.before);
        keepLastLine();
        update(figure, { side: drop.side });
      },
    });
  };

  const resize = (figure: HTMLElement, corner: Side, from: PointerEvent) => {
    const { side } = imageSettings(figure);
    const size = percentOf(figure);
    const width = figure.getBoundingClientRect().width;
    const reach = (corner === "left" ? -1 : 1) * (side ? 1 : 2); // in the middle, both edges move
    follow(figure, from, {
      onMove: (e) => {
        const wanted = size * Math.max(0, (width + reach * (e.clientX - from.clientX)) / width);
        update(figure, { size: Math.max(IMAGE_SIZE.min, Math.round(wanted)) });
      },
      onEnd: () => {},
    });
  };

  // ---------------------------------------------------------------- page events

  const onKeyDown = (e: KeyboardEvent) => {
    if (!isFigure(e.target as Node)) return;
    const figure = e.target as HTMLElement;
    const act = {
      Delete: () => remove(figure),
      Backspace: () => remove(figure),
      ArrowUp: () => nudge(figure, -1),
      ArrowDown: () => nudge(figure, 1),
    }[e.key];
    if (!act) return;
    e.preventDefault();
    act();
    if (figure.isConnected) figure.focus();
    else box.current!.focus();
  };

  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    const pictures = pictureFiles(e.clipboardData);
    if (pictures.length > 0) void add(pictures);
    // Words only: other sites' fonts and colours stay out
    else document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
  };

  const onDrop = (e: DragEvent) => {
    setDropMark(null);
    if (draggingText.current) return; // the browser moves it
    e.preventDefault();
    const pictures = pictureFiles(e.dataTransfer);
    if (pictures.length > 0) void add(pictures, dropAt(e.clientX, e.clientY));
  };

  const current = () => image?.figure ?? blockOf(selection.current?.startContainer);

  return (
    <div className="relative rounded-md border border-line bg-bg focus-within:border-accent focus-within:ring-1 focus-within:ring-accent">
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label={`${label}: image files`}
        onChange={(e) => {
          const list = Array.from(e.target.files ?? []);
          e.target.value = ""; // so the same file can be picked again
          void add(list);
        }}
      />
      {/* Stays in reach while a long page scrolls */}
      <div className="sticky top-0 z-10 rounded-t-md border-b border-line bg-card p-1.5">
        <div role="toolbar" aria-label="Text formatting" className="flex flex-wrap items-center gap-1">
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
            <ToolButton key={command} label={label} icon={icon} pressed={active[command] ?? false} onClick={() => run(command)} />
          ))}
          <ToolButton label="Clear formatting" icon="clearFormat" onClick={() => run("removeFormat")} />
          <ToolButton label="Move up" icon="moveUp" onClick={() => nudge(current(), -1)} />
          <ToolButton label="Move down" icon="moveDown" onClick={() => nudge(current(), 1)} />
          <ToolButton label="Add images" icon="image" onClick={() => input.current?.click()} />
        </div>
        {image && (
          <div role="toolbar" aria-label="Image" className="mt-1.5 flex flex-wrap items-center gap-1 border-t border-line pt-1.5">
            {SIDES.map(({ side, label, icon }) => (
              <ToolButton key={label} label={label} icon={icon} pressed={image.settings.side === side} onClick={() => update(image.figure, { side })} />
            ))}
            <input
              type="range"
              min={IMAGE_SIZE.min}
              max={maxImageSize(image.settings.side)}
              value={image.percent}
              onChange={(e) => update(image.figure, { size: Number(e.target.value) })}
              aria-label="Image size"
              aria-valuetext={`${image.percent}% of the page width`}
              className="mx-1 w-28 accent-accent"
            />
            <span className="w-11 text-right text-sm tabular-nums">{image.percent}%</span>
            <ToolButton label="Remove image" icon="trash" onClick={() => remove(image.figure)} />
            <input
              value={image.settings.alt}
              onChange={(e) => update(image.figure, { alt: e.target.value })}
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} // it would save the page
              maxLength={LIMITS.pageAlt}
              placeholder="Describe this image (alt text)"
              aria-label="Image description"
              className="h-9 min-w-40 flex-1 rounded-md border border-line bg-bg px-2 text-base outline-none focus:border-accent"
            />
          </div>
        )}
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
        onInput={changed}
        onPointerDown={onPointerDown}
        onFocus={(e) => select(isFigure(e.target) ? e.target : null)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onDragStart={() => (draggingText.current = true)}
        onDragEnd={() => (draggingText.current = false)}
        onDragOver={(e) => {
          if (draggingText.current || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          markDrop(dropAt(e.clientX, e.clientY));
        }}
        onDragLeave={() => setDropMark(null)}
        onDrop={onDrop}
        className="rich-text min-h-72 px-3 py-2 outline-none"
      />
      {dropMark && <div aria-hidden className="pointer-events-none absolute -mt-0.5 h-1 rounded-full bg-accent" style={dropMark} />}
    </div>
  );
}

function ToolButton({ label, icon, pressed, onClick }: { label: string; icon: IconName; pressed?: boolean; onClick: () => void }): ReactNode {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onMouseDown={(e) => e.preventDefault()} // keeps the selection
      onClick={onClick}
      className="chrome-button flex size-9 items-center justify-center"
    >
      <Icon name={icon} size={18} />
    </button>
  );
}

// ---------------------------------------------------------------- helpers

/** Where the text goes, inside the padding. */
function contentBox(el: HTMLElement) {
  const { left } = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const before = parseFloat(style.paddingLeft);
  return { left: left + el.clientLeft + before, width: el.clientWidth - before - parseFloat(style.paddingRight) };
}

const rangeEnds = ({ startContainer, startOffset, endContainer, endOffset }: Range) => ({ startContainer, startOffset, endContainer, endOffset });

const pictureFiles = (data: DataTransfer) => Array.from(data.files).filter((f) => f.type.startsWith("image/"));

/** Follows a pressed pointer until it's let go (done) or taken away. */
function follow(
  el: HTMLElement,
  { pointerId }: PointerEvent,
  { onMove, onEnd }: { onMove: (e: globalThis.PointerEvent) => void; onEnd: (done: boolean) => void },
) {
  const listening = new AbortController();
  const { signal } = listening;
  const end = (done: boolean) => {
    listening.abort();
    onEnd(done);
  };
  el.setPointerCapture(pointerId);
  el.addEventListener("pointermove", onMove, { signal });
  el.addEventListener("pointerup", () => end(true), { signal });
  el.addEventListener("pointercancel", () => end(false), { signal });
}
