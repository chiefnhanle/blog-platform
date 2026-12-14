import { useEffect, useRef } from "react";

// ---------------------------------------------------------------- settings

/** How fast the metal flows. */
const SPEED = 0.25;
/** Drawn small and stretched to fit: it's smooth, so it looks the same and costs far less. */
const MAX_PIXELS_ACROSS = 640;
const FRAME_MS = 1000 / 30;
/** How strong the metal's light and dark are: 1 is full contrast, lower is softer. */
const INTENSITY = 0.8;

/**
 * The cursor (or a finger) pulls the metal: gathered in towards it, dragged along as it
 * moves, and let go slowly. Distances are in the shader's q, where the longer side is 3.4.
 */
const PULL = {
  /** How far around the cursor it reaches */
  reach: 0.6,
  /** How much the metal gathers in towards the cursor */
  gather: 0.13,
  /** How much of the cursor's movement the metal follows */
  drag: 0.2,
  /** How far it can be dragged; more than about reach would tear it */
  maxDrag: 0.4,
  /** Seconds it takes to take hold, and for the metal to flow back */
  holdSeconds: 0.5,
  flowBackSeconds: 1.4,
};

/** Slow, soft rings left behind by the cursor as it drags the metal. */
const RIPPLE = {
  strength: 0.18,
  lifeSeconds: 3.2,
  /** Shortest time and distance (px) between rings */
  everyMs: 160,
  everyPx: 18,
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
uniform vec2 cursor; // as in q
uniform vec2 drag; // how far the metal under it has been dragged
uniform float hold; // how strongly it's held, 0 to 1
uniform vec3 ripples[${MAX_RIPPLES}]; // where each started (as in q), and its age in seconds
uniform int rippleCount; // how many of them are in use
out vec4 color;

// Chrome mirrors a bright, slightly blue sky above the horizon and a darker, warmer ground
// below it, with a hard edge between them. DARK, just under the horizon, is as dark as
// the text on it allows (4.5:1 with --color-muted).
const vec3 SKY = vec3(0.735, 0.778, 0.842);
const vec3 HORIZON = vec3(0.895, 0.910, 0.932);
const vec3 DARK = vec3(0.575, 0.612, 0.660);
const vec3 GROUND = vec3(0.735, 0.738, 0.735);

// Each step bends the surface by the one before, which is what makes it look liquid.
// Few and gentle, so it rolls rather than folding into creases.
float height(vec2 p) {
  for (float i = 1.0; i < 4.0; i++) {
    p += 0.52 / i * sin(i * 1.25 * p.yx + time * vec2(0.9, 0.7) + i * vec2(1.7, 4.1));
  }
  return 0.5 * (sin(p.x) + sin(p.y));
}

// Where the metal seen at q was before it was pulled
vec2 unpull(vec2 q) {
  vec2 away = q - cursor;
  float near = exp(-dot(away, away) / float(${PULL.reach * PULL.reach}));
  return q + near * (hold * float(${PULL.gather}) * away - drag);
}

// How the ripples tilt the surface: each is a few waves in a band that spreads out and dies away
vec2 rippleSlope(vec2 q) {
  vec2 slope = vec2(0.0);
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    if (i >= rippleCount) break;
    float age = ripples[i].z;
    vec2 away = q - ripples[i].xy;
    float r = length(away);
    float x = r - 0.42 * age; // distance from the front of the wave
    if (abs(x) > 0.7) continue; // too far from it to show
    float band = exp(-11.0 * x * x) * smoothstep(0.0, 0.08, r);
    float fade = smoothstep(0.0, 0.2, age) * exp(-0.8 * age) * (1.0 - smoothstep(0.6, 1.0, age / float(${RIPPLE.lifeSeconds})));
    slope += fade * band * sin(17.0 * x) * away / max(r, 0.001);
  }
  return float(${RIPPLE.strength}) * slope;
}

