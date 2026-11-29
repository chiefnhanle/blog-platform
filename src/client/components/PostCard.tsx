import { useRef, useState } from "react";
import { Link } from "react-router";
import type { MediaItem, Post, Profile } from "../../shared/types";
import { api, hasLiked, rememberLike } from "../api";
import { Avatar, Icon, fullDate, timeAgo } from "./ui";

export function Linkified({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="nofollow noopener" className="text-link underline underline-offset-2">
            {p.replace(/^https?:\/\//, "").slice(0, 40)}
            {p.replace(/^https?:\/\//, "").length > 40 ? "…" : ""}
          </a>
        ) : (
          p
        ),
      )}
    </>
  );
}

export function MediaGrid({ media }: { media: MediaItem[] }) {
  const [open, setOpen] = useState<number | null>(null);
  if (media.length === 0) return null;
  const single = media.length === 1;
  const m0 = media[0];
  return (
    <>
      <div
        className={`mt-4 grid gap-0.5 overflow-hidden rounded-xl border border-line ${single ? "" : "aspect-[16/9] grid-cols-2"} ${media.length > 2 ? "grid-rows-2" : ""}`}
        style={single && m0.width && m0.height ? { aspectRatio: `${Math.max(m0.width / m0.height, 0.75)}` } : undefined}
      >
        {media.map((m, i) => (
          <button
            key={m.id}
            onClick={(e) => {
              e.stopPropagation();
              setOpen(i);
            }}
            className={`relative block h-full w-full bg-card ${media.length === 3 && i === 0 ? "row-span-2" : ""}`}
          >
            <img src={m.url} alt={m.alt ?? ""} loading="lazy" className="h-full w-full object-cover" />
            {m.alt && <span className="absolute bottom-2 left-2 rounded bg-black/70 px-1.5 text-[12px] font-bold text-white">ALT</span>}
          </button>
        ))}
      </div>
      {open !== null && <Lightbox media={media} index={open} onClose={() => setOpen(null)} onIndex={setOpen} />}
    </>
  );
}

function Lightbox({ media, index, onClose, onIndex }: { media: MediaItem[]; index: number; onClose: () => void; onIndex: (i: number) => void }) {
  const m = media[index];
  const touchX = useRef<number | null>(null);
  return (
    <div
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
      }}
      tabIndex={-1}
      ref={(el) => el?.focus()}
    >
      <button className="absolute top-4 left-4 rounded-full bg-black/50 p-2 text-white hover:bg-black/70" aria-label="Close">
        <Icon name="close" />
      </button>
      <img src={m.url} alt={m.alt ?? ""} className="max-h-[92dvh] max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
      {m.alt && <p className="absolute inset-x-4 bottom-8 mx-auto max-w-xl rounded-lg bg-black/70 px-3 py-2 text-center text-sm text-white">{m.alt}</p>}
      {media.length > 1 && (
        <div className="absolute bottom-3 flex gap-1.5">
          {media.map((_, i) => (
            <button
              key={i}
              onClick={(e) => {
                e.stopPropagation();
                onIndex(i);
              }}
              className={`h-2 w-2 rounded-full ${i === index ? "bg-white" : "bg-white/40"}`}
              aria-label={`Image ${i + 1}`}
            />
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
}: {
  post: Post;
  profile: Profile;
  detail?: boolean;
  onDeleted?: () => void;
}) {
  const remove = async () => {
    if (!confirm("Delete this post?")) return;
    await api.deletePost(post.id);
    onDeleted?.();
  };

  return (
    <article className="border-b border-line py-5 sm:py-6">
      <header className="flex items-center gap-3">
        <Avatar src={profile.avatarUrl} name={profile.displayName} size={48} />
        <div className="min-w-0">
          <div className="truncate text-lg font-semibold">{profile.displayName}</div>
          <div className="truncate text-muted">@{profile.handle}</div>
        </div>
        {profile.isAdmin && (
          <button onClick={remove} className="-mr-2 ml-auto rounded-full p-2.5 text-muted hover:bg-red-500/10 hover:text-red-500" aria-label="Delete post">
            <Icon name="trash" size={18} />
          </button>
        )}
      </header>
      {post.content && (
        <p className={`mt-4 whitespace-pre-wrap break-words leading-relaxed ${detail ? "text-xl" : "text-[17px]"}`}>
          <Linkified text={post.content} />
        </p>
      )}
      <MediaGrid media={post.media} />
      <footer className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-muted">
        <Link to={`/posts/${post.id}`} className="whitespace-nowrap hover:text-fg hover:underline" title={fullDate(post.createdAt)}>
          {detail ? fullDate(post.createdAt) : timeAgo(post.createdAt)}
        </Link>
        <span>·</span>
        <Link to={`/posts/${post.id}`} className="flex items-center gap-1.5 whitespace-nowrap hover:text-fg">
          <Icon name="comment" size={17} />
          {post.commentCount > 0 ? post.commentCount : detail ? "0" : "Comment"}
        </Link>
        <span>·</span>
        <LikeButton postId={post.id} initialCount={post.likeCount} />
      </footer>
    </article>
  );
}

function LikeButton({ postId, initialCount }: { postId: string; initialCount: number }) {
  const [liked, setLiked] = useState(() => hasLiked(postId));
  const [count, setCount] = useState(initialCount);
  const [pending, setPending] = useState(false);

  const toggle = async () => {
    if (pending) return;
    const next = !liked;
    // Optimistic: update straight away, roll back if the server says no.
    setLiked(next);
    setCount((n) => Math.max(0, n + (next ? 1 : -1)));
    setPending(true);
    try {
      const { likeCount } = await api.like(postId, next);
      setCount(likeCount);
      rememberLike(postId, next);
    } catch {
      setLiked(!next);
      setCount((n) => Math.max(0, n + (next ? -1 : 1)));
    } finally {
      setPending(false);
    }
  };

  return (
    <button
      onClick={toggle}
      // Disabled (not silently ignoring clicks) while the request is in flight
      disabled={pending}
      aria-pressed={liked}
      aria-label={liked ? "Unlike" : "Like"}
      className={`-my-1 flex items-center gap-1.5 rounded-full px-1 py-1 whitespace-nowrap transition-colors ${liked ? "text-rose-500" : "hover:text-rose-500"}`}
    >
      <Icon name={liked ? "heartFilled" : "heart"} size={17} className={`transition-transform ${liked ? "scale-110" : ""}`} />
      {count > 0 ? count : "Like"}
    </button>
  );
}
