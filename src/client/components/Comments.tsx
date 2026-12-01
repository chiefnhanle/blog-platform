import { useState } from "react";
import { LIMITS, type Comment, type Profile } from "../../shared/types";
import { api } from "../api";
import { useTurnstile } from "../turnstile";
import { AvatarPicker, CommentInput, CommentText, loadLook, saveLook, StylePicker } from "./CommentLook";
import { Avatar, Button, Icon, fullDate, timeAgo } from "./ui";

export function CommentForm({ postId, profile, onAdded }: { postId: string; profile: Profile; onAdded: (c: Comment) => void }) {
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
    const token = await turnstile.getToken();
    if (!token) {
      setBusy(false);
      return setError("Couldn't confirm you're human. If a checkbox appeared above, tick it and try again.");
    }
    try {
      const comment = await api.comment(postId, {
        name: name.trim() || undefined,
        body,
        avatar: look.avatar ?? undefined,
        style: look.style,
        turnstileToken: token,
      });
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
          onChange={(avatar) => {
            setError(null);
            setLook((l) => ({ ...l, avatar }));
          }}
          onError={setError}
        />
        <div className="min-w-0 flex-1 space-y-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={LIMITS.commentName}
            placeholder="Name (optional, leave empty to stay anonymous)"
            className="w-full bg-transparent text-base outline-none placeholder:text-muted sm:text-[15px]"
          />
          <CommentInput value={body} style={look.style} onChange={setBody} />
          {styling && <StylePicker style={look.style} onChange={(style) => setLook((l) => ({ ...l, style }))} />}
          <div ref={turnstile.ref} />
          {(turnstile.failure ?? error) && <p className="text-[14px] text-red-500">{turnstile.failure ?? error}</p>}
          <div className="flex items-center gap-3">
            <Button variant="ghost" type="button" aria-expanded={styling} onClick={() => setStyling(!styling)} className="-ml-2 px-2 hover:bg-bg">
              Style
            </Button>
            <span className="ml-auto text-[13px] text-muted">{body.length > LIMITS.commentBody - 100 && LIMITS.commentBody - body.length}</span>
            <Button type="submit" disabled={busy || !body.trim()}>
              {busy ? "Sending…" : "Reply"}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}

export function CommentItem({ comment, profile, onChange }: { comment: Comment; profile: Profile; onChange: () => void }) {
  const name = comment.authorName || "Anonymous";
  const toggle = async () => {
    await api.setCommentHidden(comment.id, !comment.hidden);
    onChange();
  };
  const remove = async () => {
    if (!confirm("Delete this comment permanently?")) return;
    await api.deleteComment(comment.id);
    onChange();
  };

  return (
    <article className={`flex gap-3 border-b border-line py-4 ${comment.hidden ? "opacity-50" : ""}`}>
      <Avatar src={comment.avatarUrl} name={name} size={36} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2 text-[15px]">
          <span className={`min-w-0 truncate font-semibold ${comment.authorName ? "" : "text-muted"}`}>{name}</span>
          <span className="shrink-0 text-muted" title={fullDate(comment.createdAt)}>
            {timeAgo(comment.createdAt)}
          </span>
          {comment.hidden && <span className="text-[13px] text-muted">(hidden)</span>}
          {profile.isAdmin && (
            <span className="-my-1 -mr-2 ml-auto flex shrink-0">
              <button onClick={toggle} className="rounded-full p-2 text-muted hover:bg-card" title={comment.hidden ? "Show" : "Hide"}>
                <Icon name={comment.hidden ? "eye" : "eyeOff"} size={16} />
              </button>
              <button onClick={remove} className="rounded-full p-2 text-muted hover:bg-red-500/10 hover:text-red-500" title="Delete">
                <Icon name="trash" size={16} />
              </button>
            </span>
          )}
        </div>
        <CommentText text={comment.body} style={comment.style} />
      </div>
    </article>
  );
}
