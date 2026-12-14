import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { PHOTO_CATEGORY } from "../../shared/categories";
import type { Category, Profile } from "../../shared/types";
import { api, prepareImage } from "../api";
import { useProfile } from "../profile";
import { Icon } from "./ui";

/** The category dropdowns in a grid above the gallery and feed. */
export function CategoryFilters({
  profile,
  value,
  onChange,
}: {
  profile: Profile;
  value: (key: string) => string;
  onChange: (key: string, tag: string) => void;
}) {
  const usable = profile.categories.filter((c) => c.options.length > 0); // a new category shows once it has options
  if (usable.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-3 px-4 py-4 lg:grid-cols-4 lg:gap-x-10">
      {usable.map((c) => (
        <CategorySelect key={c.key} category={c} profile={profile} value={value(c.key)} onChange={(tag) => onChange(c.key, tag)} />
      ))}
    </div>
  );
}

/**
 * Plain text on a hairline that opens a plain list (styles: .filter-* in styles.css). Nothing picked:
 * "TYPE  Any" in grey. Picked: the choice in full colour on a darker line. In PHOTO_CATEGORY the
 * choices have the owner's photos behind them.
 */
function CategorySelect({
  category: { key, label, options },
  profile,
  value,
  onChange,
}: {
  category: Category;
  profile: Profile;
  value: string;
  onChange: (tag: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const current = options.find((o) => o.tag === value);
  const hasPhotos = key === PHOTO_CATEGORY;

  // Clicking or tabbing anywhere else closes it
  useEffect(() => {
    if (!open) return;
    setError(null);
    const close = (e: Event) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("focusin", close);
    };
  }, [open]);

  const pick = (tag: string) => {
    onChange(tag);
    setOpen(false);
    trigger.current?.focus();
  };

  // Up and down move through the choices; Escape closes
  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") {
      setOpen(false);
      trigger.current?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const choices = [...root.current!.querySelectorAll<HTMLElement>("[data-choice]")];
      const at = choices.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "ArrowDown" ? at + 1 : at < 0 ? choices.length - 1 : at - 1;
      choices[(next + choices.length) % choices.length].focus();
    }
  };

  return (
    <div ref={root} className="relative min-w-0" onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        aria-label={`Filter by ${label.toLowerCase()}: ${current?.label ?? "Any"}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`filter-trigger ${current || open ? "filter-trigger-on" : ""}`}
      >
        <span className="filter-label">{label}</span>
        <span className="min-w-0 flex-1 truncate">{current?.label ?? "Any"}</span>
        <Icon name="chevronDown" size={14} className={`shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="group" aria-label={label} className="filter-list">
          {[{ label: "Any", tag: "" }, ...options].map((o) => {
            const photo = hasPhotos ? profile.optionPhotos[o.tag] : undefined;
            const picked = o.tag === (current?.tag ?? "");
            return (
              <div key={o.tag} className="relative">
                <button
                  type="button"
                  data-choice
                  aria-pressed={picked}
                  onClick={() => pick(o.tag)}
                  style={photo ? ({ "--photo": `url("${photo}")` } as CSSProperties) : undefined}
                  className={`filter-choice ${photo ? "filter-choice-photo" : ""}`}
                >
                  <span className="min-w-0 truncate">{o.label}</span>
                  {picked && <Icon name="check" size={14} className="shrink-0" />}
                </button>
                {hasPhotos && profile.isAdmin && o.tag && <PhotoControls tag={o.tag} label={o.label} hasPhoto={!!photo} onError={setError} />}
              </div>
            );
          })}
          {error && (
            <p role="alert" className="px-2 text-[14px] text-red-500">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Owner only: add, change or remove the photo behind a choice. */
function PhotoControls({ tag, label, hasPhoto, onError }: { tag: string; label: string; hasPhoto: boolean; onError: (message: string | null) => void }) {
  const { refresh } = useProfile();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    onError(null);
    try {
      await work();
      await refresh();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file: File) => {
    const { blob } = await prepareImage(file, 1024).catch(() => {
      throw new Error("That photo couldn't be read. Try a JPEG or PNG.");
    });
    await api.setOptionPhoto(tag, blob);
  };

  const button = "chrome-button flex size-6 items-center justify-center";
  const action = `${hasPhoto ? "Change" : "Add"} photo for ${label}`;
  return (
    <div className="absolute inset-y-0 right-2 flex items-center gap-0.5">
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        aria-label={`Photo file for ${label}`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // so the same file can be picked again
          if (file) run(() => upload(file));
        }}
      />
      <button type="button" disabled={busy} aria-label={action} title={action} onClick={() => input.current?.click()} className={button}>
        <Icon name="image" size={14} />
      </button>
      {hasPhoto && (
        <button
          type="button"
          disabled={busy}
          aria-label={`Remove photo for ${label}`}
          title={`Remove photo for ${label}`}
          onClick={() => run(() => api.removeOptionPhoto(tag))}
          className={button}
        >
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  );
}
