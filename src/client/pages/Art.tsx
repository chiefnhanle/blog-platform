import { useCallback, useEffect, useRef, useState } from "react";
import { LIMITS, type ArtVideo } from "../../shared/types";
import { api } from "../api";
import { videoInfo } from "../components/Composer";
import { SiteNav } from "../components/SiteNav";
import { Icon } from "../components/ui";
import { HomeLink } from "../components/Wordmark";
import { useProfile } from "../profile";
import { PAGE_TITLES } from "../../shared/site";
import { usePageTitle } from "../title";

/** The art page: a looping video in the dark, seen through a circle that follows the cursor or finger. */
export function Art() {
  usePageTitle(PAGE_TITLES.art);
  const { profile } = useProfile();
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [art, setArt] = useState<ArtVideo | null | undefined>(undefined); // undefined = loading
  const [error, setError] = useState<string | null>(null);
  const [needsPlay, setNeedsPlay] = useState(false); // it didn't start by itself
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    api
      .art()
      .then((r) => setArt(r.video))
      .catch((e) => setError((e as Error).message));
  }, []);

  // Black page background, including overscroll, only while this page is up
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("art-page");
    return () => root.classList.remove("art-page");
  }, []);

  // Start by itself, unless the visitor asked for less motion. Browsers can also refuse,
  // e.g. iOS low power mode. There's always a play/pause button: a video that loops forever must
  // be possible to stop (WCAG 2.2.2).
  const play = useCallback(
    () =>
      void video.current?.play().catch((e: DOMException) => {
        if (e.name === "NotAllowedError") setNeedsPlay(true);
      }),
    [],
  );
  const url = art?.url; // not `art`: refetching the same video must not reset the button
  useEffect(() => {
    setNeedsPlay(false);
    if (!url) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setNeedsPlay(true);
    else play();
  }, [url, play]);

  useSpotlight(stage);

  return (
    <div className="art">
      <h1 className="sr-only">Lamb</h1>
      <div ref={stage} className="art-stage">
        {art && (
          <video
            key={art.url}
            ref={video}
            src={art.url}
            poster={art.posterUrl ?? undefined}
            muted
            loop
            playsInline
            disablePictureInPicture
            preload="auto"
            aria-label="Art video"
            onPlay={() => {
              setNeedsPlay(false);
              setPlaying(true);
            }}
            onPause={() => setPlaying(false)}
            onError={() => setError("The video couldn't be played.")}
          />
        )}
        <div className="art-dark" aria-hidden="true" />
      </div>

      <HomeLink className="art-home" />

      {(error || art === null) && (
        <p className="art-message" role={error ? "alert" : undefined}>
          {error ?? "Nothing here yet."}
        </p>
      )}

      <div className="art-controls">
        {art && (
          <button
            type="button"
            onClick={playing ? () => video.current?.pause() : play}
            aria-label={playing ? "Pause video" : "Play video"}
            className="chrome-button"
          >
            <Icon name={playing ? "pause" : "play"} size={16} />
          </button>
        )}
        {profile?.isAdmin && art !== undefined && (
          <OwnerControls
            hasVideo={art !== null}
            onChanged={(v) => {
              setError(null);
              setArt(v);
            }}
          />
        )}
      </div>

      <SiteNav />
    </div>
  );
}

/** Owner only: add, change or remove the video. */
function OwnerControls({ hasVideo, onChanged }: { hasVideo: boolean; onChanged: (v: ArtVideo | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (label: string, work: () => Promise<ArtVideo | null>) => {
    setBusy(label);
    setError(null);
    try {
      onChanged(await work());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const upload = (file: File) =>
    run("Uploading… this can take a minute", async () => {
      if (!file.type.startsWith("video/")) throw new Error("Pick a video file.");
      if (file.size > LIMITS.artVideoBytes) throw new Error("Videos can be up to 500 MB.");
      const url = URL.createObjectURL(file);
      try {
        const { duration, width, height } = await videoInfo(url);
        // Short, small videos are compressed. Cloudflare can't compress the rest, so they're played as they are.
        const compress = file.size <= LIMITS.videoUploadBytes && duration <= LIMITS.videoSeconds + 0.5;
        const { id } = compress
          ? await api.uploadVideo(file, width, height)
          : await api.uploadArtVideo(file, { width, height, poster: await firstFrame(url) }, (f) => setBusy(`Uploading… ${Math.round(f * 100)}%`));
        return (await api.setArtVideo(id)).video;
      } finally {
        URL.revokeObjectURL(url);
      }
    });

  const remove = () => {
    if (!confirm("Remove this video from the art page? The file is deleted.")) return;
    run("Removing…", async () => (await api.removeArtVideo()).video);
  };

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="video/*"
        hidden
        aria-label="Art video file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // so the same file can be picked again
          if (file) upload(file);
        }}
      />
      <button type="button" disabled={!!busy} onClick={() => input.current?.click()} className="chrome-button">
        {hasVideo ? "Change video" : "Add video"}
      </button>
      {hasVideo && (
        <button type="button" disabled={!!busy} onClick={remove} className="chrome-button">
          Remove
        </button>
      )}
      {busy && <span role="status">{busy}</span>}
      {error && <span role="alert">{error}</span>}
    </>
  );
}

/** The video's opening frame as a JPEG, or null if the browser can't make one within 10 seconds. */
function firstFrame(url: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const done = (b: Blob | null) => {
      clearTimeout(timer);
      v.onloadeddata = v.onerror = null;
      v.removeAttribute("src");
      resolve(b);
    };
    const timer = setTimeout(() => done(null), 10_000);
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.onerror = () => done(null);
    v.onloadeddata = () => {
      const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(v.videoWidth * scale);
      canvas.height = Math.round(v.videoHeight * scale);
      canvas.getContext("2d")!.drawImage(v, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(done, "image/jpeg", 0.85);
    };
    v.src = url;
  });
}

/**
 * Moves the circle (CSS --x / --y on the stage) toward the cursor or finger with
 * a slight lag. It starts in the middle and stays where a finger leaves it.
 * Arrow keys move it too.
 */
function useSpotlight(stage: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ease = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 0.2;
    const target = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const at = { ...target };
    let frame = 0;

    const draw = () => {
      at.x += (target.x - at.x) * ease;
      at.y += (target.y - at.y) * ease;
      const settled = Math.hypot(target.x - at.x, target.y - at.y) < 0.5;
      if (settled) Object.assign(at, target);
      el.style.setProperty("--x", `${at.x}px`);
      el.style.setProperty("--y", `${at.y}px`);
      frame = settled ? 0 : requestAnimationFrame(draw);
    };
    const moveTo = (x: number, y: number) => {
      target.x = Math.min(Math.max(x, 0), window.innerWidth);
      target.y = Math.min(Math.max(y, 0), window.innerHeight);
      frame ||= requestAnimationFrame(draw);
    };

    const onPointer = (e: PointerEvent) => moveTo(e.clientX, e.clientY);
    const onKey = (e: KeyboardEvent) => {
      const step = { ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, -60], ArrowDown: [0, 60] }[e.key];
      if (!step) return;
      e.preventDefault();
      moveTo(target.x + step[0], target.y + step[1]);
    };
    const onResize = () => moveTo(target.x, target.y); // keep it on screen

    draw();
    el.addEventListener("pointerdown", onPointer);
    window.addEventListener("pointermove", onPointer);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [stage]);
}
