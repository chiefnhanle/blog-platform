import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { Post, Profile } from "../../shared/types";
import { api } from "../api";
import { PostCard } from "../components/PostCard";
import { Avatar, Icon, Spinner, type IconName } from "../components/ui";
import { useProfile } from "../profile";

type View = "feed" | "gallery";

export function Home() {
  const { profile, refresh } = useProfile();
  const [params, setParams] = useSearchParams();
  const view: View = params.get("view") === "gallery" ? "gallery" : "feed";
  const feed = usePostPages();
  const { prepend } = feed;

  // Posts made from the "+" sheet in the top bar
  useEffect(() => {
    const onCreated = (e: Event) => prepend((e as CustomEvent<Post>).detail);
    window.addEventListener("post-created", onCreated);
    return () => window.removeEventListener("post-created", onCreated);
  }, [prepend]);

  if (!profile) return <Spinner />;

  return (
    <>
      <ProfileCard profile={profile} />

      {/* Feed / Gallery switcher, Instagram-style */}
      <div className="sticky top-0 z-10 mt-6 grid grid-cols-2 border-b border-line bg-bg/90 backdrop-blur">
        <ViewTab icon="feed" label="Feed" active={view === "feed"} onClick={() => setParams({}, { replace: true })} />
        <ViewTab icon="grid" label="Gallery" active={view === "gallery"} onClick={() => setParams({ view: "gallery" }, { replace: true })} />
      </div>

      {feed.posts === null ? (
        <Spinner />
      ) : feed.posts.length === 0 ? (
        <p className="p-10 text-center text-muted">{profile.isAdmin ? "Your first photo goes here." : "Nothing here yet."}</p>
      ) : view === "feed" ? (
        feed.posts.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            profile={profile}
            onDeleted={() => {
              feed.remove(post.id);
              refresh();
            }}
          />
        ))
      ) : (
        <Gallery posts={feed.posts} />
      )}

      {feed.hasMore && <LoadMore onVisible={feed.loadMore} />}
    </>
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
          <Link key={post.id} to={`/posts/${post.id}`} className="group relative aspect-square overflow-hidden bg-card">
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
                <Avatar src={null} name={profile.displayName} size={112} />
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
