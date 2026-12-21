import { useState } from "react";
import { LIMITS, type Profile } from "../../shared/types";
import { api } from "../api";
import { OwnerContent } from "../components/OwnerContent";
import { SocialLinks } from "../components/SocialLinks";
import { Button, Spinner } from "../components/ui";
import { HomeLink } from "../components/Wordmark";
import { useProfile } from "../profile";
import { useTurnstile } from "../turnstile";
import { PAGE_TITLES } from "../../shared/site";
import { usePageTitle } from "../title";

/** The owner's own words and image, then a form whose messages are emailed to the owner. */
export function Contact() {
  usePageTitle(PAGE_TITLES.contact);
  const { profile } = useProfile();
  return (
    <>
      <div className="mb-8 flex justify-center">
        <HomeLink />
      </div>
      <OwnerContent page="contact" title="Contact" />
      {profile ? (
        <div className="mt-6">
          <ContactForm profile={profile} />
        </div>
      ) : (
        <Spinner />
      )}
      <SocialLinks />
    </>
  );
}

const field = "w-full rounded-md border border-field bg-bg px-3 py-2 text-base outline-none focus:border-accent focus:ring-1 focus:ring-accent";

function ContactForm({ profile }: { profile: Profile }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const turnstile = useTurnstile(profile.turnstileSiteKey);
  const incomplete = !name.trim() || !email.trim() || !message.trim();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSent(false);
    const turnstileToken = await turnstile.getToken();
    if (!turnstileToken) {
      setBusy(false);
      return setError("Couldn't confirm you're human. If a checkbox appeared, tick it and try again.");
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
      {(turnstile.failure ?? error) && (
        <p role="alert" className="text-[14px] text-red-500">
          {turnstile.failure ?? error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy || incomplete} aria-describedby={incomplete && !sent ? "contact-hint" : undefined}>
          {busy ? "Sending…" : "Send"}
        </Button>
        <span role="status" className="text-[15px]">
          {sent && "Thank you, your message has been sent."}
        </span>
        {/* Why Send is greyed out: a disabled button can't say so itself */}
        {incomplete && !sent && (
          <span id="contact-hint" className="text-[14px] text-muted">
            All fields are needed.
          </span>
        )}
      </div>
    </form>
  );
}
