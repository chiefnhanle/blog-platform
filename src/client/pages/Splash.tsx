import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import type { Post } from "../../shared/types";
import { api } from "../api";

// ---------------------------------------------------------------- settings

/** The image flicker inside "Echo of". */
export const FLICKER = {
  /** Time each image stays up. Never below 1000ms: faster flashing over a large area can trigger seizures. */
  intervalMs: 1000,
  /** Same seed, same order of images. */
  seed: 2026,
};

/** Footer links. Swap in the real destinations. */
const FOOTER_LINKS = [
  { label: "About", href: "#about" },
  { label: "Contact", href: "#contact" },
  { label: "Shop ↗", href: "#shop", external: true },
];

const GALLERY_URL = "/gallery";
const ART_URL = "/art";

// ---------------------------------------------------------------- page

/** The landing page: "Echo of Lamb" filling the screen, gallery photos flickering inside "Echo of". */
export function Splash() {
  const images = useGalleryImages();
  const current = useFlicker(images);

  // Silver page background, including overscroll, only while this page is up
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("splash-page");
    const title = document.title;
    document.title = "Echo of Lamb";
    return () => {
      root.classList.remove("splash-page");
      document.title = title;
    };
  }, []);

  return (
    <div className="splash">
      <div className="splash-metal" aria-hidden="true" />
      <main className="splash-main">
        <h1 className="splash-headline">
          <Link to={GALLERY_URL} className="splash-echo" aria-label="Echo of: open the gallery">
            <span className="splash-echo-glow">
              <span
                className={current ? "splash-echo-mask" : undefined}
                style={current ? { backgroundImage: `url("${current}")` } : undefined}
              >
                Echo of
              </span>
            </span>
          </Link>
          <Link to={ART_URL} className="splash-echo" aria-label="Lamb: open the art page">
            <span className="splash-echo-glow">
              <span className="splash-lamb" data-text="Lamb">
                <span className="splash-lamb-face">Lamb</span>
              </span>
            </span>
          </Link>
        </h1>
      </main>

      <nav className="splash-nav" aria-label="Site">
        {FOOTER_LINKS.map((l) => (
          <a key={l.label} href={l.href} {...(l.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
            {l.label}
          </a>
        ))}
      </nav>

      {/* Preload every image so a cut never lands on a blank frame */}
      <div hidden aria-hidden="true">
        {images.map((src) => (
          <img key={src} src={src} alt="" onLoad={() => markLoaded(src, true)} onError={() => markLoaded(src, false)} />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- data

/**
 * Cover image of each photo or video post, read from the same /api/posts the
 * gallery loads first. Videos use their poster frame; text-only and PDF posts are skipped.
 */
function useGalleryImages(): string[] {
  const [posts, setPosts] = useState<Post[]>([]);
  useEffect(() => {
    api
      .posts()
      .then((page) => setPosts(page.posts))
      .catch(console.error);
  }, []);
  return useMemo(() => {
    const urls = posts.flatMap((p) => {
      const cover = p.media[0];
      if (!cover) return [];
      if (cover.kind === "photo") return [cover.url];
      if (cover.kind === "video" && cover.posterUrl) return [cover.posterUrl];
      return [];
    });
    return [...new Set(urls)];
  }, [posts]);
}

// Which preloaded images are ready (true) or broken (false). Module-level so it survives remounts.
const loadState = new Map<string, boolean>();
const listeners = new Set<() => void>();
function markLoaded(src: string, ok: boolean) {
  loadState.set(src, ok);
  listeners.forEach((l) => l());
}

/** mulberry32: a tiny seeded PRNG returning floats in [0, 1). */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The image showing right now. A seeded PRNG picks the order (never the same
 * image twice in a row); each tick is a hard cut. If the next image hasn't
 * finished loading the current one holds, so the order never changes and no
 * frame is blank.
 */
function useFlicker(images: string[]): string | null {
  const [current, setCurrent] = useState<string | null>(null);
  const state = useRef<{ shown: number; next: number; draw: (prev: number) => number } | null>(null);

  useEffect(() => {
    setCurrent(null);
    const n = images.length;
    if (n === 0) return;

    const rand = mulberry32(FLICKER.seed);
    const draw = (prev: number) => {
      if (n === 1) return 0;
      if (prev < 0) return Math.floor(rand() * n);
      const j = Math.floor(rand() * (n - 1)); // any index but prev
      return j >= prev ? j + 1 : j;
    };
    state.current = { shown: -1, next: draw(-1), draw };

    const advance = () => {
      const s = state.current!;
      // Skip images that failed to load (don't wait on them forever)
      for (let tries = 0; loadState.get(images[s.next]) === false && tries < n * 4; tries++) s.next = s.draw(s.shown);
      if (loadState.get(images[s.next]) !== true) return; // still loading: hold this frame
      s.shown = s.next;
      s.next = s.draw(s.shown);
      setCurrent(images[s.shown]);
    };

    // Show the first image as soon as it's ready, then cut on the interval
    const onLoad = () => state.current!.shown < 0 && advance();
    listeners.add(onLoad);
    onLoad();

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = reduceMotion ? 0 : window.setInterval(advance, Math.max(1000, FLICKER.intervalMs));
    return () => {
      listeners.delete(onLoad);
      clearInterval(timer);
    };
  }, [images]);

  return current;
}
