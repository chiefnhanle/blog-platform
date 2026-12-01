import { useEffect, useState } from "react";
import { LIMITS, type Profile } from "../../shared/types";
import { api } from "../api";
import { useTurnstile } from "../components/Comments";
import { Linkified } from "../components/PostCard";
import { Button, Spinner } from "../components/ui";
import { SilverTitle } from "../components/SilverTitle";
import { HomeLink } from "../components/Wordmark";
import { useProfile } from "../profile";

/** The owner's own words, then a form whose messages are emailed to the owner. */
export function Contact() {
  const { profile } = useProfile();
  return (
    <>
      <div className="mb-8 flex justify-center">
        <HomeLink />
      </div>
      <SilverTitle text="Contact" className="mb-6" />
      {profile ? (
        <>
          <ContactText isAdmin={profile.isAdmin} />
          <ContactForm profile={profile} />
        </>
      ) : (
        <Spinner />
      )}
    </>
  );
}

const field = "w-full rounded-md border border-line bg-bg px-3 py-2 text-base outline-none focus:border-accent focus:ring-1 focus:ring-accent";

/** Text above the form. The owner can edit it right here; visitors see nothing if it's empty. */
function ContactText({ isAdmin }: { isAdmin: boolean }) {
  const [text, setText] = useState<string | null>(null); // null = loading
  const [draft, setDraft] = useState<string | null>(null); // null = not editing
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .contactText()
      .then((r) => setText(r.text))
      .catch((e) => setError((e as Error).message));
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setText((await api.saveContactText(draft ?? "")).text);
      setDraft(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (draft !== null) {
    return (
      <form onSubmit={save} className="mb-6 space-y-3">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={LIMITS.contactText}
          rows={8}
          autoFocus
          aria-label="Text above the form"
          className={field}
        />
        {error && <p className="text-[14px] text-red-500">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => (setDraft(null), setError(null))}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <>
      {text && (
        <p className="mb-6 text-[17px] leading-relaxed break-words whitespace-pre-wrap">
          <Linkified text={text} />
        </p>
      )}
      {error && isAdmin && <p className="mb-6 text-[14px] text-red-500">{error}</p>}
      {isAdmin && text !== null && (
        <Button variant="outline" onClick={() => setDraft(text)} className="mb-6 py-1.5 text-sm">
          {text ? "Edit text" : "Add text here"}
        </Button>
      )}
    </>
  );
}

function ContactForm({ profile }: { profile: Profile }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const turnstile = useTurnstile(profile.turnstileSiteKey);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSent(false);
    const turnstileToken = await turnstile.getToken();
    if (!turnstileToken) {
      setBusy(false);
      return setError(turnstile.failure ?? "Couldn't confirm you're human. If a checkbox appeared, tick it and try again.");
    }
    try {
      await api.contact({ name, email, message, turnstileToken });
      setMessage("");
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      turnstile.reset();
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border border-line bg-card p-4 sm:p-6">
      <label className="block space-y-1">
        <span className="text-[14px] text-muted">Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={LIMITS.contactName} required autoComplete="name" className={field} />
      </label>
      <label className="block space-y-1">
        <span className="text-[14px] text-muted">Your email</span>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          maxLength={LIMITS.contactEmail}
          required
          autoComplete="email"
          className={field}
        />
      </label>
      <label className="block space-y-1">
        <span className="text-[14px] text-muted">Message</span>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={LIMITS.contactMessage}
          required
          rows={6}
          className={field}
        />
      </label>
      <div ref={turnstile.ref} />
      {(error ?? turnstile.failure) && (
        <p role="alert" className="text-[14px] text-red-500">
          {error ?? turnstile.failure}
        </p>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="chrome" disabled={busy || !name.trim() || !email.trim() || !message.trim()}>
          {busy ? "Sending…" : "Send"}
        </Button>
        <span role="status" className="text-[15px]">
          {sent && "Thank you, your message has been sent."}
        </span>
      </div>
    </form>
  );
}
