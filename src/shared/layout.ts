// How a post's tile looks in the gallery: its frame (shape) and its size
// relative to the other tiles. Shared by the Worker (validation) and the app.

export const FRAMES = ["original", "square", "portrait", "landscape", "oval", "circle"] as const;
export type Frame = (typeof FRAMES)[number];

export const FRAME_LABELS: Record<Frame, string> = {
  original: "Original",
  square: "Square",
  portrait: "Portrait",
  landscape: "Landscape",
  oval: "Oval",
  circle: "Circle",
};

export interface PostLayout {
  frame: Frame;
  /** Relative size: 1 is a normal tile, 2 is twice as big, 0.5 half */
  size: number;
}

export const SIZE = { min: 0.5, max: 3, step: 0.25 } as const;
export const DEFAULT_LAYOUT: PostLayout = { frame: "original", size: 1 };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Round to the size step and keep it in range. */
export function cleanSize(n: number): number {
  return clamp(Math.round(n / SIZE.step) * SIZE.step, SIZE.min, SIZE.max);
}

/** Whatever came in (JSON from the DB or a request), as a valid layout. */
export function cleanLayout(x: unknown): PostLayout {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const frame = FRAMES.includes(o.frame as Frame) ? (o.frame as Frame) : DEFAULT_LAYOUT.frame;
  const size = typeof o.size === "number" && Number.isFinite(o.size) ? cleanSize(o.size) : DEFAULT_LAYOUT.size;
  return { frame, size };
}

/**
 * Width / height of a tile. "original" follows the cover image, kept between
 * a tall 1:2 and a wide 2:1 so one odd photo can't wreck a row. An oval is a
 * portrait ellipse; a circle is a round square.
 */
export function frameAspect(frame: Frame, cover: { width: number | null; height: number | null } | undefined): number {
  switch (frame) {
    case "square":
    case "circle":
      return 1;
    case "portrait":
    case "oval":
      return 4 / 5;
    case "landscape":
      return 3 / 2;
    case "original": {
      const a = cover?.width && cover.height ? cover.width / cover.height : 1;
      return clamp(a, 0.5, 2);
    }
  }
}
