import { useRef, type CSSProperties } from "react";
import {
  cleanCommentStyle,
  COMMENT_COLORS,
  COMMENT_EFFECTS,
  COMMENT_FONTS,
  COMMENT_SIZES,
  PLAIN_STYLE,
  type CommentStyle,
} from "../../shared/commentStyle";
import { LIMITS } from "../../shared/types";
import { prepareAvatar } from "../api";
import { Avatar, Icon } from "./ui";

// ---------------------------------------------------------------- remembered look

/** A commenter's picture (a data: URL) and text style, remembered in their browser for next time. */
export interface CommentLook {
  avatar: string | null;
  style: CommentStyle;
}

const STORAGE_KEY = "comment-look";

export function loadLook(): CommentLook {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return { avatar: typeof saved.avatar === "string" ? saved.avatar : null, style: cleanCommentStyle(saved.style) };
  } catch {
    return { avatar: null, style: PLAIN_STYLE };
  }
}

export function saveLook(look: CommentLook) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(look));
  } catch {}
}

// ---------------------------------------------------------------- text

function textCss(style: CommentStyle): CSSProperties & { "--ink": string } {
  return {
    "--ink": COMMENT_COLORS[style.color].css,
    fontFamily: COMMENT_FONTS[style.font].css,
    fontSize: COMMENT_SIZES[style.size].css,
    fontWeight: style.bold || style.effect === "glitter" ? 700 : undefined,
    fontStyle: style.italic ? "italic" : undefined,
  };
}

function effectClass(style: CommentStyle): string {
  return style.effect === "none" ? "" : `comment-${style.effect}`;
}

/** A comment's text in its style. */
export function CommentText({ text, style }: { text: string; style: CommentStyle }) {
  return (
    <p className={`comment-text mt-0.5 break-words whitespace-pre-wrap ${effectClass(style)}`} style={textCss(style)}>
      {text}
    </p>
  );
}

/**
 * The box a comment is typed in, showing it in its style as it's typed. Browsers can't all
 * draw the effects in a textarea, so for those its own text is see-through and the same
 * text lies right behind it. That copy also makes the box grow with what's typed.
 */
export function CommentInput({
  value,
  style,
  onChange,
  label = "Leave a comment",
}: {
  value: string;
  style: CommentStyle;
  onChange: (v: string) => void;
  label?: string;
}) {
  return (
    <div className="max-h-48 overflow-y-auto">
      <div className={`comment-input ${style.effect === "none" ? "" : "comment-input-effect"}`} style={textCss(style)}>
        {/* The zero-width space gives a new, still empty last line its height */}
        <div aria-hidden="true" className={`comment-input-copy ${effectClass(style)}`}>
          {value + "\u200b"}
        </div>
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          maxLength={LIMITS.commentBody}
          placeholder={label}
          aria-label={label}
          rows={2}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- pickers

export function StylePicker({ style, onChange }: { style: CommentStyle; onChange: (s: CommentStyle) => void }) {
  const set = (change: Partial<CommentStyle>) => onChange({ ...style, ...change });
  return (
    <div role="group" aria-label="Text style" className="flex flex-wrap items-center gap-2">
      <Choice label="Font" options={COMMENT_FONTS} value={style.font} onChange={(font) => set({ font })} />
      <Choice label="Size" options={COMMENT_SIZES} value={style.size} onChange={(size) => set({ size })} />
      <Choice label="Effect" options={COMMENT_EFFECTS} value={style.effect} onChange={(effect) => set({ effect })} />
      <Toggle label="Bold" on={style.bold} onChange={(bold) => set({ bold })} className="font-bold" />
      <Toggle label="Italic" on={style.italic} onChange={(italic) => set({ italic })} className="italic" />
      {/* Rainbow brings its own colours */}
      {style.effect !== "rainbow" && (
        <div role="group" aria-label="Colour" className="flex flex-wrap gap-1.5">
          {keys(COMMENT_COLORS).map((c) => (
            <button
              key={c}
              type="button"
              aria-label={COMMENT_COLORS[c].label}
              title={COMMENT_COLORS[c].label}
              aria-pressed={style.color === c}
              onClick={() => set({ color: c })}
              style={{ background: COMMENT_COLORS[c].css }}
              className={`size-6 rounded-full ${style.color === c ? "ring-2 ring-fg ring-offset-2 ring-offset-card" : ""}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function keys<T extends object>(o: T) {
  return Object.keys(o) as (keyof T & string)[];
}

function Choice<T extends Record<string, { label: string }>>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: T;
  value: keyof T & string;
  onChange: (v: keyof T & string) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value as keyof T & string)}
      className="h-8 rounded-md border border-line bg-bg px-1.5 text-base sm:text-sm"
    >
      {keys(options).map((k) => (
        <option key={k} value={k}>
          {options[k].label}
        </option>
      ))}
    </select>
  );
}

function Toggle({ label, on, onChange, className }: { label: string; on: boolean; onChange: (on: boolean) => void; className: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={`chrome-button size-8 text-[15px] ${on ? "chrome-button-in" : ""} ${className}`}
    >
      {label[0]}
    </button>
  );
}

/** The commenter's picture: click to choose one, or take it off. */
export function AvatarPicker({
  src,
  name,
  logo,
  onChange,
  onError,
}: {
  src: string | null;
  name: string;
  logo?: boolean;
  onChange: (src: string | null) => void;
  onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const label = src ? "Change your picture" : "Add your picture";
  return (
    <div className="relative size-9 shrink-0">
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        aria-label="Your picture"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // so the same file can be picked again
          if (file) prepareAvatar(file).then(onChange, (err: Error) => onError(err.message));
        }}
      />
      <button type="button" aria-label={label} title={label} onClick={() => input.current?.click()} className="rounded-full">
        <Avatar src={src} name={name || "?"} logo={logo} size={36} />
        {!src && (
          <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-fg text-bg">
            <Icon name="plus" size={12} />
          </span>
        )}
      </button>
      {src && (
        <button
          type="button"
          aria-label="Remove your picture"
          title="Remove your picture"
          onClick={() => onChange(null)}
          className={"chrome-button absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center"}
        >
          <Icon name="close" size={12} />
        </button>
      )}
    </div>
  );
}
