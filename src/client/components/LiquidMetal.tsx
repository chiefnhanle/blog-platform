import { useEffect, useRef } from "react";

// ---------------------------------------------------------------- settings

/** How fast the metal flows. */
const SPEED = 0.36;
/** Drawn small and stretched to fit: it's smooth, so it looks the same and costs far less. */
const MAX_PIXELS_ACROSS = 640;
const FRAME_MS = 1000 / 30;

/** Silver letters go light and dark with the metal behind them (toneLettering). */
const TONE = {
  /** How bright the metal is (0-255) where the letters are darkest and lightest */
  from: 150,
  to: 228,
  /** How strongly they're darkened and lightened, at most. Lightening is less, to keep them readable. */
  dark: 0.6,
  light: 0.22,
  /** Places across each word where the metal is read */
  stops: 9,
};

/** Rings that spread from the cursor (or a finger) as it moves, and slowly while it rests. */
const RIPPLE = {
  strength: 0.15,
  lifeSeconds: 2.6,
  /** Shortest time and distance (px) between rings as the cursor moves */
  everyMs: 110,
  everyPx: 14,
  /** Time between the softer rings under a resting cursor */
  restMs: 1100,
  restStrength: 0.06,
};
/** Enough that a ring has faded before its slot is needed again */
const MAX_RIPPLES = Math.ceil((RIPPLE.lifeSeconds * 1000) / RIPPLE.everyMs) + 1;

// ---------------------------------------------------------------- shader

const VERTEX = `#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }`;

/**
 * A rippling surface (height) lit like polished metal: its slope picks what it reflects.
 * DARK is as dark as the text on it allows (4.5:1 with --color-muted).
 */
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size;
uniform float time;
uniform vec3 ripples[${MAX_RIPPLES}]; // where it started (as in q), and its age in seconds
uniform float strengths[${MAX_RIPPLES}];
uniform int rippleCount; // how many of them are in use
out vec4 color;

const vec3 DARK = vec3(0.615, 0.641, 0.671);
const vec3 MID = vec3(0.735, 0.758, 0.782);
const vec3 LIGHT = vec3(0.890, 0.904, 0.918);

// Each step bends the surface by the one before, which is what makes it look liquid
float height(vec2 p) {
  for (float i = 1.0; i < 5.0; i++) {
    p += 0.48 / i * sin(i * 1.25 * p.yx + time * vec2(0.9, 0.7) + i * vec2(1.7, 4.1));
  }
  return 0.5 * (sin(p.x) + sin(p.y));
}

// How the ripples tilt the surface: each is a few waves in a band that spreads out and dies away
vec2 rippleSlope(vec2 q) {
  vec2 slope = vec2(0.0);
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    if (i >= rippleCount) break;
    float age = ripples[i].z;
    vec2 away = q - ripples[i].xy;
    float r = length(away);
    float x = r - 0.62 * age; // distance from the front of the wave
    if (abs(x) > 0.7) continue; // too far from it to show
    float band = exp(-14.0 * x * x) * smoothstep(0.0, 0.06, r);
    float fade = smoothstep(0.0, 0.1, age) * exp(-1.1 * age) * (1.0 - smoothstep(0.6, 1.0, age / float(${RIPPLE.lifeSeconds})));
    slope += strengths[i] * fade * band * sin(22.0 * x) * away / max(r, 0.001);
  }
  return slope;
}

