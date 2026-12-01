import { useEffect, useRef, useState } from "react";
import { cleanBlocks, type Block } from "../../shared/richtext";
import type { OwnerPage, OwnerPageName } from "../../shared/types";
import { api } from "../api";
import { useProfile } from "../profile";
import { DocumentEditor } from "./DocumentEditor";
import { RichText } from "./RichText";
import { SilverTitle } from "./SilverTitle";
import { Button, Spinner } from "./ui";

/** A page's heading, then the owner's text and images, which the owner edits in place. */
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
          <Button onClick={() => setEditing(true)}>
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
      ) : content.blocks.length > 0 ? (
        <RichText blocks={content.blocks} />
      ) : (
        empty && <p className="p-10 text-center text-muted">{empty}</p>
      )}
    </>
  );
}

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
  const [blocks, setBlocks] = useState<Block[]>(content.blocks);
  const files = useRef(new Map<string, Blob>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = JSON.stringify(cleanBlocks(blocks)) !== JSON.stringify(content.blocks);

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
      onSaved(await api.updateOwnerPage(page, cleanBlocks(blocks), files.current));
    } catch (err) {
      setError((err as Error).message); // edits stay in the form
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-4">
      <DocumentEditor
        initial={content.blocks}
        files={files.current}
        onChange={setBlocks}
        onError={setError}
        label={`${title} text`}
        placeholder="Write something…"
      />
      <p className="text-[14px] text-muted">Drag an image to move it, or a corner to resize it. Drop it to the left or right to put text beside it.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
         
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
