import { type MouseEventHandler, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import type { Post } from "../../shared/types";
import { api } from "../api";

// ---------------------------------------------------------------- settings

/** The image flicker inside "Echo of". */
export const FLICKER = {
  /** Time each image stays up. Never below 1000ms: faster flashing over a large area can trigger seizures. */
  intervalMs: 1500,
  /** Same seed, same order of images. */
  seed: 2026,
};

// ---------------------------------------------------------------- lettering

/** "Echo of Lamb" as on the landing page: gallery photos flickering inside "Echo of", and "Lamb" in silver. */
export function useWordmark() {
  const images = useGalleryImages();
  const current = useFlicker(images);
  const lamb = useRef<HTMLSpanElement>(null);
  const em = useFontSize(lamb);

  return {
    echo: (
      <span
        className={current ? "splash-echo-text splash-echo-mask" : "splash-echo-text"}
        style={current ? { backgroundImage: `url("${current}")` } : undefined}
      >
        Echo of
      </span>
    ),
    lamb: (
      <span ref={lamb} className="splash-lamb" data-text="Lamb">
        <span className="splash-lamb-face">Lamb</span>
      </span>
    ),
    /** Must be on the page too: the filters the letters use, and the preloaded images */
    support: (
      <>
        <ReliefFilter id="lamb-relief" em={em} />
        <BulgeFilter id="echo-bulge" em={em} bend={0.035} />
        {/* Preload every image so a cut never lands on a blank frame */}
        <div hidden aria-hidden="true">
          {images.map((src) => (
            <img key={src} src={src} alt="" onLoad={() => markLoaded(src, true)} onError={() => markLoaded(src, false)} />
          ))}
        </div>
      </>
    ),
  };
}

/** The wordmark as one small link back to the landing page. */
export function HomeLink({ className = "", onClick }: { className?: string; onClick?: MouseEventHandler }) {
  const { echo, lamb, support } = useWordmark();
  return (
    <>
      <Link to="/" title="Home page" aria-label="Echo of Lamb" onClick={onClick} className={`home-link ${className}`}>
        {echo}
        {lamb}
      </Link>
      {support}
    </>
  );
}

// ---------------------------------------------------------------- bulging letters

/** Font size of an element in px, kept up to date as the window resizes. */
export function useFontSize(ref: RefObject<HTMLElement | null>): number {
  const [size, setSize] = useState(144);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize(parseFloat(getComputedStyle(el).fontSize));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/**
 * Swells the letters it's applied to (see styles.css) into rounded, inflated forms, lit from the top left. Blurring the letters gives a height map that slopes
 * in from every edge; the lighting shades that. Nothing is offset or extruded.
 * Sizes are in px, so they're worked out from the font size.
 *
 * `bend` (in em) also bends the picture inside the letters around the curve, like
 * looking through a bead of glass. The letters' own outline is never moved.
 */
export function BulgeFilter({ id, em, bend = 0 }: { id: string; em: number; bend?: number }) {
  const light = <feDistantLight azimuth={245} elevation={60} />;
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
      <filter id={id} x="-10%" y="-15%" width="120%" height="130%" colorInterpolationFilters="sRGB">
        <feGaussianBlur in="SourceAlpha" stdDeviation={em * 0.03} result="height" />
        {bend > 0 && bendPicture(em, bend)}
        <feDiffuseLighting in="height" surfaceScale={em * 0.018} diffuseConstant={1.15} lightingColor="#fff">
          {light}
        </feDiffuseLighting>
        {/* Smooths the grain the 8-bit height map leaves in the light */}
        <feGaussianBlur stdDeviation={em * 0.006} edgeMode="duplicate" result="shade" />
        <feSpecularLighting
          in="height"
          surfaceScale={em * 0.018}
          specularConstant={0.2}
          specularExponent={45}
          lightingColor="#fff"
        >
          {light}
        </feSpecularLighting>
        <feGaussianBlur stdDeviation={em * 0.006} result="gloss" />
        {/* k2 is ambient light: it keeps the far edges grey, so they don't read as a cast side */}
        <feComposite in={bend > 0 ? "bent" : "SourceGraphic"} in2="shade" operator="arithmetic" k1={0.7} k2={0.36} result="shaded" />
        <feComposite in="gloss" in2="shaded" operator="over" />
        {/* Nothing outside the letters: no shadow on the page */}
        <feComposite in2="SourceAlpha" operator="in" />
      </filter>
    </svg>
  );
}

/** The light a flat surface catches from a lamp this high, in degrees */
const LAMP = 50;
const FLAT = Math.sin((LAMP * Math.PI) / 180);

/**
 * Letters pressed up out of whatever is behind them (.splash-lamb in styles.css). They stay see-through:
 * this draws the light on their raised edges and the shade on the far ones and, so they can be read
 * by people with low vision, a firm dark rim just inside each letter and a soft shadow just outside
 * it. The rim is what's read against the moving metal, so it's dark and nearly solid (#1d2025):
 * well over 4.5:1 against even the darkest the metal gets. The middle of each letter is left
 * clear, so the metal still shows through.
 */
export function ReliefFilter({ id, em }: { id: string; em: number }) {
  // Edges are in proportion to the letters, but never too thin to see
  const edge = Math.max(0.6, em * 0.015);
  // The rim: in proportion to the letters, and never under 1.5px, so small text keeps it
  const rim = Math.max(1.5, em * 0.03);
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
      <filter id={id} x="-10%" y="-15%" width="125%" height="140%" colorInterpolationFilters="sRGB">
        <feGaussianBlur in="SourceAlpha" stdDeviation={edge} result="height" />
        <feDiffuseLighting in="height" surfaceScale={edge * 2.6} diffuseConstant={1} lightingColor="#fff">
          <feDistantLight azimuth={235} elevation={LAMP} />
        </feDiffuseLighting>
        <feGaussianBlur stdDeviation={edge * 0.25} edgeMode="duplicate" result="lit" />
        {/* Brighter than flat becomes see-through white; darker, see-through dark grey */}
        <feColorMatrix in="lit" values={`0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  2.4 0 0 0 ${-2.4 * FLAT}`} result="light" />
        <feColorMatrix in="lit" values={`0 0 0 0 0.2  0 0 0 0 0.22  0 0 0 0 0.25  -0.8 0 0 0 ${0.8 * FLAT}`} result="shade" />
        {/* The rim: the letters, less themselves shrunk by `rim`, softened a touch on the inside */}
        <feMorphology in="SourceAlpha" operator="erode" radius={rim} result="core" />
        <feGaussianBlur in="core" stdDeviation={Math.min(0.35, rim * 0.2)} result="inside" />
        <feFlood floodColor="#1d2025" floodOpacity={0.94} />
        <feComposite in2="SourceAlpha" operator="in" />
        <feComposite in2="inside" operator="out" result="line" />
        <feMerge>
          <feMergeNode in="shade" />
          <feMergeNode in="light" />
          <feMergeNode in="line" />
        </feMerge>
        <feComposite in2="SourceAlpha" operator="in" result="relief" />
        {/* The shadow: soft and dark, falling down and to the right, away from the light, outside the letters only */}
        <feGaussianBlur in="SourceAlpha" stdDeviation={rim * 0.9} />
        <feOffset dx={rim * 0.5} dy={rim * 0.8} />
        <feColorMatrix values="0 0 0 0 0.11  0 0 0 0 0.12  0 0 0 0 0.14  0 0 0 0.55 0" />
        <feComposite in2="SourceAlpha" operator="out" result="shadow" />
        <feMerge>
          <feMergeNode in="shadow" />
          <feMergeNode in="relief" />
        </feMerge>
      </filter>
    </svg>
  );
}

