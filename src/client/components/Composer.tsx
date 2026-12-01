import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { toTag } from "../../shared/categories";
import { postTags, tagAtCaret } from "../../shared/tags";
import { LIMITS, type Category, type MediaItem, type Post, type Profile } from "../../shared/types";
import { api, prepareImage } from "../api";
import { renderPdfPages } from "../pdf";
import { DEFAULT_LAYOUT, FRAME_LABELS, FRAMES, SIZE, type PostLayout } from "../../shared/layout";
import { roundness, tileStyle } from "./Gallery";
import { Button, Icon } from "./ui";

interface Draft {
  key: string;
  /** A photo to shrink at post time, a PDF page that's already rendered, a video, or what the post being edited already has */
  source: File | { blob: Blob; width: number; height: number } | { video: File; width: number; height: number } | { existing: MediaItem };
  preview: string;
  alt: string;
}

const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
const isVideo = (f: File) => f.type.startsWith("video/");
const isVideoDraft = (d: Draft) => "video" in d.source || ("existing" in d.source && d.source.existing.kind === "video");
const existingDraft = (m: MediaItem): Draft => ({ key: m.id, source: { existing: m }, preview: m.url, alt: m.alt ?? "" });

/** A date as <input type="datetime-local"> has it: the owner's own time, to the minute. */
function toLocalInput(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${String(date.getFullYear()).padStart(4, "0")}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return `${day}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** A video's length and size, read by the browser without uploading it. */
export function videoInfo(url: string): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => resolve({ duration: v.duration, width: v.videoWidth, height: v.videoHeight });
    v.onerror = () => reject(new Error("This browser can't read that video"));
    v.src = url;
  });
}

/** Writes a new post or, given one, edits it: everything about it, and its date. */
export function Composer({
  profile,
  post,
  onPosted,
  onDirty,
}: {
  profile: Profile;
  post?: Post;
  onPosted: (post: Post) => void;
  /** Whether there are edits to lose */
  onDirty?: (dirty: boolean) => void;
}) {
  const [text, setText] = useState(post?.content ?? "");
  const [drafts, setDrafts] = useState<Draft[]>(() => post?.media.map(existingDraft) ?? []);
  const [layout, setLayout] = useState<PostLayout>(post?.layout ?? DEFAULT_LAYOUT);
  const [date, setDate] = useState(post ? toLocalInput(new Date(post.createdAt)) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<string | null>(null); // "Reading report.pdf… 3/12"
  const count = useRef(0); // drafts.length, readable while a PDF is still rendering
  count.current = drafts.length;
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [highlight, setHighlight] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  // "#" picks a category option: only your categories' options are suggested
  const typing = tagAtCaret(text, caret);
  const suggestions = typing && !dismissed ? categorySuggestions(profile.categories, typing.tag, text) : [];
  const active = Math.min(highlight, suggestions.length - 1);

  const trackCaret = (el: HTMLTextAreaElement) => setCaret(el.selectionStart);

  const pickTag = (tag: string) => {
    if (!typing) return;
    const insert = `#${tag} `;
    const rest = text.slice(caret).replace(/^[\p{L}\p{N}_-]*\s?/u, ""); // drop the rest of the word being replaced
    const next = text.slice(0, typing.start) + insert + rest;
    const pos = typing.start + insert.length;
    caretAfterRender.current = pos;
    setText(next);
    setCaret(pos);
    setHighlight(0);
  };

  // Put the caret after an inserted tag in the same render as the new text, so
  // a key pressed straight after picking can't land before the "#"
  const caretAfterRender = useRef<number | null>(null);
  useLayoutEffect(() => {
    const pos = caretAfterRender.current;
    if (pos === null || !textarea.current) return;
    caretAfterRender.current = null;
    textarea.current.focus();
    textarea.current.setSelectionRange(pos, pos);
  }, [text]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggestions.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setHighlight((active + step + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      pickTag(suggestions[active].tag);
    } else if (e.key === "Escape") {
      e.stopPropagation(); // close the suggestions, not the whole sheet
      setDismissed(true);
    }
  };

  const dateChanged = !!post && date !== toLocalInput(new Date(post.createdAt));
  const dirty =
    !!post &&
    (dateChanged ||
      text !== post.content ||
      layout.frame !== post.layout.frame ||
      layout.size !== post.layout.size ||
      drafts.length !== post.media.length ||
      drafts.some((d, i) => d.key !== post.media[i].id || d.alt !== (post.media[i].alt ?? "")));
  useEffect(() => onDirty?.(dirty), [dirty, onDirty]);

  useEffect(() => () => drafts.forEach((d) => URL.revokeObjectURL(d.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = textarea.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [text]);

  /** Photos and videos are added as they are; a PDF is added as one image per page, in order. */
  const addFiles = async (list: FileList | null) => {
    if (!list || reading) return;
    setError(null);
    const files = Array.from(list).filter((f) => f.type.startsWith("image/") || isPdf(f) || isVideo(f));
    for (const file of files) {
      const room = LIMITS.mediaPerPost - count.current;
      if (room <= 0) {
        setError(`A post can hold up to ${LIMITS.mediaPerPost} images, so some were left out.`);
        return;
      }
      if (isVideo(file)) {
        // Checked here so nothing is uploaded only to be refused (or cut short)
        if (file.size > LIMITS.videoUploadBytes) {
          setError(`${file.name} is over 100 MB.`);
          continue;
        }
        const preview = URL.createObjectURL(file);
        try {
          const { duration, width, height } = await videoInfo(preview);
          if (duration > LIMITS.videoSeconds + 0.5) {
            URL.revokeObjectURL(preview);
            setError(`Videos can be up to ${LIMITS.videoSeconds} seconds (${file.name} is ${Math.round(duration)}s).`);
            continue;
          }
          count.current++;
          setDrafts((d) => [...d, { key: crypto.randomUUID(), source: { video: file, width, height }, preview, alt: "" }]);
        } catch (e) {
          URL.revokeObjectURL(preview);
          setError(`${file.name}: ${(e as Error).message}`);
        }
        continue;
      }
      if (!isPdf(file)) {
        const draft = { key: crypto.randomUUID(), source: file, preview: URL.createObjectURL(file), alt: "" };
        count.current++;
        setDrafts((d) => [...d, draft]);
        continue;
      }
      const name = file.name.replace(/\.pdf$/i, "");
      setReading(`Reading ${file.name}…`);
      try {
        const { total } = await renderPdfPages(file, room, ({ blob, width, height, page, total }) => {
          setReading(`Reading ${file.name}… ${page}/${Math.min(total, room)}`);
          const draft = { key: crypto.randomUUID(), source: { blob, width, height }, preview: URL.createObjectURL(blob), alt: `${name}, page ${page} of ${total}` };
          count.current++;
          setDrafts((d) => [...d, draft]);
        });
        if (total > room) setError(`Only the first ${room} of ${total} pages fit (up to ${LIMITS.mediaPerPost} images per post).`);
      } catch (e) {
        setError(`Couldn't read ${file.name}: ${(e as Error).message}`);
      } finally {
        setReading(null);
      }
    }
  };

  const move = (key: string, by: -1 | 1) =>
    setDrafts((all) => {
      const i = all.findIndex((d) => d.key === key);
      const j = i + by;
      if (i < 0 || j < 0 || j >= all.length) return all;
      const next = [...all];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const media = [];
      for (const [i, d] of drafts.entries()) {
        const n = drafts.length > 1 ? ` ${i + 1}/${drafts.length}` : "";
        const s = d.source;
        if ("existing" in s) {
          media.push({ id: s.existing.id, alt: d.alt });
          continue;
        }
        if ("video" in s) {
          setReading(`Uploading and compressing video${n}… this can take a minute`);
          const { id } = await api.uploadVideo(s.video, s.width, s.height);
          media.push({ id, alt: d.alt });
          continue;
        }
        if (n) setReading(`Uploading${n}…`);
        const { blob, width, height } = s instanceof File ? await prepareImage(s) : s;
        const { id } = await api.uploadMedia(blob, width, height, s instanceof File ? "photo" : "page");
        media.push({ id, alt: d.alt });
      }
      if (post) {
        // An unchanged date keeps its seconds, which the field doesn't show
        const createdAt = dateChanged ? new Date(date).toISOString() : undefined;
        onPosted(await api.updatePost(post.id, { content: text, media, layout, createdAt }));
        return;
      }
      const created = await api.createPost(text, media, layout);
      drafts.forEach((d) => URL.revokeObjectURL(d.preview));
      setText("");
      setDrafts([]);
      setLayout(DEFAULT_LAYOUT);
      onPosted(created);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setReading(null);
    }
  };

  const remaining = LIMITS.postContent - text.length;
  const canPost = !busy && !reading && remaining >= 0 && (text.trim().length > 0 || drafts.length > 0) && (!post || (dirty && !!date));

  return (
    <div
      className="flex gap-3 rounded-xl border border-line bg-card p-4"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        addFiles(e.dataTransfer.files);
      }}
    >
      <div className="min-w-0 flex-1">
        {post && (
          <label className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px]">
            Date and time
            <input
              type="datetime-local"
              value={date}
              min="1900-01-02T00:00"
              max={toLocalInput(new Date())}
              onChange={(e) => setDate(e.target.value)}
              className="min-w-0 rounded-md border border-line bg-bg px-3 py-2 text-base outline-none focus:border-accent focus:ring-1 focus:ring-accent [&::-webkit-calendar-picker-indicator]:opacity-70"
            />
          </label>
        )}
        <textarea
          ref={textarea}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            trackCaret(e.target);
            setHighlight(0);
            setDismissed(false);
          }}
          onSelect={(e) => trackCaret(e.currentTarget)}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={suggestions.length > 0}
          aria-controls="tag-suggestions"
          aria-activedescendant={suggestions.length > 0 ? `tag-suggestion-${active}` : undefined}
          onPaste={(e) => addFiles(e.clipboardData.files)}
          placeholder="Share a photo… type # to pick categories"
          rows={3}
          autoFocus
          className="w-full resize-none bg-transparent py-1 text-lg outline-none sm:py-2 sm:text-xl placeholder:text-muted"
        />
        {suggestions.length > 0 && (
          <ul id="tag-suggestions" role="listbox" aria-label="Category suggestions" className="mb-1 flex flex-wrap gap-1.5">
            {suggestions.map(({ tag, label, category }, i) => (
              <li
                key={tag}
                id={`tag-suggestion-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()} // keep the textarea focused
                onClick={() => pickTag(tag)}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-sm transition-colors ${
                  i === active ? "border-fg text-fg" : "border-line text-muted hover:border-fg hover:text-fg"
                }`}
              >
                <span className="text-xs opacity-70">{category}:</span> {label} <span className="text-xs opacity-70">#{tag}</span>
              </li>
            ))}
          </ul>
        )}
        {drafts.length === 1 && (
          <div className="mt-2">
            <DraftCard draft={drafts[0]} onAlt={(alt) => setDrafts([{ ...drafts[0], alt }])} onRemove={() => setDrafts([])} />
          </div>
        )}
        {drafts.length > 1 && (
          // Several images: a scrollable strip, in the order the carousel will show them
          <ol aria-label="Images in this post" className="-mx-1 mt-2 flex snap-x gap-2 overflow-x-auto px-1 pb-2">
            {drafts.map((d, i) => (
              <li key={d.key} className="w-40 shrink-0 snap-start sm:w-44">
                <DraftCard
                  draft={d}
                  index={i}
                  compact
                  onAlt={(alt) => setDrafts((all) => all.map((x) => (x.key === d.key ? { ...x, alt } : x)))}
                  onRemove={() => setDrafts((all) => all.filter((x) => x.key !== d.key))}
                  onMove={(by) => move(d.key, by)}
                  first={i === 0}
                  last={i === drafts.length - 1}
                />
              </li>
            ))}
          </ol>
        )}
        {drafts.length > 0 && <TilePicker key={drafts[0].key} cover={drafts[0]} layout={layout} onChange={setLayout} />}
        {reading && (
          <p role="status" className="mt-2 flex items-center gap-2 text-[14px] text-muted">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-line border-t-accent" />
            {reading}
          </p>
        )}
        {error && <p className="mt-2 text-[14px] text-red-500">{error}</p>}
        <div className="mt-2 flex items-center border-t border-line pt-2">
          <input ref={fileInput} type="file" accept="image/*,video/*,application/pdf,.pdf" multiple hidden onChange={(e) => (addFiles(e.target.files), (e.target.value = ""))} />
          <button
            onClick={() => fileInput.current?.click()}
            disabled={drafts.length >= LIMITS.mediaPerPost || !!reading}
            className="chrome-button p-2"
            aria-label="Add photos, videos or a PDF"
            title={`Add photos, videos (up to ${LIMITS.videoSeconds}s) or a PDF — up to ${LIMITS.mediaPerPost} items; each PDF page counts as one`}
          >
            <Icon name="image" size={20} />
          </button>
          <div className="ml-auto flex items-center gap-3">
            {text.length > LIMITS.postContent - 200 && (
              <span className={`text-[13px] ${remaining < 0 ? "text-red-500" : "text-muted"}`}>{remaining}</span>
            )}
            <Button onClick={submit} disabled={!canPost}>
              {post ? (busy ? "Saving…" : "Save") : busy ? "Posting…" : "Post"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Category options for the "#" autocomplete. What's typed after "#" can match
 * the option ("#fil" → Film), its tag, or the category ("#type" → every Type
 * option). Options already in the caption aren't offered again.
 */
function categorySuggestions(categories: Category[], typed: string, text: string) {
  const used = new Set(postTags({ content: text }));
  const out: { tag: string; label: string; category: string }[] = [];
  for (const c of categories) {
    const catMatch = toTag(c.label).startsWith(typed);
    for (const o of c.options) {
      if (used.has(o.tag) && o.tag !== typed) continue;
      if (o.tag === typed) continue; // already typed in full
      if (catMatch || o.tag.startsWith(typed) || toTag(o.label).startsWith(typed)) out.push({ tag: o.tag, label: o.label, category: c.label });
    }
  }
  return out.slice(0, 8);
}

/** How this post's tile will look in the gallery: shape chips, a size slider, and a live preview. */
function TilePicker({ cover, layout, onChange }: { cover: Draft; layout: PostLayout; onChange: (l: PostLayout) => void }) {
  // "Original" follows the cover's own shape, which for a photo is only known once it loads
  const [dims, setDims] = useState<{ width: number; height: number } | undefined>(() => {
    const { width, height } = "existing" in cover.source ? cover.source.existing : "width" in cover.source ? cover.source : {};
    return width && height ? { width, height } : undefined;
  });
  const style = tileStyle(layout, dims);
  return (
    <fieldset className="mt-3 rounded-xl border border-line p-3">
      <legend className="px-1 text-[13px] font-semibold text-muted">Gallery tile</legend>
      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          <div role="radiogroup" aria-label="Tile shape" className="flex flex-wrap gap-1.5">
            {FRAMES.map((f) => (
              <button
                key={f}
                role="radio"
                aria-checked={layout.frame === f}
                onClick={() => onChange({ ...layout, frame: f })}
                className={`chrome-button px-2.5 py-1 text-[13px] ${layout.frame === f ? "chrome-button-in" : ""}`}
              >
                {FRAME_LABELS[f]}
              </button>
            ))}
          </div>
          <label className="mt-3 flex items-center gap-2 text-[13px] text-muted">
            Size
            <input
              type="range"
              min={SIZE.min}
              max={SIZE.max}
              step={SIZE.step}
              value={layout.size}
              onChange={(e) => onChange({ ...layout, size: Number(e.target.value) })}
              className="min-w-0 flex-1 accent-accent"
            />
            <span className="w-9 text-right text-fg tabular-nums">{layout.size}×</span>
          </label>
        </div>
        {/* Preview at a fixed height per size step, so the slider visibly does something */}
        <div className="flex h-24 w-24 shrink-0 items-center justify-center">
          <div
            style={{ aspectRatio: style.aspectRatio, height: `${Math.min(100, 30 + layout.size * 23)}%`, maxWidth: "100%" }}
            className={`overflow-hidden bg-card ${roundness(layout.frame)}`}
          >
            {isVideoDraft(cover) ? (
              <video src={cover.preview} muted playsInline className="h-full w-full object-cover" />
            ) : (
              <img
                src={cover.preview}
                alt=""
                onLoad={(e) => !dims && setDims({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
                className="h-full w-full object-cover"
              />
            )}
          </div>
        </div>
      </div>
    </fieldset>
  );
}

function DraftCard({
  draft,
  index,
  compact,
  first,
  last,
  onAlt,
  onRemove,
  onMove,
}: {
  draft: Draft;
  index?: number;
  compact?: boolean;
  first?: boolean;
  last?: boolean;
  onAlt: (alt: string) => void;
  onRemove: () => void;
  onMove?: (by: -1 | 1) => void;
}) {
  const overlay = "chrome-button p-1.5";
  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <div className="relative">
        {isVideoDraft(draft) ? (
          <video src={draft.preview} muted playsInline controls={!compact} className={compact ? "aspect-square w-full bg-black object-contain" : "max-h-72 w-full bg-black object-contain"} />
        ) : (
          <img src={draft.preview} alt="" className={compact ? "aspect-square w-full bg-white object-contain" : "max-h-72 w-full object-cover"} />
        )}
        <button onClick={onRemove} className={`absolute top-2 left-2 ${overlay}`} aria-label="Remove image">
          <Icon name="close" size={16} />
        </button>
        {index !== undefined && (
          <span className="absolute top-2 right-2 rounded-full bg-black/70 px-2 py-0.5 text-[12px] font-semibold text-white tabular-nums">{index + 1}</span>
        )}
        {onMove && (
          <div className="absolute right-2 bottom-2 flex gap-1">
            <button onClick={() => onMove(-1)} disabled={first} className={overlay} aria-label="Move earlier">
              <Icon name="back" size={14} />
            </button>
            <button onClick={() => onMove(1)} disabled={last} className={overlay} aria-label="Move later">
              <Icon name="back" size={14} className="rotate-180" />
            </button>
          </div>
        )}
      </div>
      <input
        value={draft.alt}
        onChange={(e) => onAlt(e.target.value)}
        placeholder={compact ? "Alt text" : "Describe this image (alt text)"}
        maxLength={1500}
        className="w-full border-t border-line bg-transparent px-3 py-2 text-base outline-none sm:text-[14px]"
      />
    </div>
  );
}
