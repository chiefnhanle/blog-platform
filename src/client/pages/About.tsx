import { useEffect, useRef, useState } from "react";
import { LIMITS, type About as AboutData } from "../../shared/types";
import { api, prepareImage } from "../api";
import { Button, Spinner } from "../components/ui";
import { SilverTitle } from "../components/SilverTitle";
import { HomeLink } from "../components/Wordmark";
import { useProfile } from "../profile";

/** The about page: an image and some text. The owner edits both in place. */
export function About() {
  const { profile } = useProfile();
  const [about, setAbout] = useState<AboutData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    api
      .about()
      .then(setAbout)
      .catch((e) => setError((e as Error).message));
  }, []);

  return (
    <>
      <div className="mb-8 flex justify-center">
        <HomeLink />
      </div>
      <div className="mb-6 flex items-center justify-between gap-3">
        <SilverTitle text="About" />
        {profile?.isAdmin && about && !editing && (
          <Button variant="outline" onClick={() => setEditing(true)}>
            Edit
          </Button>
        )}
      </div>

      {error ? (
        <p role="alert" className="p-10 text-center text-muted">
          {error}
        </p>
      ) : !about ? (
        <Spinner />
      ) : editing ? (
        <AboutForm
          about={about}
          onSaved={(saved) => {
            setAbout(saved);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <AboutView about={about} />
      )}
    </>
  );
}

function AboutView({ about: { text, image } }: { about: AboutData }) {
  if (!text && !image) return <p className="p-10 text-center text-muted">Nothing here yet.</p>;
  return (
    <div className="space-y-6">
      {image && <img src={image.url} alt={image.alt} width={image.width} height={image.height} className="mx-auto h-auto max-w-full" />}
      {text && <p className="text-[17px] leading-relaxed break-words whitespace-pre-wrap">{text}</p>}
    </div>
  );
}

const field = "w-full rounded-md border border-line bg-bg px-3 py-2 outline-none focus:border-accent focus:ring-1 focus:ring-accent";

/** Nothing is sent until Save, so Cancel always goes back to how the page was. */
function AboutForm({ about, onSaved, onCancel }: { about: AboutData; onSaved: (a: AboutData) => void; onCancel: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(about.text);
  const [alt, setAlt] = useState(about.image?.alt ?? "");
  const [image, setImage] = useState<File | null | undefined>(undefined); // undefined = keep the current one, null = remove it
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!image) return setPreview(null);
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const shown = image === undefined ? (about.image?.url ?? null) : preview;
  const dirty = text !== about.text || alt !== (about.image?.alt ?? "") || image !== undefined;

  // Closing or reloading the tab asks first
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const prepared = image
        ? await prepareImage(image).catch(() => {
            throw new Error("That image couldn't be read. Try a JPEG or PNG.");
          })
        : image;
      onSaved(await api.updateAbout(text, alt, prepared));
    } catch (err) {
      setError((err as Error).message); // edits stay in the form
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-4">
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        aria-label="About image file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // so the same file can be picked again
          if (!file) return;
          if (image === undefined) setAlt(""); // the old description was of the old image
          setImage(file);
        }}
      />
      {shown && <img src={shown} alt="" className="mx-auto h-auto max-h-[60dvh] max-w-full" />}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
          {shown ? "Change image" : "Add image"}
        </Button>
        {shown && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setImage(about.image ? null : undefined);
              setAlt("");
            }}
          >
            Remove image
          </Button>
        )}
      </div>
      {shown && (
        <input
          value={alt}
          onChange={(e) => setAlt(e.target.value)}
          maxLength={LIMITS.aboutAlt}
          placeholder="Describe this image (alt text)"
          aria-label="Image description"
          className={field}
        />
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={LIMITS.aboutText}
        rows={12}
        placeholder="Write something…"
        aria-label="About text"
        className={`${field} text-[17px] leading-relaxed`}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => {
            if (!dirty || confirm("Throw away your changes?")) onCancel();
          }}
        >
          Cancel
        </Button>
        {error && (
          <span role="alert" className="text-[14px] text-red-500">
            {error}
          </span>
        )}
      </div>
    </form>
  );
}
