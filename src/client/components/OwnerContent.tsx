import { useEffect, useRef, useState } from "react";
import { cleanBlocks, IMAGE_SIZE, type TextBlock } from "../../shared/richtext";
import { LIMITS, type OwnerPage, type OwnerPageName } from "../../shared/types";
import { api, prepareImage } from "../api";
import { useProfile } from "../profile";
import { RichText, RichTextEditor } from "./RichText";
import { SilverTitle } from "./SilverTitle";
import { Button, Spinner } from "./ui";

/** A page's heading, then an image and formatted text. The owner edits them in place. */
export function OwnerContent({ page, title, empty }: { page: OwnerPageName; title: string; empty?: string }) {
  const { profile } = useProfile();
  const [content, setContent] = useState<OwnerPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    api
      .ownerPage(page)
      .then(setContent)
      .catch((e) => setError((e as Error).message));
  }, [page]);

  return (
    <>
      <div className="mb-6 flex items-center justify-between gap-3">
        <SilverTitle text={title} />
        {profile?.isAdmin && content && !editing && (
          <Button variant="outline" onClick={() => setEditing(true)}>
            Edit
          </Button>
        )}
      </div>

      {error ? (
        <p role="alert" className="p-10 text-center text-muted">
          {error}
        </p>
      ) : !content ? (
        <Spinner />
      ) : editing ? (
        <ContentForm
          page={page}
          title={title}
          content={content}
          onSaved={(saved) => {
            setContent(saved);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <ContentView content={content} empty={empty} />
      )}
    </>
  );
}

function ContentView({ content: { blocks, image }, empty }: { content: OwnerPage; empty?: string }) {
  if (blocks.length === 0 && !image) return empty ? <p className="p-10 text-center text-muted">{empty}</p> : null;
  return (
    <div className="space-y-6">
      {image && (
        <img src={image.url} alt={image.alt} width={image.width} height={image.height} style={sized(image.size)} className="mx-auto h-auto max-w-full" />
      )}
      {blocks.length > 0 && <RichText blocks={blocks} />}
    </div>
  );
}

const sized = (size: number | null) => (size === null ? undefined : { width: `${size}%` });

const field = "w-full rounded-md border border-line bg-bg px-3 py-2 text-base outline-none focus:border-accent focus:ring-1 focus:ring-accent";

/** Nothing is sent until Save, so Cancel always goes back to how the page was. */
function ContentForm({
  page,
  title,
  content,
  onSaved,
  onCancel,
}: {
  page: OwnerPageName;
  title: string;
  content: OwnerPage;
  onSaved: (c: OwnerPage) => void;
  onCancel: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [blocks, setBlocks] = useState<TextBlock[]>(content.blocks);
  const [alt, setAlt] = useState(content.image?.alt ?? "");
  const [size, setSize] = useState(content.image?.size ?? null); // null = the image's own size
  const [ownSize, setOwnSize] = useState<number>(IMAGE_SIZE.max); // what its own size comes to, for the slider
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

  const shown = image === undefined ? (content.image?.url ?? null) : preview;
  const percent = size ?? ownSize;
  const dirty =
    JSON.stringify(cleanBlocks(blocks)) !== JSON.stringify(content.blocks) ||
    alt !== (content.image?.alt ?? "") ||
    size !== (content.image?.size ?? null) ||
    image !== undefined;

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
      onSaved(await api.updateOwnerPage(page, { blocks: cleanBlocks(blocks), alt, imageSize: size, image: prepared }));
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
        aria-label={`${title} image file`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // so the same file can be picked again
          if (!file) return;
          if (image === undefined) setAlt(""); // the old description was of the old image
          setSize(null);
          setImage(file);
        }}
      />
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
              setImage(content.image ? null : undefined);
              setAlt("");
              setSize(null);
            }}
          >
            Remove image
          </Button>
        )}
      </div>
      {shown && (
        <>
          {/* Above the image, so it stays put while the image grows and shrinks */}
          <label className="flex items-center gap-3 text-[15px]">
            <span className="shrink-0">Image size</span>
            <input
              type="range"
              min={IMAGE_SIZE.min}
              max={IMAGE_SIZE.max}
              step={IMAGE_SIZE.step}
              value={percent}
              onChange={(e) => setSize(Number(e.target.value))}
              aria-label="Image size"
              aria-valuetext={`${percent}% of the page width`}
              className="min-w-0 flex-1 accent-accent"
            />
            <span className="w-12 shrink-0 text-right tabular-nums">{percent}%</span>
          </label>
          <img
            src={shown}
            alt=""
            style={sized(size)}
            onLoad={(e) => {
              const column = e.currentTarget.parentElement!.clientWidth;
              const own = Math.min(1, e.currentTarget.naturalWidth / column) * 100;
              setOwnSize(Math.max(IMAGE_SIZE.min, Math.round(own / IMAGE_SIZE.step) * IMAGE_SIZE.step));
            }}
            className="mx-auto h-auto max-w-full"
          />
          <input
            value={alt}
            onChange={(e) => setAlt(e.target.value)}
            maxLength={LIMITS.pageAlt}
            placeholder="Describe this image (alt text)"
            aria-label="Image description"
            className={field}
          />
        </>
      )}
      <RichTextEditor initial={content.blocks} onChange={setBlocks} label={`${title} text`} placeholder="Write something…" />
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
