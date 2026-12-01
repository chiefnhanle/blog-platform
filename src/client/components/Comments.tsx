import { useEffect, useRef, useState } from "react";
import { isPlain } from "../../shared/commentStyle";
import { LIMITS, type Comment, type Profile } from "../../shared/types";
import { api } from "../api";
import { AvatarPicker, CommentText, loadLook, saveLook, StylePicker } from "./CommentLook";
import { Avatar, Button, Icon, fullDate, timeAgo } from "./ui";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id: string) => void;
      remove: (id: string) => void;
    };
  }
}

/** The invisible bot check; put `ref` on an empty div in the form. */
export function useTurnstile(siteKey: string) {
  const ref = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [token, setTokenState] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const setToken = (t: string | null) => {
    tokenRef.current = t;
    setTokenState(t);
  };
  const [failure, setFailure] = useState<string | null>(null);
  const failureRef = useRef<string | null>(null);
  failureRef.current = failure;

  useEffect(() => {
    let cancelled = false;
    let tries = 0;
    const mount = () => {
      if (cancelled || !ref.current) return;
      if (!window.turnstile) {
        // Script still loading, or blocked (ad blockers sometimes block challenges.cloudflare.com).
        if (++tries > 50) return setFailure("The bot check couldn't load. Disable content blockers for this site and reload.");
        return void setTimeout(mount, 200);
      }
      widget.current = window.turnstile.render(ref.current, {
        sitekey: siteKey,
        // Invisible unless Cloudflare needs the visitor to click something.
        // Cloudflare's test keys (1x…/2x…/3x…, used on localhost) stay visible for debugging.
        appearance: /^[123]x/.test(siteKey) ? "always" : "interaction-only",
        theme: "light", // post pages are silver in dark mode too
        size: "flexible",
        callback: (t: string) => {
          setToken(t);
          setFailure(null);
        },
        "expired-callback": () => setToken(null),
        "timeout-callback": () => setToken(null),
        "unsupported-callback": () => setFailure("This browser isn't supported by the bot check."),
        "error-callback": (code: string) => {
          setToken(null);
          setFailure(`The bot check failed (error ${code}). Reload the page to try again.`);
          return true; // handled; don't throw in the console
        },
      });
    };
    mount();
    return () => {
      cancelled = true;
      if (widget.current) window.turnstile?.remove(widget.current);
    };
  }, [siteKey]);

  const reset = () => {
    setToken(null);
    if (widget.current) window.turnstile?.reset(widget.current);
  };
  /** Resolves with a token, waiting up to 15s for the background check to finish. */
  const getToken = async (): Promise<string | null> => {
    for (let waited = 0; waited < 15_000; waited += 250) {
      if (tokenRef.current || failureRef.current) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    return tokenRef.current;
  };
  return { ref, token, failure, reset, getToken };
}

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
      return setError(turnstile.failure ?? "Couldn't confirm you're human. If a checkbox appeared above, tick it and try again.");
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
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={LIMITS.commentBody}
            placeholder="Leave a comment"
            rows={2}
            className="w-full resize-none bg-transparent text-[17px] outline-none placeholder:text-muted"
          />
          {styling && <StylePicker style={look.style} onChange={(style) => setLook((l) => ({ ...l, style }))} />}
          {!isPlain(look.style) && (
            <div role="group" aria-label="Preview" className="max-h-24 overflow-y-auto">
              <CommentText text={body || "Your comment will look like this"} style={look.style} />
            </div>
          )}
          <div ref={turnstile.ref} />
          {(error ?? turnstile.failure) && <p className="text-[14px] text-red-500">{error ?? turnstile.failure}</p>}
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
