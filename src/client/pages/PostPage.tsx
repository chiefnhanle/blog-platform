import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import type { Comment, PostDetail } from "../../shared/types";
import { api } from "../api";
import { CommentList } from "../components/CommentList";
import { CommentForm } from "../components/Comments";
import { PostCard } from "../components/PostCard";
import { PageHeader, Spinner } from "../components/ui";
import { useProfile } from "../profile";

// Desktop: each column scrolls by itself. The post hides its bar; the comments show a thin one.
const column = "lg:overflow-y-auto lg:overscroll-contain";
const noBar = "lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden";

export function PostPage() {
  const { id } = useParams<{ id: string }>();
  const { profile } = useProfile();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<PostDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const list = useRef<HTMLDivElement>(null);
  const justAdded = useRef(false);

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

  // New comments go at the end: scroll the list down so you can see yours
  useEffect(() => {
    if (!justAdded.current || !list.current) return;
    justAdded.current = false;
    list.current.scrollTop = list.current.scrollHeight;
  }, [detail]);

  const added = (c: Comment) => {
    justAdded.current = !c.parentId; // replies show up where you are
    setDetail((d) => d && { ...d, comments: [...d.comments, c], post: { ...d.post, commentCount: d.post.commentCount + 1 } });
  };

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate("/echoof"));

  return (
    <>
      <PageHeader title="Post" back={back} />
      {error ? (
        <p className="p-10 text-center text-muted">{error}</p>
      ) : !detail || !profile ? (
        <Spinner />
      ) : (
        // Phones: post, then comments, then the comment box; the page scrolls as usual.
        // Desktop: the page is locked to the window height (Layout); the post (left) and
        // the comments (right) each scroll inside their own column, and the
        // comment box stays pinned to the bottom of the right column. The explicit
        // row stops the grid from growing to fit every comment.
        <div className="lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_420px] lg:grid-rows-[minmax(0,1fr)] lg:gap-10">
          <div className={`${column} ${noBar} min-w-0 lg:h-full lg:[&>article]:border-b-0 lg:[&>article]:pt-0`}>
            <PostCard
              post={detail.post}
              profile={profile}
              detail
              onDeleted={() => navigate("/echoof")}
              onEdited={(post) => setDetail((d) => d && { ...d, post })}
            />
          </div>
          <aside aria-label="Comments" className="lg:flex lg:h-full lg:min-h-0 lg:flex-col lg:border-l lg:border-line lg:pl-6">
            <div
              ref={list}
              // Focusable so the keyboard can scroll it
              tabIndex={detail.comments.length > 0 ? 0 : undefined}
              role="group"
              aria-label="Comment list"
              className={`${column} rounded-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-muted lg:min-h-0 lg:flex-1 lg:pr-2 lg:[scrollbar-width:thin] lg:[&>article:first-child]:pt-0`}
            >
              {detail.comments.length === 0 ? (
                <p className="py-6 text-center text-muted lg:flex lg:h-full lg:items-center lg:justify-center lg:py-0">No comments</p>
              ) : (
                <CommentList postId={detail.post.id} comments={detail.comments} profile={profile} onChange={load} onAdded={added} />
              )}
            </div>
            <div className="shrink-0 lg:pt-3 lg:[&>form]:mt-0">
              <CommentForm postId={detail.post.id} profile={profile} onAdded={added} />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