/**
 * Filter steps that bend SourceGraphic into "bent". The slope of "height" across (red)
 * and down (green) says which way to look: always in from the edge, so no see-through
 * pixels are pulled in. Each slope is 0.5 + (one side - other side) / 2, taken by adding
 * the height to its own negative, shifted.
 */
function bendPicture(em: number, bend: number) {
  const d = em * 0.015;
  const slope = (name: string, dx: number, dy: number, keep: string) => (
    <>
      <feColorMatrix in="height" values="0 0 0 1 0  0 0 0 1 0  0 0 0 1 0  0 0 0 0 1" result="up" />
      <feColorMatrix in="height" values="0 0 0 -1 1  0 0 0 -1 1  0 0 0 -1 1  0 0 0 0 1" result="down" />
      <feOffset in="up" dx={-dx} dy={-dy} result="up-moved" />
      <feOffset in="down" dx={dx} dy={dy} result="down-moved" />
      <feComposite in="up-moved" in2="down-moved" operator="arithmetic" k2={0.5} k3={0.5} />
      <feColorMatrix values={keep} result={name} />
    </>
  );
  return (
    <>
      {slope("slope-x", d, 0, "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0 1")}
      {slope("slope-y", 0, d, "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 0 1")}
      <feComposite in="slope-x" in2="slope-y" operator="arithmetic" k2={1} k3={1} result="slope" />
      <feDisplacementMap
        in="SourceGraphic"
        in2="slope"
        scale={em * bend}
        xChannelSelector="R"
        yChannelSelector="G"
        result="bent"
      />
    </>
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
