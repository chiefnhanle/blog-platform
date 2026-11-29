import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { Post, Profile, TimelineMonth } from "../../shared/types";
import { api } from "../api";
import { PostCard } from "../components/PostCard";
import { Icon, Spinner, type IconName } from "../components/ui";
import { useProfile } from "../profile";

type View = "feed" | "gallery";

export function Home() {
  const { profile, refresh } = useProfile();
  const [params, setParams] = useSearchParams();
  const view: View = params.get("view") === "gallery" ? "gallery" : "feed";
  const feed = usePostPages();
  const { prepend } = feed;
  const tabsAnchor = useRef<HTMLDivElement>(null);

  // Posts made from the "+" sheet in the top bar
  useEffect(() => {
    const onCreated = (e: Event) => prepend((e as CustomEvent<Post>).detail);
    window.addEventListener("post-created", onCreated);
    return () => window.removeEventListener("post-created", onCreated);
  }, [prepend]);

  if (!profile) return <Spinner />;

  return (
    <div className="relative">
      <Timeline
        onJump={async (month) => {
          await feed.jumpTo(month ? startOfNextMonth(month) : null);
          // Scroll to just above the tabs (a sticky element can't be scrolled to itself)
          const top = (tabsAnchor.current?.getBoundingClientRect().top ?? 0) + window.scrollY;
          window.scrollTo({ top, behavior: "smooth" });
          requestAnimationFrame(() => window.dispatchEvent(new Event("scroll"))); // refresh the highlight
        }}
        refreshKey={profile.postCount}
      />
      <ProfileCard profile={profile} />

      {/* Feed / Gallery switcher, Instagram-style */}
      <div ref={tabsAnchor} className="mt-6" />
      <div className="sticky top-0 z-10 grid grid-cols-2 border-b border-line bg-bg/90 backdrop-blur">
        <ViewTab icon="feed" label="Feed" active={view === "feed"} onClick={() => setParams({}, { replace: true })} />
        <ViewTab icon="grid" label="Gallery" active={view === "gallery"} onClick={() => setParams({ view: "gallery" }, { replace: true })} />
      </div>

      {feed.posts === null ? (
        <Spinner />
      ) : feed.posts.length === 0 ? (
        <p className="p-10 text-center text-muted">{profile.isAdmin ? "Your first photo goes here." : "Nothing here yet."}</p>
      ) : view === "feed" ? (
        feed.posts.map((post) => (
          <div key={post.id} data-created={post.createdAt}>
            <PostCard
              post={post}
              profile={profile}
              onDeleted={() => {
                feed.remove(post.id);
                refresh();
              }}
            />
          </div>
        ))
      ) : (
        <Gallery posts={feed.posts} />
      )}

      {feed.hasMore && <LoadMore onVisible={feed.loadMore} />}
    </div>
  );
}

// ---------------------------------------------------------------- data

/** All loaded posts plus a cursor; loadMore fetches the next page. */
function usePostPages() {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const loading = useRef(false);

  useEffect(() => {
    api
      .posts()
      .then((page) => {
        setPosts(page.posts);
        setCursor(page.nextCursor);
      })
      .catch(console.error);
  }, []);

  /** Restart the list at posts older than `before` (null = newest). Used by the timeline. */
  const jumpTo = useCallback(async (before: string | null) => {
    loading.current = true;
    try {
      const page = await api.posts(before ?? undefined);
      setPosts(page.posts);
      setCursor(page.nextCursor);
    } finally {
      loading.current = false;
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!cursor || loading.current) return;
    loading.current = true;
    try {
      const page = await api.posts(cursor);
      setPosts((p) => [...(p ?? []), ...page.posts]);
      setCursor(page.nextCursor);
    } finally {
      loading.current = false;
    }
  }, [cursor]);

  return {
    posts,
    hasMore: cursor !== null,
    loadMore,
    jumpTo,
    prepend: useCallback((post: Post) => setPosts((p) => (p && !p.some((x) => x.id === post.id) ? [post, ...p] : p)), []),
    remove: (id: string) => setPosts((p) => p?.filter((x) => x.id !== id) ?? null),
  };
}

/** Calls onVisible whenever it scrolls near the viewport: the endless scroll trigger. */
function LoadMore({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && onVisible(), { rootMargin: "800px" });
    io.observe(el);
    return () => io.disconnect();
  }, [onVisible]);
  return (
    <div ref={ref}>
      <Spinner />
    </div>
  );
}

// ---------------------------------------------------------------- pieces

