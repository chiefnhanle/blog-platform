import { useRef } from "react";
import { Link } from "react-router";
import { cleanSize, FRAME_LABELS, FRAMES, frameAspect, SIZE, type Frame, type PostLayout } from "../../shared/layout";
import { stripTags } from "../../shared/tags";
import type { MediaItem, Post } from "../../shared/types";
import { Icon } from "./ui";

/**
 * The gallery: an even grid, three columns on laptops and two on phones, whatever
 * each post's shape or size. Each tile keeps its own shape and sits in the middle
 * of its cell; its size sets how much of the cell's width it takes (see tileStyle),
 * so a size-1 tile fills most of its column and a smaller one sits inside it.
 *
 * With `edit`, tiles stop being links and get controls to change their shape
 * and size (changes go to onChange; the caller saves them).
 */
export function Gallery({
  posts,
  edit,
  layouts,
  onChange,
}: {
  posts: Post[];
  edit?: boolean;
  /** Unsaved edits by post id, shown instead of the saved layout */
  layouts?: Record<string, PostLayout>;
  onChange?: (id: string, layout: PostLayout) => void;
}) {
  const withPhotos = posts.filter((p) => p.media.length > 0);
  if (withPhotos.length === 0) return <p className="p-10 text-center text-muted">No photos yet.</p>;
  return (
    // Two columns on phones, three from 640px up. The gaps scale with the screen: across, 24px on
    // phones up to 72px on wide screens; down, a little more, 40px up to 112px, so each post has room
    <div className="mt-1 grid grid-cols-2 items-center justify-items-center gap-x-[clamp(24px,5vw,72px)] gap-y-[clamp(40px,7vw,112px)] sm:grid-cols-3">
      {withPhotos.map((post) => {
        const layout = layouts?.[post.id] ?? post.layout;
        return edit ? (
          <EditableTile key={post.id} post={post} layout={layout} onChange={(l) => onChange?.(post.id, l)} />
        ) : (
          <Link
            key={post.id}
            to={`/posts/${post.id}`}
            aria-label={tileLabel(post)}
            data-created={post.createdAt}
            style={tileStyle(layout, post.media[0])}
            className={`group relative overflow-hidden bg-card ${roundness(layout.frame)}`}
          >
            <TileImage cover={post.media[0]} hoverZoom />
            {post.media[0].kind === "video" && post.media.length === 1 && <Badge icon="play" />}
            {post.media.length > 1 && <Badge icon="multiple" />}
          </Link>
        );
      })}
    </div>
  );
}

/**
 * What a screen reader says for a tile: the photo's description, else the start of the caption,
 * else its date, so no tile is just "link". Then what's behind it: a video, or several items.
 */
function tileLabel(post: Post): string {
  const cover = post.media[0];
  const caption = stripTags(post.content ?? "").trim().split(/\s+/);
  const words = cover.alt?.trim() || (caption[0] ? caption.slice(0, 12).join(" ") + (caption.length > 12 ? "…" : "") : "");
  const what = words || `Post from ${new Date(post.createdAt).toLocaleDateString(undefined, { dateStyle: "long" })}`;
  const more = post.media.length > 1 ? `, ${post.media.length} items` : cover.kind === "video" ? ", video" : "";
  return what + more;
}

/**
 * A tile's shape, and its width as a share of its grid cell: size 0.5 is half the cell, size 1
 * three quarters, and 1.5 or more the whole cell (a grid column is as wide as a tile can get).
 */
export function tileStyle(layout: PostLayout, cover: Pick<MediaItem, "width" | "height"> | undefined): React.CSSProperties {
  const aspect = frameAspect(layout.frame, cover);
  const share = Math.min(100, 25 + 50 * layout.size);
  return { width: `${share}%`, aspectRatio: String(aspect) };
}

export function roundness(frame: Frame) {
  return frame === "oval" || frame === "circle" ? "rounded-[50%]" : "";
}

/** A video's tile is its poster frame. */
function TileImage({ cover, hoverZoom }: { cover: MediaItem; hoverZoom?: boolean }) {
  return (
    <img
      src={cover.kind === "video" ? (cover.posterUrl ?? "") : cover.url}
      alt={cover.alt ?? ""}
      loading="lazy"
      draggable={false}
      className={`h-full w-full object-cover ${hoverZoom ? "motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-105" : ""}`}
    />
  );
}

function Badge({ icon }: { icon: "play" | "multiple" }) {
  return <Icon name={icon} size={18} className="absolute top-2 right-2 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" />;
}

/** A tile in edit mode: shape picker, smaller/bigger buttons, and a corner handle to drag-resize. */
function EditableTile({ post, layout, onChange }: { post: Post; layout: PostLayout; onChange: (l: PostLayout) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; size: number; width: number } | null>(null);
  const setSize = (size: number) => onChange({ ...layout, size: cleanSize(size) });
  const btn = "chrome-button p-1.5";

  return (
    <div
      ref={ref}
      data-created={post.createdAt}
      style={tileStyle(layout, post.media[0])}
      className="relative outline-2 outline-offset-1 outline-dashed outline-muted/60"
    >
      <div className={`h-full w-full overflow-hidden bg-card ${roundness(layout.frame)}`}>
        <TileImage cover={post.media[0]} />
      </div>

      <select
        value={layout.frame}
        onChange={(e) => onChange({ ...layout, frame: e.target.value as Frame })}
        aria-label="Tile shape"
        className="absolute top-1.5 left-1.5 max-w-[calc(100%-0.75rem)] rounded-full bg-black/70 px-2 py-1 text-[12px] text-white outline-none"
      >
        {FRAMES.map((f) => (
          <option key={f} value={f}>
            {FRAME_LABELS[f]}
          </option>
        ))}
      </select>

      <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1">
        <button onClick={() => setSize(layout.size - SIZE.step)} disabled={layout.size <= SIZE.min} className={btn} aria-label="Smaller">
          <Icon name="minus" size={14} />
        </button>
        <span className="rounded-full bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white tabular-nums">{layout.size}×</span>
        <button onClick={() => setSize(layout.size + SIZE.step)} disabled={layout.size >= SIZE.max} className={btn} aria-label="Bigger">
          <Icon name="plus" size={14} />
        </button>
      </div>

      {/* Drag the corner out to grow, in to shrink */}
      <div
        role="presentation"
        title="Drag to resize"
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, size: layout.size, width: ref.current?.offsetWidth || 1 };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const delta = Math.abs(e.clientX - d.x) > Math.abs(e.clientY - d.y) ? e.clientX - d.x : e.clientY - d.y;
          setSize(d.size * Math.max(0.1, 1 + delta / d.width));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        className="absolute right-0 bottom-0 flex h-7 w-7 cursor-nwse-resize touch-none items-end justify-end p-1"
      >
        <Icon name="resize" size={16} className="text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
      </div>
    </div>
  );
}
