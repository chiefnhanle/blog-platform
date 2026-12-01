import type { ReactNode } from "react";

export function Avatar({ src, name, size = 40 }: { src: string | null; name: string; size?: number }) {
  const style = { width: size, height: size };
  if (src) return <img src={src} alt="" style={style} className="shrink-0 rounded-full object-cover" />;
  return (
    <div
      style={{ ...style, fontSize: size * 0.42 }}
      className="flex shrink-0 items-center justify-center rounded-full bg-line font-semibold text-muted"
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </div>
  );
}

export function timeAgo(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return `${Math.max(1, Math.floor(s))}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: sameYear ? undefined : "numeric" });
}

export function fullDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function Button({
  children,
  variant = "primary",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "outline" | "ghost" | "chrome" }) {
  const styles = {
    primary: "bg-accent text-white hover:bg-accent-hover disabled:opacity-50",
    outline: "border border-line hover:bg-card",
    ghost: "hover:bg-card",
    chrome: "chrome-button",
  }[variant];
  return (
    <button
      className={`rounded-lg px-4 py-2 text-[15px] font-semibold transition-colors disabled:cursor-not-allowed ${styles} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function PageHeader({ title, back }: { title: ReactNode; back?: () => void }) {
  return (
    <div className="mb-6 flex items-center gap-3">
      {back && (
        <button onClick={back} aria-label="Back" className="-ml-2 rounded-full p-2 text-muted hover:bg-card hover:text-fg">
          <Icon name="back" />
        </button>
      )}
      <h1 className="text-2xl font-bold">{title}</h1>
    </div>
  );
}

// Icons come from Iconify (Lucide set, plus Phosphor's filled heart and logos) via the
// Tailwind plugin: compiled into CSS at build time, no runtime requests.
// Class names must stay literal strings so Tailwind can find them.
const ICONS = {
  home: "icon-[lucide--house]",
  settings: "icon-[lucide--settings]",
  logout: "icon-[lucide--log-out]",
  back: "icon-[lucide--arrow-left]",
  comment: "icon-[lucide--message-circle]",
  heart: "icon-[lucide--heart]",
  heartFilled: "icon-[ph--heart-fill]",
  image: "icon-[lucide--image]",
  trash: "icon-[lucide--trash-2]",
  eye: "icon-[lucide--eye]",
  eyeOff: "icon-[lucide--eye-off]",
  close: "icon-[lucide--x]",
  check: "icon-[lucide--check]",
  calendar: "icon-[lucide--calendar]",
  feed: "icon-[lucide--rows-3]",
  grid: "icon-[lucide--grid-3x3]",
  multiple: "icon-[lucide--copy]",
  plus: "icon-[lucide--plus]",
  play: "icon-[lucide--play]",
  chevronDown: "icon-[lucide--chevron-down]",
  minus: "icon-[lucide--minus]",
  resize: "icon-[lucide--move-diagonal-2]",
  layout: "icon-[lucide--layout-dashboard]",
  instagram: "icon-[ph--instagram-logo-fill]",
  pinterest: "icon-[ph--pinterest-logo-fill]",
  youtube: "icon-[ph--youtube-logo-fill]",
  bold: "icon-[lucide--bold]",
  italic: "icon-[lucide--italic]",
  underline: "icon-[lucide--underline]",
  alignLeft: "icon-[lucide--align-left]",
  alignCenter: "icon-[lucide--align-center]",
  alignRight: "icon-[lucide--align-right]",
  clearFormat: "icon-[lucide--remove-formatting]",
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 22, className = "" }: { name: IconName; size?: number; className?: string }) {
  return <span aria-hidden className={`inline-block shrink-0 ${ICONS[name]} ${className}`} style={{ fontSize: size }} />;
}

export function Spinner() {
  return (
    <div className="flex justify-center p-8">
      <div className="h-7 w-7 animate-spin rounded-full border-[3px] border-line border-t-accent" />
    </div>
  );
}
