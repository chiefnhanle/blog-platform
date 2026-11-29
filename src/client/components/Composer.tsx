import { useEffect, useRef, useState } from "react";
import { LIMITS, type Post, type Profile } from "../../shared/types";
import { api, prepareImage } from "../api";
import { Avatar, Button, Icon } from "./ui";

interface Draft {
  key: string;
  file: File;
  preview: string;
  alt: string;
}

export function Composer({ profile, onPosted }: { profile: Profile; onPosted: (post: Post) => void }) {
  const [text, setText] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => drafts.forEach((d) => URL.revokeObjectURL(d.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = textarea.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [text]);

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const next = Array.from(files)
      .filter((f) => f.type.startsWith("image/"))
      .slice(0, LIMITS.mediaPerPost - drafts.length)
      .map((file) => ({ key: crypto.randomUUID(), file, preview: URL.createObjectURL(file), alt: "" }));
    setDrafts((d) => [...d, ...next]);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const media = [];
      for (const d of drafts) {
        const { blob, width, height } = await prepareImage(d.file);
        const { id } = await api.uploadMedia(blob, width, height);
        media.push({ id, alt: d.alt });
      }
      const post = await api.createPost(text, media);
      drafts.forEach((d) => URL.revokeObjectURL(d.preview));
      setText("");
      setDrafts([]);
      onPosted(post);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remaining = LIMITS.postContent - text.length;
  const canPost = !busy && remaining >= 0 && (text.trim().length > 0 || drafts.length > 0);

  return (
    <div
      className="flex gap-3 rounded-xl border border-line bg-card p-4"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        addFiles(e.dataTransfer.files);
      }}
    >
      <div className="hidden sm:block">
        <Avatar src={profile.avatarUrl} name={profile.displayName} />
      </div>
      <div className="min-w-0 flex-1">
        <textarea
          ref={textarea}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => addFiles(e.clipboardData.files)}
          placeholder="Share a photo…"
          rows={3}
          autoFocus
          className="w-full resize-none bg-transparent py-1 text-lg outline-none sm:py-2 sm:text-xl placeholder:text-muted"
        />
        {drafts.length > 0 && (
          <div className={`mt-2 grid gap-2 ${drafts.length > 1 ? "grid-cols-2" : ""}`}>
            {drafts.map((d) => (
              <div key={d.key} className="overflow-hidden rounded-xl border border-line">
                <div className="relative">
                  <img src={d.preview} alt="" className="max-h-72 w-full object-cover" />
                  <button
                    onClick={() => setDrafts((all) => all.filter((x) => x.key !== d.key))}
                    className="absolute top-2 left-2 rounded-full bg-black/70 p-1.5 text-white hover:bg-black/90"
                    aria-label="Remove image"
                  >
                    <Icon name="close" size={16} />
                  </button>
                </div>
                <input
                  value={d.alt}
                  onChange={(e) => setDrafts((all) => all.map((x) => (x.key === d.key ? { ...x, alt: e.target.value } : x)))}
                  placeholder="Describe this image (alt text)"
                  maxLength={1500}
                  className="w-full border-t border-line bg-transparent px-3 py-2 text-base outline-none sm:text-[14px]"
                />
              </div>
            ))}
          </div>
        )}
        {error && <p className="mt-2 text-[14px] text-red-500">{error}</p>}
        <div className="mt-2 flex items-center border-t border-line pt-2">
          <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => (addFiles(e.target.files), (e.target.value = ""))} />
          <button
            onClick={() => fileInput.current?.click()}
            disabled={drafts.length >= LIMITS.mediaPerPost}
            className="rounded-full p-2 text-link hover:bg-line disabled:opacity-40"
            aria-label="Add photos"
            title={`Add photos (up to ${LIMITS.mediaPerPost})`}
          >
            <Icon name="image" size={20} />
          </button>
          <div className="ml-auto flex items-center gap-3">
            {text.length > LIMITS.postContent - 200 && (
              <span className={`text-[13px] ${remaining < 0 ? "text-red-500" : "text-muted"}`}>{remaining}</span>
            )}
            <Button onClick={submit} disabled={!canPost}>
              {busy ? "Posting…" : "Post"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
