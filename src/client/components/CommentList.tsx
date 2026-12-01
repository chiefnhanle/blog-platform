import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Comment, Profile } from "../../shared/types";
import { CommentForm, CommentItem, commenterName } from "./Comments";

/** A post's comments, each with its replies under it. */
export function CommentList({
  postId,
  comments,
  profile,
  onChange,
  onAdded,
}: {
  postId: string;
  comments: Comment[];
  profile: Profile;
  onChange: () => void;
  onAdded: (c: Comment) => void;
}) {
  const [replyingTo, setReplyingTo] = useState<string | null>(null); // one reply box at a time
  const byId = new Map(comments.map((c) => [c.id, c]));
  const answering = replyingTo ? byId.get(replyingTo) : undefined;

  const item = (c: Comment) => {
    const answered = c.replyTo ? byId.get(c.replyTo) : undefined;
    return (
      <CommentItem
        key={c.id}
        comment={c}
        answeredName={answered && commenterName(answered)}
        profile={profile}
        onChange={onChange}
        replying={replyingTo === c.id}
        onReply={() => setReplyingTo(replyingTo === c.id ? null : c.id)}
      />
    );
  };

  return comments
    .filter((c) => !c.parentId)
    .map((c) => {
      const replies = comments.filter((r) => r.parentId === c.id);
      return [
        item(c),
        replies.length > 0 && (
          <div key={`${c.id}-replies`} role="group" aria-label={`Replies to ${commenterName(c)}`} className="ml-6 border-l border-line pl-4 sm:ml-12">
            {replies.map(item)}
          </div>
        ),
        // At the end of the thread, where there's room for it
        answering && (answering.parentId ?? answering.id) === c.id && (
          <ReplyBox key={`${answering.id}-reply`}>
            <CommentForm
              postId={postId}
              profile={profile}
              replyTo={answering}
              onAdded={(added) => {
                setReplyingTo(null);
                onAdded(added);
              }}
              onCancel={() => setReplyingTo(null)}
            />
          </ReplyBox>
        ),
      ];
    });
}

/** Comes into view, ready to type in. */
function ReplyBox({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector("textarea")?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <div ref={box} className="py-3">
      {children}
    </div>
  );
}
