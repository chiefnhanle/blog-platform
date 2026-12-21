import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../api";
import { Button, PageHeader } from "../components/ui";
import { useProfile } from "../profile";
import { PAGE_TITLES } from "../../shared/site";
import { usePageTitle } from "../title";

export function Login() {
  usePageTitle(PAGE_TITLES.login);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { refresh } = useProfile();
  const navigate = useNavigate();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login(password);
      await refresh();
      navigate("/echoof");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Sign in" />
      <form onSubmit={submit} className="mx-auto max-w-sm space-y-4 p-8">
        <p className="text-muted">This is a single-owner site. Sign in to post photos and moderate comments.</p>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          aria-label="Password"
          autoFocus
          autoComplete="current-password"
          className="w-full rounded-md border border-field bg-transparent px-3 py-3 outline-none focus:border-accent focus:ring-1 focus:ring-accent"
        />
        {error && <p className="text-[14px] text-red-500">{error}</p>}
        <Button type="submit" disabled={busy || !password} className="w-full py-3">
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </>
  );
}
