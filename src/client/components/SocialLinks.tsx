import { useState } from "react";
import { SOCIAL_NAMES, SOCIALS, type Social } from "../../shared/socials";
import type { Profile } from "../../shared/types";
import { api } from "../api";
import { useProfile } from "../profile";
import { Button } from "./ui";

/** The owner's social media, as a row of logos. The owner edits the links in place; blank ones aren't shown. */
export function SocialLinks() {
  const { profile } = useProfile();
  const [editing, setEditing] = useState(false);
  if (!profile) return null;
  if (editing) return <LinksForm profile={profile} onDone={() => setEditing(false)} />;

  const shown = SOCIAL_NAMES.filter((s) => profile.socials[s]);
  if (shown.length === 0 && !profile.isAdmin) return null;
  return (
    <section aria-label="Social media" className="mt-10 flex flex-wrap items-center justify-center gap-4">
      {shown.map((s) => (
        <a
          key={s}
          href={profile.socials[s]!}
          target="_blank"
          rel="me noopener noreferrer"
          aria-label={SOCIALS[s].label}
          title={SOCIALS[s].label}
          className="rounded-lg transition-opacity hover:opacity-80"
        >
          <Logo of={s} className="size-12" />
        </a>
      ))}
      {profile.isAdmin && (
        <Button onClick={() => setEditing(true)} className="py-1.5 text-sm">
          {shown.length > 0 ? "Edit links" : "Add social links"}
        </Button>
      )}
    </section>
  );
}

/** The site's own logo, in its own colours (public/logos). All are drawn on the same square, so they line up. */
function Logo({ of, className }: { of: Social; className: string }) {
  return <img src={`/logos/${of}.svg?v=2`} alt="" className={`shrink-0 ${className}`} />;
}

function LinksForm({ profile, onDone }: { profile: Profile; onDone: () => void }) {
  const { refresh } = useProfile();
  const [links, setLinks] = useState<Record<Social, string | null>>(profile.socials);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.updateSocials(links);
      await refresh();
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} aria-label="Social media links" className="mt-10 space-y-3 rounded-xl border border-line bg-card p-4">
      {SOCIAL_NAMES.map((s) => (
        <label key={s} className="flex items-center gap-3">
          <Logo of={s} className="size-8" />
          <span className="sr-only">{SOCIALS[s].label}</span>
          <input
            value={links[s] ?? ""}
            onChange={(e) => setLinks({ ...links, [s]: e.target.value })}
            placeholder={`${SOCIALS[s].label} link or @name`}
            autoCapitalize="none"
            spellCheck={false}
            className="min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-2 text-base outline-none focus:border-accent focus:ring-1 focus:ring-accent"
          />
        </label>
      ))}
      {error && (
        <p role="alert" className="text-[14px] text-red-500">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" disabled={busy} onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
