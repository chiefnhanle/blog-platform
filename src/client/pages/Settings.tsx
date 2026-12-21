import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { toTag } from "../../shared/categories";
import { LIMITS, type Category } from "../../shared/types";
import { api } from "../api";
import { SilverTitle } from "../components/SilverTitle";
import { Button, Icon, PageHeader, Spinner } from "../components/ui";
import { useProfile } from "../profile";
import { PAGE_TITLES } from "../../shared/site";
import { usePageTitle } from "../title";

export function Settings() {
  usePageTitle(PAGE_TITLES.settings);
  const { profile, refresh } = useProfile();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [avatar, setAvatar] = useState<File | null>(null);
  const [header, setHeader] = useState<File | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setBio(profile.bio);
    }
  }, [profile]);

  if (!profile) return <Spinner />;
  if (!profile.isAdmin) return <Navigate to="/login" replace />;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    const form = new FormData();
    form.set("displayName", displayName);
    form.set("bio", bio);
    if (avatar) form.set("avatar", avatar);
    if (header) form.set("header", header);
    try {
      await api.updateProfile(form);
      await refresh();
      setAvatar(null);
      setHeader(null);
      setStatus("Saved");
    } catch (err) {
      setStatus((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Settings" back={() => navigate("/echoof")} />
      <ProfileForm
        displayName={displayName}
        setDisplayName={setDisplayName}
        bio={bio}
        setBio={setBio}
        setAvatar={setAvatar}
        setHeader={setHeader}
        save={save}
        busy={busy}
        status={status}
      />
      <CategoriesForm categories={profile.categories} onSaved={refresh} />
    </>
  );
}

const field = "w-full rounded-md border border-line bg-bg px-3 py-2 outline-none focus:border-accent focus:ring-1 focus:ring-accent";

function ProfileForm(p: {
  displayName: string;
  setDisplayName: (v: string) => void;
  bio: string;
  setBio: (v: string) => void;
  setAvatar: (f: File | null) => void;
  setHeader: (f: File | null) => void;
  save: (e: React.FormEvent) => void;
  busy: boolean;
  status: string | null;
}) {
  const { displayName, setDisplayName, bio, setBio, setAvatar, setHeader, save, busy, status } = p;
  return (
    <form onSubmit={save} className="space-y-4 rounded-xl border border-line bg-card p-4 sm:p-6">
      <SilverTitle as="h2" text="Profile" className="text-lg" />
      <label className="block space-y-1">
        <span className="text-[14px] text-muted">Display name</span>
        <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={LIMITS.displayName} className={field} />
      </label>
      <label className="block space-y-1">
        <span className="text-[14px] text-muted">Bio</span>
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={LIMITS.bio} rows={3} className={`${field} resize-none`} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="text-[14px] text-muted">Avatar</span>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => setAvatar(e.target.files?.[0] ?? null)}
            className="block w-full text-[13px]"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[14px] text-muted">Header image</span>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => setHeader(e.target.files?.[0] ?? null)}
            className="block w-full text-[13px]"
          />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
        {status && <span className="text-[14px] text-muted">{status}</span>}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- categories

interface DraftOption {
  id: string;
  label: string;
  tag: string;
}
interface DraftCategory {
  id: string;
  label: string;
  options: DraftOption[];
}

const toDraft = (cats: Category[]): DraftCategory[] =>
  cats.map((c) => ({
    id: crypto.randomUUID(),
    label: c.label,
    // A category saved before it had options gets a blank row to type into
    options: c.options.length > 0 ? c.options.map((o) => ({ id: crypto.randomUUID(), ...o })) : [newOption()],
  }));

const newOption = (): DraftOption => ({
  id: crypto.randomUUID(),
  label: "",
  tag: "",
});

/**
 * The dropdowns above the feed. Each option filters to one #tag; leave the tag
 * empty to use the option's name ("Golden hour" → #goldenhour).
 */
function CategoriesForm({ categories, onSaved }: { categories: Category[]; onSaved: () => Promise<unknown> | void }) {
  const [draft, setDraft] = useState(() => toDraft(categories));
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const editCat = (id: string, change: (c: DraftCategory) => DraftCategory) =>
    setDraft((all) => all.map((c) => (c.id === id ? change(c) : c)));
  const editOpt = (catId: string, optId: string, change: Partial<DraftOption>) =>
    editCat(catId, (c) => ({
      ...c,
      options: c.options.map((o) => (o.id === optId ? { ...o, ...change } : o)),
    }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const saved = await api.updateCategories(
        draft.map((c) => ({
          key: "",
          label: c.label,
          options: c.options.map(({ label, tag }) => ({ label, tag })),
        })),
      );
      setDraft(toDraft(saved)); // shows what the server kept (empty rows dropped, tags cleaned)
      await onSaved();
      setStatus({ ok: true, text: "Saved" });
    } catch (err) {
      setStatus({ ok: false, text: (err as Error).message }); // edits stay in the form to fix
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="mt-6 space-y-4 rounded-xl border border-line bg-card p-4 sm:p-6">
      <div>
        <SilverTitle as="h2" text="Categories" className="text-lg" />
        <p className="text-[14px] text-muted">
          The dropdowns above your posts. Each option shows posts with its #tag; leave the tag blank to use the option's name.
        </p>
      </div>

      {draft.map((cat) => (
        <fieldset key={cat.id} className="space-y-2 rounded-lg border border-line p-3">
          <div className="flex items-center gap-2">
            <input
              value={cat.label}
              onChange={(e) => editCat(cat.id, (c) => ({ ...c, label: e.target.value }))}
              placeholder="Category name, e.g. Type"
              aria-label="Category name"
              maxLength={LIMITS.categoryLabel}
              className={`${field} font-semibold`}
            />
            <IconButton
              icon="trash"
              label={`Remove ${cat.label || "category"}`}
              onClick={() => setDraft((all) => all.filter((c) => c.id !== cat.id))}
            />
          </div>
          {cat.options.map((opt) => (
            <div key={opt.id} className="flex items-center gap-2">
              <input
                value={opt.label}
                onChange={(e) => editOpt(cat.id, opt.id, { label: e.target.value })}
                placeholder="Option"
                aria-label="Option name"
                maxLength={LIMITS.categoryLabel}
                className={`${field} min-w-0 flex-1`}
              />
              <div
                className={`${field} flex min-w-0 flex-1 items-center gap-0.5 focus-within:border-accent focus-within:ring-1 focus-within:ring-accent`}
              >
                <span className="text-muted">#</span>
                <input
                  value={opt.tag}
                  onChange={(e) => editOpt(cat.id, opt.id, { tag: e.target.value })}
                  onBlur={(e) => editOpt(cat.id, opt.id, { tag: toTag(e.target.value) })}
                  placeholder={toTag(opt.label) || "tag"}
                  aria-label={`Tag for ${opt.label || "option"}`}
                  className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted/70"
                />
              </div>
              <IconButton
                icon="close"
                label={`Remove ${opt.label || "option"}`}
                onClick={() =>
                  editCat(cat.id, (c) => ({
                    ...c,
                    options: c.options.filter((o) => o.id !== opt.id),
                  }))
                }
              />
            </div>
          ))}
          {cat.options.every((o) => !o.label.trim() && !o.tag.trim()) && (
            <p className="text-[13px] text-muted">Add an option to show this category above your posts.</p>
          )}
          {cat.options.length < LIMITS.categoryOptions && (
            <button
              type="button"
              onClick={() =>
                editCat(cat.id, (c) => ({
                  ...c,
                  options: [...c.options, newOption()],
                }))
              }
              className="chrome-button flex items-center gap-1 px-3 py-1.5 text-[14px]"
            >
              <Icon name="plus" size={16} /> Add option
            </button>
          )}
        </fieldset>
      ))}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save categories"}
        </Button>
        {draft.length < LIMITS.categories && (
          <Button
            type="button"
            onClick={() => setDraft((all) => [...all, { id: crypto.randomUUID(), label: "", options: [newOption()] }])}
          >
            Add category
          </Button>
        )}
        {status && (
          <span role={status.ok ? "status" : "alert"} className={`text-[14px] ${status.ok ? "text-muted" : "text-red-500"}`}>
            {status.text}
          </span>
        )}
      </div>
    </form>
  );
}

function IconButton({ icon, label, onClick }: { icon: "trash" | "close"; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="chrome-button shrink-0 p-2"
    >
      <Icon name={icon} size={18} />
    </button>
  );
}
