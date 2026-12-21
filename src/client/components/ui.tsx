import { SilverTitle } from "./SilverTitle";

/** Someone's picture, or their initial. `logo`: the EoL logo instead of an initial. */
export function Avatar({ src, name, logo, size = 40 }: { src: string | null; name: string; logo?: boolean; size?: number }) {
  const style = { width: size, height: size };
  if (src) return <img src={src} alt="" style={style} className="shrink-0 rounded-full object-cover" />;
  if (logo) return <img src="/favicon.svg?v=3" alt="" style={style} className="shrink-0 rounded-full bg-fg p-1" />;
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

/** "5 minutes ago" */
export function timeAgoInWords(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  const [n, unit] = s < 3600 ? [s / 60, "minute" as const] : s < 86400 ? [s / 3600, "hour" as const] : [s / 86400, "day" as const];
  return new Intl.RelativeTimeFormat("en").format(-Math.floor(n), unit);
}

export function fullDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** A raised silver button (.chrome-button). Add chrome-button-in for pressed in. */
export function Button({ className = "", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className={`chrome-button px-4 py-2 text-[15px] font-semibold ${className}`} {...props} />;
}

export function PageHeader({ title, back }: { title: string; back?: () => void }) {
  return (
    <div className="mb-6 flex items-center gap-3">
      {back && (
        <button onClick={back} aria-label="Back" className="chrome-button p-2">
          <Icon name="back" />
        </button>
      )}
      <SilverTitle text={title} />
    </div>
  );
}

// Icons come from Iconify (Lucide set, plus Phosphor's filled heart) via the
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
  edit: "icon-[lucide--pencil]",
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
  pause: "icon-[lucide--pause]",
  chevronDown: "icon-[lucide--chevron-down]",
  minus: "icon-[lucide--minus]",
  resize: "icon-[lucide--move-diagonal-2]",
  layout: "icon-[lucide--layout-dashboard]",
  bold: "icon-[lucide--bold]",
  italic: "icon-[lucide--italic]",
  underline: "icon-[lucide--underline]",
  alignLeft: "icon-[lucide--align-left]",
  alignCenter: "icon-[lucide--align-center]",
  alignRight: "icon-[lucide--align-right]",
  clearFormat: "icon-[lucide--remove-formatting]",
  moveUp: "icon-[lucide--arrow-up]",
  moveDown: "icon-[lucide--arrow-down]",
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