function ViewTab({ icon, label, active, onClick }: { icon: IconName; label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      title={label}
      className={`-mb-px flex items-center justify-center gap-2 border-b-2 py-3 text-sm font-semibold transition-colors ${
        active ? "border-fg text-fg" : "border-transparent text-muted hover:text-fg"
      }`}
    >
      <Icon name={icon} size={18} />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

function Gallery({ posts }: { posts: Post[] }) {
  const withPhotos = posts.filter((p) => p.media.length > 0);
  if (withPhotos.length === 0) return <p className="p-10 text-center text-muted">No photos yet.</p>;
  return (
    <div className="mt-0.5 grid grid-cols-3 gap-0.5 sm:gap-1">
      {withPhotos.map((post) => {
        const cover = post.media[0];
        return (
          <Link key={post.id} to={`/posts/${post.id}`} data-created={post.createdAt} className="group relative aspect-square overflow-hidden bg-card">
            <img src={cover.url} alt={cover.alt ?? ""} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
            {post.media.length > 1 && (
              <Icon name="multiple" size={18} className="absolute top-2 right-2 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" />
            )}
            {/* Hover overlay with counts (desktop) */}
            <div className="absolute inset-0 hidden items-center justify-center gap-5 bg-black/40 font-semibold text-white group-hover:flex">
              <span className="flex items-center gap-1.5">
                <Icon name="heartFilled" size={18} /> {post.likeCount}
              </span>
              <span className="flex items-center gap-1.5">
                <Icon name="comment" size={18} /> {post.commentCount}
              </span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function ProfileCard({ profile }: { profile: Profile }) {
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-card">
      <div className="aspect-[5/2] bg-gradient-to-br from-slate-800 to-slate-600 sm:aspect-[3/1]">
        {profile.headerUrl && <img src={profile.headerUrl} alt="" className="h-full w-full object-cover" />}
      </div>
      <div className="px-5 pb-5 sm:px-8 sm:pb-6">
        <div className="mb-4 flex items-start justify-between">
          <div className="-mt-12 w-fit rounded-full border-4 border-card sm:-mt-16">
            <div className="h-20 w-20 overflow-hidden rounded-full sm:h-28 sm:w-28">
              {profile.avatarUrl ? (
                <img src={profile.avatarUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-line text-4xl font-semibold text-muted sm:text-5xl">
                  {profile.displayName.trim().charAt(0).toUpperCase() || "?"}
                </div>
              )}
            </div>
          </div>
          {profile.isAdmin && (
            <Link
              to="/settings"
              aria-label="Settings"
              title="Edit profile & settings"
              className="-mr-2 mt-3 rounded-full p-2.5 text-muted transition-colors hover:bg-bg hover:text-fg"
            >
              <Icon name="settings" size={20} />
            </Link>
          )}
        </div>
        <h1 className="text-2xl font-bold">{profile.displayName}</h1>
        <p className="text-muted">@{profile.handle}</p>
        <p className="mt-3 text-muted">
          <b className="font-semibold text-link">{profile.postCount}</b> posts
          {profile.joinedAt && (
            <> · since {new Date(profile.joinedAt).toLocaleDateString(undefined, { month: "long", year: "numeric" })}</>
          )}
        </p>
        {profile.bio && <p className="mt-4 whitespace-pre-wrap">{profile.bio}</p>}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- timeline

function startOfNextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString(); // Date.UTC months are 0-based, so m = next month
}

/** Month of the first post visible below the sticky tabs. */
function useVisibleMonth(): string | null {
  const [month, setMonth] = useState<string | null>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const items = document.querySelectorAll<HTMLElement>("[data-created]");
      for (const el of items) {
        if (el.getBoundingClientRect().bottom > 120) {
          setMonth(el.dataset.created!.slice(0, 7));
          return;
        }
      }
    };
    const onScroll = () => (frame ||= requestAnimationFrame(update));
    window.addEventListener("scroll", onScroll, { passive: true });
    update();
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);
  return month;
}

/** Desktop-only month scrubber to the right of the feed, for moving through posts chronologically. */
function Timeline({ onJump, refreshKey }: { onJump: (month: string | null) => void; refreshKey: number }) {
  const [months, setMonths] = useState<TimelineMonth[]>([]);
  const visible = useVisibleMonth();

  useEffect(() => {
    api.timeline().then(setMonths).catch(console.error);
  }, [refreshKey]);

  if (months.length === 0) return null;

  const byYear = new Map<string, TimelineMonth[]>();
  for (const m of months) {
    const year = m.month.slice(0, 4);
    byYear.set(year, [...(byYear.get(year) ?? []), m]);
  }

  return (
    <aside aria-label="Timeline" className="absolute top-0 left-full ml-10 hidden h-full w-36 xl:block">
      <nav className="sticky top-10 max-h-[calc(100vh-5rem)] overflow-y-auto border-l border-line pl-4 text-sm">
        <button onClick={() => onJump(null)} className="mb-3 block font-semibold text-muted hover:text-fg">
          Latest
        </button>
        {[...byYear].map(([year, list]) => (
          <div key={year} className="mb-3">
            <div className="mb-1 font-semibold">{year}</div>
            <ul>
              {list.map((m) => {
                const active = m.month === visible;
                return (
                  <li key={m.month}>
                    <button
                      onClick={() => onJump(m.month)}
                      aria-current={active ? "true" : undefined}
                      className={`relative flex w-full items-center justify-between py-0.5 text-left transition-colors ${
                        active ? "font-semibold text-fg" : "text-muted hover:text-fg"
                      }`}
                    >
                      {active && <span className="absolute top-1/2 -left-[17px] h-4 w-0.5 -translate-y-1/2 bg-fg" />}
                      <span>{new Date(`${m.month}-15T00:00:00Z`).toLocaleDateString(undefined, { month: "long", timeZone: "UTC" })}</span>
                      <span className="text-xs text-muted tabular-nums">{m.count}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