void main() {
  vec2 q = 3.4 * gl_FragCoord.xy / max(size.x, size.y);
  vec2 p = q + vec2(0.0, 0.15 * time);
  // Measured over a wide step, and steep parts eased off, so folds round over instead of creasing
  const float e = 0.1;
  vec2 slope = vec2(height(p + vec2(e, 0.0)) - height(p - vec2(e, 0.0)), height(p + vec2(0.0, e)) - height(p - vec2(0.0, e))) / (2.0 * e);
  slope /= 1.0 + 0.22 * length(slope);
  slope += rippleSlope(q);
  vec3 normal = normalize(vec3(-slope * 1.5, 1.0));

  // What's reflected, from the ground (0) up to the sky (1): darkest just below the
  // horizon and brightest just above it, as in chrome
  float up = 0.5 + 0.5 * dot(normal.xy, normalize(vec2(-0.45, 1.0)));
  vec3 ground = mix(MID, DARK, smoothstep(0.0, 0.42, up));
  vec3 sky = mix(LIGHT, MID, smoothstep(0.55, 0.82, up));
  vec3 metal = mix(ground, sky, smoothstep(0.32, 0.7, up));

  // Bright glints where the surface faces the light
  float glint = pow(max(dot(normal, normalize(vec3(-0.35, 0.55, 0.76))), 0.0), 18.0);
  color = vec4(mix(metal, vec3(0.985), 0.45 * glint), 1.0);
}`;

// ---------------------------------------------------------------- component

/**
 * The silver background of every page but the art page: slowly flowing liquid metal
 * that ripples where the cursor is.
 * Where it can't be drawn (no GPU), .splash-metal's own still chrome shows instead.
 */
export function LiquidMetal() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => startMetal(ref.current!), []);
  return <div ref={ref} className="splash-metal" aria-hidden="true" />;
}

/** Draws the metal in `box` until the returned function is called. */
function startMetal(box: HTMLElement): () => void {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: "low-power",
    failIfMajorPerformanceCaveat: true, // no GPU: drawing this on the CPU would be slow
  });
  if (!gl || isSoftware(gl)) return () => {};
  const program = createProgram(gl);
  if (!program) return () => {};

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); // one triangle over the whole canvas
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const uSize = gl.getUniformLocation(program, "size");
  const uTime = gl.getUniformLocation(program, "time");
  const uRipples = gl.getUniformLocation(program, "ripples");
  const uStrengths = gl.getUniformLocation(program, "strengths");
  const uRippleCount = gl.getUniformLocation(program, "rippleCount");

  // Slots are reused in turn. Anything older than a ripple's life counts as none.
  const ripples = Array.from({ length: MAX_RIPPLES }, () => ({ x: 0, y: 0, born: -Infinity, strength: 0 }));
  const places = new Float32Array(MAX_RIPPLES * 3);
  const strengths = new Float32Array(MAX_RIPPLES);
  let slot = 0;
  let latest = { x: -Infinity, y: -Infinity, at: -Infinity }; // the last ripple
  let resting: { x: number; y: number } | null = null; // where a mouse is, while it's over the page
  const ripple = (x: number, y: number, strength: number, now: number) => {
    ripples[slot] = { x, y, born: now, strength };
    slot = (slot + 1) % MAX_RIPPLES;
    latest = { x, y, at: now };
  };
  const onPointer = (e: PointerEvent) => {
    const now = performance.now();
    resting = e.pointerType === "mouse" ? { x: e.clientX, y: e.clientY } : null;
    const near = Math.hypot(e.clientX - latest.x, e.clientY - latest.y) < RIPPLE.everyPx;
    if (now - latest.at < RIPPLE.everyMs || (near && e.type === "pointermove")) return;
    ripple(e.clientX, e.clientY, RIPPLE.strength, now);
  };
  const onLeave = () => {
    resting = null;
  };
  const setRipples = (now: number) => {
    if (resting && now - latest.at > RIPPLE.restMs) ripple(resting.x, resting.y, RIPPLE.restStrength, now);
    const { clientWidth: w, clientHeight: h } = box;
    const unit = 3.4 / Math.max(w, h, 1); // px to the shader's q, which counts up from the bottom left
    let count = 0;
    for (const r of ripples) {
      const age = Math.max(0, (now - r.born) / 1000);
      if (age >= RIPPLE.lifeSeconds) continue;
      strengths[count] = r.strength;
      places.set([r.x * unit, (h - r.y) * unit, age], count * 3);
      count++;
    }
    gl.uniform3fv(uRipples, places);
    gl.uniform1fv(uStrengths, strengths);
    gl.uniform1i(uRippleCount, count);
  };

  // The same clock for every page, so the metal doesn't jump when moving between them
  const draw = () => {
    gl.uniform2f(uSize, canvas.width, canvas.height);
    setRipples(performance.now());
    gl.uniform1f(uTime, reduceMotion ? 0 : (performance.now() / 1000) * SPEED);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let frame = 0;
  let last = 0;
  const readMetal = createReader(gl);
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    if (now - last < FRAME_MS - 2) return; // 2ms slack, or a 60Hz screen would drop to 20 a second
    last = now;
    draw();
    const pixels = readMetal();
    if (pixels) toneLettering(pixels, box);
  };

  const resize = () => {
    const scale = Math.min(1, MAX_PIXELS_ACROSS / Math.max(box.clientWidth, box.clientHeight, 1));
    canvas.width = Math.max(1, Math.round(box.clientWidth * scale));
    canvas.height = Math.max(1, Math.round(box.clientHeight * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
    draw(); // resizing clears the canvas
  };
  const observer = new ResizeObserver(resize);

  const stop = () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    window.removeEventListener("pointermove", onPointer);
    window.removeEventListener("pointerdown", onPointer);
    window.removeEventListener("blur", onLeave);
    document.documentElement.removeEventListener("pointerleave", onLeave);
    canvas.remove(); // the still chrome is underneath
    document.documentElement.classList.remove("metal-flowing");
  };
  canvas.addEventListener("webglcontextlost", stop); // phones can take the GPU back

  box.append(canvas);
  resize();
  observer.observe(box);
  if (!reduceMotion) {
    document.documentElement.classList.add("metal-flowing");
    frame = requestAnimationFrame(loop);
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("pointerdown", onPointer, { passive: true });
    window.addEventListener("blur", onLeave);
    document.documentElement.addEventListener("pointerleave", onLeave);
  }

  return () => {
    stop();
    gl.getExtension("WEBGL_lose_context")?.loseContext(); // browsers only allow a few at once
  };
}

interface Pixels {
  width: number;
  height: number;
  /** RGBA, rows from the bottom up */
  data: Uint8Array;
}

/**
 * Reads the metal back without holding up the page: each call starts copying the frame
 * just drawn, and a later call returns it once the GPU is done. Null until then.
 */
function createReader(gl: WebGL2RenderingContext): () => Pixels | null {
  const buffer = gl.createBuffer();
  let pixels: Pixels = { width: 0, height: 0, data: new Uint8Array() };
  let copied: WebGLSync | null = null;
  return () => {
    let ready: Pixels | null = null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    if (copied && gl.getSyncParameter(copied, gl.SYNC_STATUS) === gl.SIGNALED) {
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels.data);
      ready = pixels;
      gl.deleteSync(copied);
      copied = null;
    } else if (!copied) {
      const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
      if (width !== pixels.width || height !== pixels.height) pixels = { width, height, data: new Uint8Array(width * height * 4) };
      gl.bufferData(gl.PIXEL_PACK_BUFFER, pixels.data.length, gl.STREAM_READ);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      copied = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return ready;
  };
}

/** Gives every silver word on screen the light and dark of the metal behind it, as --tone (styles.css). */
function toneLettering({ width, height, data }: Pixels, box: HTMLElement) {
  const clamp = (n: number, max: number) => Math.min(max, Math.max(0, Math.round(n)));
  // All measured before any is changed, so the page is only laid out once
  const words = Array.from(document.querySelectorAll<HTMLElement>(".splash-lamb-face"), (el) => ({ el, rect: el.getBoundingClientRect() }));
  for (const { el, rect } of words) {
    if (rect.bottom < 0 || rect.top > box.clientHeight) continue;
    const y = clamp((1 - (rect.top + rect.bottom) / 2 / box.clientHeight) * height, height - 1);
    const colors = Array.from({ length: TONE.stops }, (_, i) => {
      const x = clamp(((rect.left + (i / (TONE.stops - 1)) * rect.width) / box.clientWidth) * width, width - 1);
      return toneColor(data[(y * width + x) * 4 + 1]); // it's grey: green is as good as any
    });
    el.style.setProperty("--tone", `linear-gradient(90deg, ${colors.join(", ")})`);
  }
}

/** The see-through black or white to lay over letters on metal this bright. */
function toneColor(brightness: number): string {
  const t = Math.min(1, Math.max(0, (brightness - TONE.from) / (TONE.to - TONE.from))) * 2 - 1; // -1 dark to 1 light
  return t < 0 ? `rgb(18 22 28 / ${(-t * TONE.dark).toFixed(3)})` : `rgb(255 255 255 / ${(t * TONE.light).toFixed(3)})`;
}

/** True if it's drawn on the CPU, which failIfMajorPerformanceCaveat doesn't always catch. */
function isSoftware(gl: WebGL2RenderingContext): boolean {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}
