import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import type { Comment, PostDetail } from "../../shared/types";
import { api } from "../api";
import { CommentList } from "../components/CommentList";
import { CommentForm } from "../components/Comments";
import { COMMENTS_ON } from "../features";
import { PostCard } from "../components/PostCard";
import { PageHeader, Spinner } from "../components/ui";
import { useProfile } from "../profile";
import { PAGE_TITLES, postTitle } from "../../shared/site";
import { usePageTitle } from "../title";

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

  // New comments go at the end of the list, just above the comment box they came from
  const added = (c: Comment) => {
    setDetail((d) => d && { ...d, comments: [...d.comments, c], post: { ...d.post, commentCount: d.post.commentCount + 1 } });
  };

  usePageTitle(error ? PAGE_TITLES.notFound : detail ? postTitle(detail.post) : null);

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate("/echoof"));

  return (
    <>
      <PageHeader title="Post" back={back} />
      {error ? (
        <p className="p-10 text-center text-muted">{error}</p>
      ) : !detail || !profile ? (
        <Spinner />
      ) : (
        // The post, then its comments underneath, then the comment box (while COMMENTS_ON). The page scrolls as usual.
        <div>
          <PostCard
            post={detail.post}
            profile={profile}
            detail
            onDeleted={() => navigate("/echoof")}
            onEdited={(post) => setDetail((d) => d && { ...d, post })}
          />
          {COMMENTS_ON && (
            <section aria-label="Comments">
              <div role="group" aria-label="Comment list">
                {detail.comments.length === 0 ? (
                  <p className="py-6 text-center text-muted">No comments</p>
                ) : (
                  <CommentList postId={detail.post.id} comments={detail.comments} profile={profile} onChange={load} onAdded={added} />
                )}
              </div>
              <CommentForm postId={detail.post.id} profile={profile} onAdded={added} />
            </section>
          )}
        </div>
      )}
    </>
  );
}
