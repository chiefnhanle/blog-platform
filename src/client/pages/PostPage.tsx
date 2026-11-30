import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import type { PostDetail } from "../../shared/types";
import { api } from "../api";
import { CommentForm, CommentItem } from "../components/Comments";
import { PostCard } from "../components/PostCard";
import { PageHeader, Spinner } from "../components/ui";
import { useProfile } from "../profile";

// Each column still scrolls (long captions, many comments), just without a visible bar
const column = "lg:h-full lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden";

export function PostPage() {
  const { id } = useParams<{ id: string }>();
  const { profile } = useProfile();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<PostDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setDetail(await api.post(id!));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Desktop only (see styles.css): no page scroll, the two columns scroll instead
  useEffect(() => {
    document.documentElement.classList.add("lock-scroll");
    return () => document.documentElement.classList.remove("lock-scroll");
  }, []);

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate("/gallery"));

  return (
    <>
      <PageHeader title="Post" back={back} />
      {error ? (
        <p className="p-10 text-center text-muted">{error}</p>
      ) : !detail || !profile ? (
        <Spinner />
      ) : (
        // Phones: post, then comments, then the comment box; the page scrolls as usual.
        // Desktop: the page is locked to the window height; the post (left) and
        // the comments (right) each scroll inside their own column, and the
        // comment box stays pinned to the bottom of the right column.
        <div className="lg:grid lg:h-[calc(100dvh-7.5rem)] lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-10">
          <div className={`${column} min-w-0 lg:[&>article]:border-b-0 lg:[&>article]:pt-0`}>
            <PostCard post={detail.post} profile={profile} detail onDeleted={() => navigate("/gallery")} />
            {profile.isAdmin && <div className="hidden h-16 lg:block" />}
          </div>
          <aside aria-label="Comments" className="lg:flex lg:h-full lg:flex-col lg:border-l lg:border-line lg:pl-6">
            <div className={`${column} lg:min-h-0 lg:flex-1 lg:[&>article:first-child]:pt-0`}>
              {detail.comments.length === 0 ? (
                <p className="py-6 text-center text-muted lg:flex lg:h-full lg:items-center lg:justify-center lg:py-0">No comments</p>
              ) : (
                detail.comments.map((c) => <CommentItem key={c.id} comment={c} profile={profile} onChange={load} />)
              )}
            </div>
            <div className="shrink-0 lg:pt-3 lg:[&>form]:mt-0">
              <CommentForm
                postId={detail.post.id}
                profile={profile}
                onAdded={(c) => setDetail((d) => d && { ...d, comments: [...d.comments, c], post: { ...d.post, commentCount: d.post.commentCount + 1 } })}
              />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
