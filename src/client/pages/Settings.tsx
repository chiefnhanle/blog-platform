import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { LIMITS } from "../../shared/types";
import { api } from "../api";
import { Button, PageHeader, Spinner } from "../components/ui";
import { useProfile } from "../profile";

export function Settings() {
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

  const field = "w-full rounded-md border border-line bg-bg px-3 py-2 outline-none focus:border-accent focus:ring-1 focus:ring-accent";

  return (
    <>
      <PageHeader title="Settings" back={() => navigate("/")} />
      <form onSubmit={save} className="space-y-4 rounded-xl border border-line bg-card p-4 sm:p-6">
        <h2 className="text-lg font-bold">Profile</h2>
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
            <input type="file" accept="image/*" onChange={(e) => setAvatar(e.target.files?.[0] ?? null)} className="block w-full text-[13px]" />
          </label>
          <label className="block space-y-1">
            <span className="text-[14px] text-muted">Header image</span>
            <input type="file" accept="image/*" onChange={(e) => setHeader(e.target.files?.[0] ?? null)} className="block w-full text-[13px]" />
          </label>
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
          {status && <span className="text-[14px] text-muted">{status}</span>}
        </div>
      </form>

    </>
  );
}
