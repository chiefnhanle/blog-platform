import { useState } from "react";
import { Icon } from "./ui";

/** A heart and a count. `like` tells the server, and gives back the new count. */
export function LikeButton({
  initiallyLiked,
  initialCount,
  like,
  what = "",
  iconSize = 17,
}: {
  initiallyLiked: boolean;
  initialCount: number;
  like: (liked: boolean) => Promise<number>;
  /** For screen readers, e.g. "comment" */
  what?: string;
  iconSize?: number;
}) {
  const [liked, setLiked] = useState(initiallyLiked);
  const [count, setCount] = useState(initialCount);
  const [pending, setPending] = useState(false);

  const toggle = async () => {
    if (pending) return;
    const next = !liked;
    // Optimistic: update straight away, roll back if the server says no.
    setLiked(next);
    setCount((n) => Math.max(0, n + (next ? 1 : -1)));
    setPending(true);
    try {
      setCount(await like(next));
    } catch {
      setLiked(!next);
      setCount((n) => Math.max(0, n + (next ? -1 : 1)));
    } finally {
      setPending(false);
    }
  };

  return (
    <button
      onClick={toggle}
      // Disabled (not silently ignoring clicks) while the request is in flight
      disabled={pending}
      aria-pressed={liked}
      aria-label={`${liked ? "Unlike" : "Like"} ${what}`.trim()}
      className="-my-1 flex cursor-pointer items-center gap-1.5 py-1 whitespace-nowrap hover:text-fg"
    >
      <Icon name={liked ? "heartFilled" : "heart"} size={iconSize} className={`transition-transform ${liked ? "scale-110 text-rose-500" : ""}`} />
      {count > 0 ? count : "Like"}
    </button>
  );
}
