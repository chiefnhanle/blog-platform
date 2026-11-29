import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import type { PostDetail } from "../../shared/types";
import { api } from "../api";
import { CommentForm, CommentItem } from "../components/Comments";
import { PostCard } from "../components/PostCard";
import { PageHeader, Spinner } from "../components/ui";
import { useProfile } from "../profile";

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

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate("/"));

  return (
    <>
      <PageHeader title="Post" back={back} />
      {error ? (
        <p className="p-10 text-center text-muted">{error}</p>
      ) : !detail || !profile ? (
        <Spinner />
      ) : (
        <>
          <PostCard post={detail.post} profile={profile} detail onDeleted={() => navigate("/")} />
          <CommentForm
            postId={detail.post.id}
            profile={profile}
            onAdded={(c) => setDetail((d) => d && { ...d, comments: [...d.comments, c], post: { ...d.post, commentCount: d.post.commentCount + 1 } })}
          />
          {detail.comments.map((c) => (
            <CommentItem key={c.id} comment={c} profile={profile} onChange={load} />
          ))}
        </>
      )}
    </>
  );
}
