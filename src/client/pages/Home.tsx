import { useCallback, useEffect, useState } from "react";
import type { Post } from "../../shared/types";
import { api } from "../api";
import { Composer } from "../components/Composer";
import { PostCard } from "../components/PostCard";
import { Avatar, Spinner } from "../components/ui";
import { useProfile } from "../profile";

export function Home() {
  const { profile, refresh } = useProfile();
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async () => {
    const page = await api.posts();
    setPosts(page.posts);
    setCursor(page.nextCursor);
  }, []);

  useEffect(() => {
    load().catch(console.error);
  }, [load]);

  const more = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    const page = await api.posts(cursor);
    setPosts((p) => [...(p ?? []), ...page.posts]);
    setCursor(page.nextCursor);
    setLoadingMore(false);
  };

  if (!profile) return <Spinner />;

  return (
    <>
      {/* Profile card */}
      <section className="overflow-hidden rounded-xl border border-line bg-card">
        <div className="aspect-[5/2] bg-gradient-to-br sm:aspect-[3/1] from-slate-800 to-slate-600">
          {profile.headerUrl && <img src={profile.headerUrl} alt="" className="h-full w-full object-cover" />}
        </div>
        <div className="px-5 pb-5 sm:px-8 sm:pb-6">
          <div className="-mt-12 mb-4 w-fit rounded-full border-4 border-card sm:-mt-16">
            <div className="h-20 w-20 overflow-hidden rounded-full sm:h-28 sm:w-28">
              {profile.avatarUrl ? (
                <img src={profile.avatarUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <Avatar src={null} name={profile.displayName} size={112} />
              )}
            </div>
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

      {profile.isAdmin && (
        <div className="mt-6">
          <Composer
            profile={profile}
            onPosted={(post) => {
              setPosts((p) => [post, ...(p ?? [])]);
              refresh();
            }}
          />
        </div>
      )}

      <div className="mt-4">
        {posts === null ? (
          <Spinner />
        ) : posts.length === 0 ? (
          <p className="p-10 text-center text-muted">{profile.isAdmin ? "Your first photo goes here." : "Nothing here yet."}</p>
        ) : (
          posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              profile={profile}
              onDeleted={() => {
                setPosts((p) => p?.filter((x) => x.id !== post.id) ?? null);
                refresh();
              }}
            />
          ))
        )}
      </div>
      {cursor && (
        <button onClick={more} disabled={loadingMore} className="mt-4 w-full rounded-xl border border-line p-3 text-link hover:bg-card">
          {loadingMore ? "Loading…" : "Older posts"}
        </button>
      )}
    </>
  );
}
