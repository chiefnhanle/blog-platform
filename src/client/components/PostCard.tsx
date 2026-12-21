import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { MediaItem, Post, Profile } from "../../shared/types";
import { api, hasLiked, rememberLike } from "../api";
import { splitTags, stripTags } from "../../shared/tags";
import { Composer } from "./Composer";
import { Sheet } from "./Sheet";
import { LikeButton } from "./LikeButton";
import { COMMENTS_ON } from "../features";
import { Icon, fullDate, timeAgo } from "./ui";

/** Glides to the next image, or jumps there for people who asked their device for less motion. */
const scrollBehavior = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/** With `tags` (the page to filter), #tags link to its posts with that tag. */
export function Linkified({ text, tags }: { text: string; tags?: "gallery" | "feed" }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="nofollow noopener" className="text-link underline underline-offset-2">
            {p.replace(/^https?:\/\//, "").slice(0, 40)}
            {p.replace(/^https?:\/\//, "").length > 40 ? "…" : ""}
          </a>
        ) : tags ? (
          splitTags(p).map((s, j) =>
            "tag" in s ? (
              <Link key={`${i}-${j}`} to={`/echoof?${tags === "feed" ? "view=feed&" : ""}tags=${encodeURIComponent(`#${s.tag}`)}`} className="text-link hover:underline">
                {s.raw}
              </Link>
            ) : (
              s.text
            ),
          )
        ) : (
          p
        ),
      )}
    </>
  );
}

/** Width / height of what a post shows first, or null if unknown. */
function mediaRatio(media: MediaItem[]): number | null {
  const m = media[0];
  if (!m?.width || !m.height) return null;
  return media.length > 1 && media.every((x) => x.kind !== "page") ? carouselRatio(m) : m.width / m.height;
}

/** Like Instagram, 4:5 to 1.91:1; slides are shown whole inside it. */
function carouselRatio(m: MediaItem): number {
  return m.width && m.height ? Math.min(Math.max(m.width / m.height, 0.8), 1.91) : 1;
}

/**
 * How wide a post is in the feed: as wide as its photo is at 72% of the window's
 * height, so photos keep their shape and fit on screen. Never narrower than 30rem,
 * unless that would make it taller than 80% of the window. Phones: always full width.
 */
function feedWidth(media: MediaItem[]): string {
  if (media.length === 0) return "min(100%, 42rem)";
  const r = mediaRatio(media) ?? 1;
  return `min(100%, max(72dvh * ${r}, min(30rem, 80dvh * ${r})))`;
}

const MAX_DOTS = 10; // past this, a "3 / 40" counter is clearer than a row of dots

/** One photo on its own; several as a sideways carousel; a PDF as pages you scroll down. */
export function MediaGrid({ media, detail = false }: { media: MediaItem[]; detail?: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  if (media.length === 0) return null;
  const m0 = media[0];
  // The feed sizes posts to fit the window (feedWidth), so nothing needs cropping there
  const aspect = m0.width && m0.height ? { aspectRatio: `${Math.max(m0.width / m0.height, detail ? 0.75 : 0)}` } : undefined;
  // Square corners in the feed; the open post keeps its rounded frame
  const corners = detail ? "rounded-xl" : "";
  return (
    <>
      {media.some((m) => m.kind === "page") ? (
        <PageScroller media={media} onOpen={setOpen} detail={detail} />
      ) : media.length === 1 && m0.kind === "video" ? (
        <div
          className={`relative mt-4 overflow-hidden ${corners} border border-line bg-black first:mt-0`}
          style={aspect}
        >
          <Video m={m0} />
        </div>
      ) : media.length === 1 ? (
        <button
          onClick={(e) => {
            e.stopPropagation();
            setOpen(0);
          }}
          aria-label={m0.alt ? `Open photo: ${m0.alt}` : "Open photo"}
          className={`relative mt-4 block w-full overflow-hidden ${corners} border border-line bg-card first:mt-0`}
          style={aspect}
        >
          <img src={m0.url} alt={m0.alt ?? ""} loading="lazy" className="h-full w-full object-cover" />
          {m0.alt && <AltBadge />}
        </button>
      ) : (
        <Carousel media={media} onOpen={setOpen} corners={corners} />
      )}
      {open !== null && <Lightbox media={media} index={open} onClose={() => setOpen(null)} onIndex={setOpen} />}
    </>
  );
}

/**
 * A video post plays in place with the browser's own controls. Nothing loads
 * until you press play (preload="none"); the poster frame shows meanwhile.
 * Clicks stay inside so they don't open the post or the lightbox.
 */
function Video({ m }: { m: MediaItem }) {
  return (
    <video
      src={m.url}
      poster={m.posterUrl ?? undefined}
      controls
      playsInline
      preload="none"
      aria-label={m.alt || "Video"}
      onClick={(e) => e.stopPropagation()}
      className="h-full w-full object-contain"
    />
  );
}

function AltBadge() {
  return <span className="absolute bottom-2 left-2 rounded bg-black/70 px-1.5 text-[12px] font-bold text-white">ALT</span>;
}

/**
 * Native horizontal scroll with snap points, so swiping on phones and trackpads
 * just works. Arrows (desktop), a counter and dots follow the scroll position.
 * Sized to the first image (clamped like Instagram, 4:5 to 1.91:1); every slide
 * is shown whole (object-contain) so PDF pages are never cropped.
 */
function Carousel({ media, onOpen, corners }: { media: MediaItem[]; onOpen: (i: number) => void; corners: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const m0 = media[0];
  const ratio = carouselRatio(m0);

  const go = (i: number) => {
    const el = track.current;
    if (el) el.scrollTo({ left: Math.max(0, Math.min(i, media.length - 1)) * el.clientWidth, behavior: scrollBehavior() });
  };
  const arrow = "chrome-button absolute top-1/2 hidden -translate-y-1/2 p-1.5 sm:flex";

  return (
    <div
      className={`group relative mt-4 overflow-hidden ${corners} border border-line bg-card first:mt-0`}
      role="region"
      aria-roledescription="carousel"
      aria-label={`${media.length} images`}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(index + 1);
        if (e.key === "ArrowLeft") go(index - 1);
      }}
    >
      <div
        ref={track}
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{ aspectRatio: `${ratio}` }}
      >
        {media.map((m, i) =>
          m.kind === "video" ? (
            <div key={m.id} className="relative h-full w-full shrink-0 snap-center snap-always bg-black">
              <Video m={m} />
            </div>
          ) : (
            <button
              key={m.id}
              onClick={(e) => {
                e.stopPropagation();
                onOpen(i);
              }}
              aria-label={`Image ${i + 1} of ${media.length}${m.alt ? `: ${m.alt}` : ""}`}
              className="relative h-full w-full shrink-0 snap-center snap-always"
            >
              {/* Only images near the current one load, so a 100-page post stays light */}
              <img
                src={m.url}
                alt={m.alt ?? ""}
                loading={Math.abs(i - index) <= 2 ? "eager" : "lazy"}
                className="h-full w-full object-contain"
              />
              {m.alt && <AltBadge />}
            </button>
          ),
        )}
      </div>

      <span className="absolute top-2 right-2 rounded-full bg-black/75 px-2 py-0.5 text-[12px] font-semibold text-white tabular-nums">
        {index + 1} / {media.length}
      </span>
      {index > 0 && (
        <button onClick={() => go(index - 1)} aria-label="Previous image" className={`left-2 ${arrow}`}>
          <Icon name="back" size={18} />
        </button>
      )}
      {index < media.length - 1 && (
        <button onClick={() => go(index + 1)} aria-label="Next image" className={`right-2 ${arrow}`}>
          <Icon name="back" size={18} className="rotate-180" />
        </button>
      )}
      {media.length <= MAX_DOTS && (
        <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center gap-1.5">
          {media.map((m, i) => (
            <span key={m.id} className={`h-1.5 w-1.5 rounded-full shadow ring-1 ring-black/40 ${i === index ? "bg-white" : "bg-white/50"}`} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * A PDF post: pages stacked top to bottom in a window exactly the shape of the
 * first page, scrolled one page per swipe (snap points). At the first or last
 * page, scrolling carries on into the feed rather than getting stuck.
 *
 * The window scales with the screen both ways: it's as wide as the column, but
 * never taller than --doc-h; when that caps it, it gets narrower to keep the
 * page's shape (and centres), so there are never empty bands beside the page.
 * On the desktop post page, --doc-h is what's left of the window after the
 * header, caption and footer, so the post fits without scrolling.
 */
function PageScroller({ media, onOpen, detail }: { media: MediaItem[]; onOpen: (i: number) => void; detail: boolean }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const m0 = media[0];
  const ratio = m0.width && m0.height ? m0.width / m0.height : 0.707; // A4 if unknown

  const go = (i: number) => {
    const el = track.current;
    if (el) el.scrollTo({ top: Math.max(0, Math.min(i, media.length - 1)) * el.clientHeight, behavior: scrollBehavior() });
  };
  const btn = "chrome-button p-1.5";

  return (
    <div
      className={`relative mx-auto mt-4 overflow-hidden first:mt-0 [--doc-h:75dvh] ${detail ? "rounded-xl lg:[--doc-h:calc(100dvh_-_20rem)]" : ""}`}
      style={{ width: `min(100%, calc(var(--doc-h) * ${ratio}))`, aspectRatio: `${ratio}` }}
      role="region"
      aria-roledescription="document"
      aria-label={`${media.length} pages`}
    >
      <div
        ref={track}
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollTop / e.currentTarget.clientHeight))}
        className="flex h-full snap-y snap-mandatory flex-col overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {media.map((m, i) =>
          m.kind === "video" ? (
            <div key={m.id} className="relative h-full w-full flex-none snap-start snap-always bg-black">
              <Video m={m} />
            </div>
          ) : (
            <button
              key={m.id}
              onClick={(e) => {
                e.stopPropagation();
                onOpen(i);
              }}
              aria-label={`Page ${i + 1} of ${media.length}${m.alt ? `: ${m.alt}` : ""}`}
              className="relative h-full w-full flex-none snap-start snap-always"
            >
              <img
                src={m.url}
                alt={m.alt ?? ""}
                loading={Math.abs(i - index) <= 2 ? "eager" : "lazy"}
                className="h-full w-full object-contain"
              />
            </button>
          ),
        )}
      </div>

      <span className="absolute top-2 right-2 rounded-full bg-black/75 px-2 py-0.5 text-[12px] font-semibold text-white tabular-nums">
        {index + 1} / {media.length}
      </span>
      {media.length > 1 && (
        <div className="absolute right-2 bottom-2 flex flex-col gap-1">
          <button onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous page" className={btn}>
            <Icon name="back" size={16} className="rotate-90" />
          </button>
          <button onClick={() => go(index + 1)} disabled={index === media.length - 1} aria-label="Next page" className={btn}>
            <Icon name="back" size={16} className="-rotate-90" />
          </button>
        </div>
      )}
    </div>
  );
}

function Lightbox({
  media,
  index,
  onClose,
  onIndex,
}: {
  media: MediaItem[];
  index: number;
  onClose: () => void;
  onIndex: (i: number) => void;
}) {
  const m = media[index];
  const touchX = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // Focus moves into the viewer, and back to the photo that opened it when it closes
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    box.current?.focus();
    return () => opener?.focus();
  }, []);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Photo viewer"
      className="fixed inset-0 z-50 flex touch-pan-y items-center justify-center bg-black/90"
      // Swipe left/right to move between photos on touch screens
      onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touchX.current === null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        touchX.current = null;
        if (Math.abs(dx) < 50) return;
        if (dx < 0 && index < media.length - 1) onIndex(index + 1);
        if (dx > 0 && index > 0) onIndex(index - 1);
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        if (e.key === "ArrowRight" && index < media.length - 1) onIndex(index + 1);
        if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
        // Tab stays inside the viewer, rather than wandering to the page behind it
        if (e.key === "Tab") {
          const stops = [...e.currentTarget.querySelectorAll<HTMLElement>("button, video[controls]")];
          const [first, last] = [stops[0], stops.at(-1)];
          if (!first || !last) return;
          const at = document.activeElement;
          if (e.shiftKey && (at === first || at === e.currentTarget)) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && at === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }}
      tabIndex={-1}
      ref={box}
    >
      <button className="chrome-button absolute top-4 left-4 p-2" aria-label="Close">
        <Icon name="close" />
      </button>
      {m.kind === "video" ? (
        <video
          src={m.url}
          poster={m.posterUrl ?? undefined}
          controls
          autoPlay
          playsInline
          className="max-h-[92dvh] max-w-full"
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <img src={m.url} alt={m.alt ?? ""} className="max-h-[92dvh] max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
      )}
      {m.alt && (
        <p className="absolute inset-x-4 bottom-8 mx-auto max-w-xl rounded-lg bg-black/70 px-3 py-2 text-center text-sm text-white">
          {m.alt}
        </p>
      )}
      {media.length > MAX_DOTS && (
        <span className="absolute top-5 right-4 rounded-full bg-black/50 px-2.5 py-1 text-sm font-semibold text-white tabular-nums">
          {index + 1} / {media.length}
        </span>
      )}
      {media.length > 1 && media.length <= MAX_DOTS && (
        <div className="absolute bottom-1">
          {/* Each dot is a 24px target (WCAG 2.5.8), the dot itself still small */}
          {media.map((_, i) => (
            <button
              key={i}
              onClick={(e) => {
                e.stopPropagation();
                onIndex(i);
              }}
              className="inline-flex size-6 items-center justify-center"
              aria-label={`Image ${i + 1}`}
              aria-current={i === index ? "true" : undefined}
            >
              <span className={`h-2 w-2 rounded-full ring-1 ring-black/40 ${i === index ? "bg-white" : "bg-white/40"}`} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PostCard({
  post,
  profile,
  detail = false,
  onDeleted,
  onEdited,
}: {
  post: Post;
  profile: Profile;
  detail?: boolean;
  onDeleted?: () => void;
  onEdited?: (post: Post) => void;
}) {
  const [editing, setEditing] = useState(false);
  const dirty = useRef(false); // are there edits to lose?
  const onDirty = useCallback((d: boolean) => {
    dirty.current = d;
  }, []);
  const closeEditor = useCallback(() => {
    if (!dirty.current || confirm("Throw away your changes?")) setEditing(false);
  }, []);

  const remove = async () => {
    if (!confirm("Delete this post?")) return;
    await api.deletePost(post.id);
    onDeleted?.();
  };

  // The server already leaves tags out for visitors; this covers posts loaded before signing out
  const content = profile.isAdmin ? post.content : stripTags(post.content);

  return (
    <article className={detail ? "border-b border-line py-5 sm:py-6" : "py-10 sm:py-14" /* the feed: plenty of room between posts */}>
      <div className={detail ? undefined : "mx-auto max-sm:w-full!"} style={detail ? undefined : { width: feedWidth(post.media) }}>
        {content && (
          <p className={`whitespace-pre-wrap break-words leading-relaxed ${detail ? "text-xl" : "text-[17px]"}`}>
            <Linkified text={content} tags={detail ? "gallery" : "feed"} />
          </p>
        )}
        <MediaGrid media={post.media} detail={detail} />
        <footer className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-muted">
          {/* The date first, straight under the post, then the comment and like counts */}
          <Link to={`/posts/${post.id}`} className="whitespace-nowrap hover:text-fg hover:underline" title={fullDate(post.createdAt)}>
            {detail ? fullDate(post.createdAt) : timeAgo(post.createdAt)}
          </Link>
          <span>·</span>
          {COMMENTS_ON && (
            <>
              <Link to={`/posts/${post.id}`} className="flex items-center gap-1.5 whitespace-nowrap hover:text-fg">
                <Icon name="comment" size={17} />
                {post.commentCount > 0 ? post.commentCount : detail ? "0" : "Comment"}
              </Link>
              <span>·</span>
            </>
          )}
          <LikeButton
            initiallyLiked={hasLiked(post.id)}
            initialCount={post.likeCount}
            like={async (liked) => {
              const { likeCount } = await api.like(post.id, liked);
              rememberLike(post.id, liked);
              return likeCount;
            }}
          />
          {profile.isAdmin && (
            <div className="ml-auto flex gap-2">
              <button onClick={() => setEditing(true)} className="chrome-button p-2" aria-label="Edit post">
                <Icon name="edit" size={18} />
              </button>
              <button onClick={remove} className="chrome-button p-2" aria-label="Delete post">
                <Icon name="trash" size={18} />
              </button>
            </div>
          )}
        </footer>
      </div>
      {editing && profile.isAdmin && (
        <Sheet title="Edit post" onClose={closeEditor}>
          <Composer
            profile={profile}
            post={post}
            onDirty={onDirty}
            onPosted={(saved) => {
              setEditing(false);
              onEdited?.(saved);
            }}
          />
        </Sheet>
      )}
    </article>
  );
}
