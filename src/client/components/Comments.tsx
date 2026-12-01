import { useState } from "react";
import { LIMITS, OWNER_NAME, type Comment, type Profile } from "../../shared/types";
import { api, hasLikedComment, isOwnComment, rememberComment, rememberCommentLike } from "../api";
import { useTurnstile } from "../turnstile";
import { AvatarPicker, CommentInput, CommentText, loadLook, saveLook, StylePicker } from "./CommentLook";
import { LikeButton } from "./LikeButton";
import { Avatar, Button, Icon, fullDate, timeAgo, timeAgoInWords } from "./ui";

export const commenterName = (c: Comment) => c.authorName || "Anonymous";

/** Leaves a comment, or with `replyTo` answers one. The owner comments as OWNER_NAME, with no bot check. */
export function CommentForm({
  postId,
  profile,
  replyTo,
  onAdded,
  onCancel,
}: {
  postId: string;
  profile: Profile;
  replyTo?: Comment;
  onAdded: (c: Comment) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(() => localStorage.getItem("comment-name") ?? "");
  const [body, setBody] = useState("");
  const [look, setLook] = useState(loadLook);
  const [styling, setStyling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turnstile = useTurnstile(profile.turnstileSiteKey);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const token = profile.isAdmin ? undefined : await turnstile.getToken();
    if (token === null) {
      setBusy(false);
      return setError("Couldn't confirm you're human. If a checkbox appeared above, tick it and try again.");
    }
    try {
      const comment = await api.comment(postId, {
        name: name.trim() || undefined,
        body,
        avatar: look.avatar ?? undefined,
        style: look.style,
        replyTo: replyTo?.id,
        turnstileToken: token,
      });
      rememberComment(comment.id);
      saveLook(look);
      try {
        localStorage.setItem("comment-name", name.trim());
      } catch {}
      setBody("");
      onAdded(comment);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      turnstile.reset();
    }
  };

  return (
    <form onSubmit={submit} className="mt-2 rounded-xl border border-line bg-card p-4">
      <div className="flex gap-3">
        <AvatarPicker
          src={look.avatar}
          name={name}
          logo={profile.isAdmin}
          onChange={(avatar) => {
            setError(null);
            setLook((l) => ({ ...l, avatar }));
          }}
          onError={setError}
        />
        <div className="min-w-0 flex-1 space-y-2">
          {profile.isAdmin ? (
            <p className="font-semibold">{OWNER_NAME}</p>
          ) : (
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={LIMITS.commentName}
              placeholder="Name (optional, leave empty to stay anonymous)"
              className="w-full bg-transparent text-base outline-none placeholder:text-muted sm:text-[15px]"
            />
          )}
          <CommentInput
            value={body}
            style={look.style}
            onChange={setBody}
            label={replyTo && `Reply to ${commenterName(replyTo)}`}
          />
          {styling && <StylePicker style={look.style} onChange={(style) => setLook((l) => ({ ...l, style }))} />}
          {!profile.isAdmin && <div ref={turnstile.ref} />}
          {(turnstile.failure ?? error) && <p className="text-[14px] text-red-500">{turnstile.failure ?? error}</p>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button type="button" aria-expanded={styling} onClick={() => setStyling(!styling)} className={styling ? "chrome-button-in" : ""}>
              Style
            </Button>
            <span className="ml-auto text-[13px] text-muted">{body.length > LIMITS.commentBody - 100 && LIMITS.commentBody - body.length}</span>
            {onCancel && (
              <Button type="button" disabled={busy} onClick={onCancel}>
                Cancel
              </Button>
            )}
            <Button type="submit" disabled={busy || !body.trim()}>
              {busy ? "Sending…" : replyTo ? "Reply" : "Comment"}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}

export function CommentItem({
  comment,
  answeredName,
  profile,
  onChange,
  replying,
  onReply,
}: {
  comment: Comment;
  /** Whose reply this answers, if it answers one */
  answeredName?: string;
  profile: Profile;
  onChange: () => void;
  /** Whether a reply to it is being written */
  replying: boolean;
  onReply: () => void;
}) {
  const name = commenterName(comment);
  const [editing, setEditing] = useState(false);
  const canEdit = isOwnComment(comment.id) && !comment.hidden && !editing;
  const toggle = async () => {
    await api.setCommentHidden(comment.id, !comment.hidden);
    onChange();
  };
  const remove = async () => {
    if (!confirm(`Delete this comment${comment.parentId ? "" : " and any replies"} permanently?`)) return;
    await api.deleteComment(comment.id);
    onChange();
  };

  return (
    <article className={`flex gap-3 border-b border-line py-4 ${comment.hidden ? "opacity-50" : ""}`}>
      <Avatar src={comment.avatarUrl} name={name} logo={comment.byOwner} size={36} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2 text-[15px]">
          <span className={`min-w-0 truncate font-semibold ${comment.authorName ? "" : "text-muted"}`}>{name}</span>
          {comment.byOwner && <span className="shrink-0 rounded-full border border-line px-1.5 text-[11px] font-semibold">Owner</span>}
          {answeredName && <span className="min-w-0 truncate text-muted">to {answeredName}</span>}
          <span className="shrink-0 text-muted" title={fullDate(comment.createdAt)}>
            {timeAgo(comment.createdAt)}
          </span>
          {comment.hidden && <span className="text-[13px] text-muted">(hidden)</span>}
          {(canEdit || profile.isAdmin) && (
            <span className="-my-1 ml-auto flex shrink-0 gap-1.5">
              {canEdit && (
                <button onClick={() => setEditing(true)} className="chrome-button p-1.5" aria-label="Edit comment" title="Edit">
                  <Icon name="edit" size={16} />
                </button>
              )}
              {profile.isAdmin && (
                <>
                  <button onClick={toggle} className="chrome-button p-1.5" title={comment.hidden ? "Show" : "Hide"}>
                    <Icon name={comment.hidden ? "eye" : "eyeOff"} size={16} />
                  </button>
                  <button onClick={remove} className="chrome-button p-1.5" title="Delete">
                    <Icon name="trash" size={16} />
                  </button>
                </>
              )}
            </span>
          )}
        </div>
        {editing ? (
          <CommentEditor
            comment={comment}
            onSaved={() => {
              setEditing(false);
              onChange();
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <CommentText text={comment.body} style={comment.style} />
        )}
        {comment.editedAt && (
          <p className="mt-1 text-[12px] text-muted" title={fullDate(comment.editedAt)}>
            edited {timeAgoInWords(comment.editedAt)}
          </p>
        )}
        {!comment.hidden && (
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-muted">
            <LikeButton
              initiallyLiked={profile.isAdmin ? comment.likedByOwner : hasLikedComment(comment.id)}
              initialCount={comment.likeCount}
              like={async (liked) => {
                const { likeCount } = await api.likeComment(comment.id, liked);
                if (profile.isAdmin) onChange(); // shows or takes away "Liked by EoL"
                else rememberCommentLike(comment.id, liked);
                return likeCount;
              }}
              what="comment"
              iconSize={15}
            />
            <button onClick={onReply} aria-label={`Reply to ${name}`} aria-expanded={replying} className={`-my-1 cursor-pointer py-1 hover:text-fg ${replying ? "font-semibold text-fg" : ""}`}>
              Reply
            </button>
            {comment.likedByOwner && <span>Liked by {OWNER_NAME}</span>}
          </div>
        )}
      </div>
    </article>
  );
}

/** Edits a comment's text in place, in its own style. */
function CommentEditor({ comment, onSaved, onCancel }: { comment: Comment; onSaved: () => void; onCancel: () => void }) {
  const [body, setBody] = useState(comment.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (body.trim() === comment.body) return onCancel(); // nothing changed, so not "edited"
    setBusy(true);
    setError(null);
    try {
      await api.editComment(comment.id, body);
      onSaved();
    } catch (err) {
      setError((err as Error).message); // the edit stays in the box
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="mt-1 space-y-2">
      <CommentInput value={body} style={comment.style} onChange={setBody} label="Edit your comment" />
      {error && (
        <p role="alert" className="text-[14px] text-red-500">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || !body.trim()} className="py-1">
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button type="button" disabled={busy} onClick={onCancel} className="py-1">
          Cancel
        </Button>
      </div>
    </form>
  );
}