void main() {
  vec2 q = 3.4 * gl_FragCoord.xy / max(size.x, size.y);
  vec2 p = unpull(q) + vec2(0.0, 0.15 * time);
  // Measured over a wide step, and steep parts eased off, so every fold is rounded
  const float e = 0.2;
  vec2 slope = vec2(height(p + vec2(e, 0.0)) - height(p - vec2(e, 0.0)), height(p + vec2(0.0, e)) - height(p - vec2(0.0, e))) / (2.0 * e);
  slope /= 1.0 + 0.16 * length(slope);
  slope += rippleSlope(q);
  vec3 normal = normalize(vec3(-slope * 1.45, 1.0));

  // What's reflected, from the ground (0) up to the sky (1). The horizon sits a little below
  // flat, so the calm metal is bright and the swells dip into crisp dark bands, as in chrome
  float up = 0.5 + 0.5 * dot(normal.xy, normalize(vec2(-0.45, 1.0)));
  float h = up - 0.48;
  vec3 sky = mix(HORIZON, SKY, smoothstep(0.0, 0.4, h));
  vec3 ground = mix(DARK, GROUND, smoothstep(0.0, 0.35, -h));
  vec3 metal = mix(ground, sky, smoothstep(-0.03, 0.03, h));

  // A tight, white-hot glint where the surface faces the light, in a softer sheen
  vec3 light = normalize(vec3(-0.35, 0.55, 0.76));
  float facing = max(dot(normal, light), 0.0);
  float glint = 0.6 * pow(facing, 60.0) + 0.18 * pow(facing, 8.0);
  vec3 lit = mix(metal, vec3(0.99), min(glint, 1.0));
  // Toned down: everything drawn a little towards an even, mid silver
  color = vec4(mix(vec3(0.79, 0.81, 0.84), lit, float(${INTENSITY})), 1.0);
}`;

// ---------------------------------------------------------------- component

/**
 * The silver background of every page but the art page: slowly flowing liquid metal
 * that the cursor pulls at and ripples.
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
  const uCursor = gl.getUniformLocation(program, "cursor");
  const uDrag = gl.getUniformLocation(program, "drag");
  const uHold = gl.getUniformLocation(program, "hold");
  const uRipples = gl.getUniformLocation(program, "ripples");
  const uRippleCount = gl.getUniformLocation(program, "rippleCount");

  let held = false; // the cursor is over the page, or a finger is down
  let hold = 0;
  const cursor = { x: 0, y: 0 }; // px
  const metal = { x: 0, y: 0 }; // the metal it took hold of, flowing after it
  let ripples: { x: number; y: number; born: number }[] = []; // px, oldest first
  const places = new Float32Array(MAX_RIPPLES * 3);
  const addRipple = (x: number, y: number) => {
    const now = performance.now();
    const last = ripples.at(-1);
    if (last && (now - last.born < RIPPLE.everyMs || Math.hypot(x - last.x, y - last.y) < RIPPLE.everyPx)) return;
    ripples.push({ x, y, born: now });
  };
  const onPointer = (e: PointerEvent) => {
    cursor.x = e.clientX;
    cursor.y = e.clientY;
    addRipple(cursor.x, cursor.y);
    if (!held && hold < 0.05) Object.assign(metal, cursor); // a fresh hold
    held = true;
  };
  const onRelease = () => {
    held = false;
  };
  const onLift = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") held = false;
  };
  let pulledAt = performance.now();
  const setPull = (now: number) => {
    const dt = Math.min(0.1, (now - pulledAt) / 1000);
    pulledAt = now;
    const flow = 1 - Math.exp(-dt / PULL.flowBackSeconds);
    hold += ((held ? 1 : 0) - hold) * (held ? 1 - Math.exp(-dt / PULL.holdSeconds) : flow);
    metal.x += (cursor.x - metal.x) * flow;
    metal.y += (cursor.y - metal.y) * flow;
    const { clientWidth: w, clientHeight: h } = box;
    const unit = 3.4 / Math.max(w, h, 1); // px to q, which counts up from the bottom left
    const grip = unit * hold * PULL.drag;
    const x = (cursor.x - metal.x) * grip;
    const y = (metal.y - cursor.y) * grip;
    const far = Math.hypot(x, y);
    const ease = far > 0 ? (PULL.maxDrag * Math.tanh(far / PULL.maxDrag)) / far : 0; // harder to drag the further it goes
    gl.uniform2f(uCursor, cursor.x * unit, (h - cursor.y) * unit);
    gl.uniform2f(uDrag, x * ease, y * ease);
    gl.uniform1f(uHold, hold);
    ripples = ripples.filter((r) => now - r.born < RIPPLE.lifeSeconds * 1000).slice(-MAX_RIPPLES);
    ripples.forEach((r, i) => places.set([r.x * unit, (h - r.y) * unit, Math.max(0, now - r.born) / 1000], i * 3));
    gl.uniform3fv(uRipples, places);
    gl.uniform1i(uRippleCount, ripples.length);
  };
  const events: [EventTarget, string, EventListener][] = [
    [window, "pointermove", onPointer as EventListener],
    [window, "pointerdown", onPointer as EventListener],
    [window, "pointerup", onLift as EventListener],
    [window, "pointercancel", onLift as EventListener],
    [window, "blur", onRelease],
    [document.documentElement, "pointerleave", onRelease],
  ];

  // The same clock for every page, so the metal doesn't jump when moving between them
  const draw = () => {
    gl.uniform2f(uSize, canvas.width, canvas.height);
    setPull(performance.now());
    gl.uniform1f(uTime, reduceMotion ? 0 : (performance.now() / 1000) * SPEED);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let frame = 0;
  let last = 0;
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    if (now - last < FRAME_MS - 2) return; // 2ms slack, or a 60Hz screen would drop to 20 a second
    last = now;
    draw();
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
    for (const [target, type, listener] of events) target.removeEventListener(type, listener);
    canvas.remove(); // the still chrome is underneath
  };
  canvas.addEventListener("webglcontextlost", stop); // phones can take the GPU back

  box.append(canvas);
  resize();
  observer.observe(box);
  if (!reduceMotion) {
    frame = requestAnimationFrame(loop);
    for (const [target, type, listener] of events) target.addEventListener(type, listener, { passive: true });
  }

  return () => {
    stop();
    gl.getExtension("WEBGL_lose_context")?.loseContext(); // browsers only allow a few at once
  };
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
