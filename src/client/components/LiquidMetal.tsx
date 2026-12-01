import { useEffect, useRef } from "react";

// ---------------------------------------------------------------- settings

/** How fast the metal flows. */
const SPEED = 0.45;
/** Drawn small and stretched to fit: it's smooth, so it looks the same and costs far less. */
const MAX_PIXELS_ACROSS = 640;
const FRAME_MS = 1000 / 30;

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
out vec4 color;

const vec3 DARK = vec3(0.561, 0.588, 0.620);
const vec3 MID = vec3(0.735, 0.758, 0.782);
const vec3 LIGHT = vec3(0.890, 0.904, 0.918);

// Each step bends the surface by the one before, which is what makes it look liquid
float height(vec2 p) {
  for (float i = 1.0; i < 5.0; i++) {
    p += 0.55 / i * sin(i * 1.25 * p.yx + time * vec2(0.9, 0.7) + i * vec2(1.7, 4.1));
  }
  return 0.5 * (sin(p.x) + sin(p.y));
}

void main() {
  vec2 p = 3.4 * gl_FragCoord.xy / max(size.x, size.y) + vec2(0.0, 0.15 * time);
  const float e = 0.01;
  float h = height(p);
  vec2 slope = vec2(height(p + vec2(e, 0.0)) - h, height(p + vec2(0.0, e)) - h) / e;
  vec3 normal = normalize(vec3(-slope * 1.5, 1.0));

  // What's reflected, from the ground (0) up to the sky (1): darkest just below the
  // horizon and brightest just above it, as in chrome
  float up = 0.5 + 0.5 * dot(normal.xy, normalize(vec2(-0.45, 1.0)));
  vec3 ground = mix(MID, DARK, smoothstep(0.0, 0.42, up));
  vec3 sky = mix(LIGHT, MID, smoothstep(0.55, 0.82, up));
  vec3 metal = mix(ground, sky, smoothstep(0.36, 0.66, up));

  // Bright glints where the surface faces the light
  float glint = pow(max(dot(normal, normalize(vec3(-0.35, 0.55, 0.76))), 0.0), 18.0);
  color = vec4(mix(metal, vec3(0.985), 0.45 * glint), 1.0);
}`;

// ---------------------------------------------------------------- component

/**
 * The silver background of every page but the art page: slowly flowing liquid metal.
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
  const program = gl && createProgram(gl);
  if (!gl || !program) return () => {};

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); // one triangle over the whole canvas
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const uSize = gl.getUniformLocation(program, "size");
  const uTime = gl.getUniformLocation(program, "time");

  // The same clock for every page, so the metal doesn't jump when moving between them
  const draw = () => {
    gl.uniform2f(uSize, canvas.width, canvas.height);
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
    canvas.remove(); // the still chrome is underneath
  };
  canvas.addEventListener("webglcontextlost", stop); // phones can take the GPU back

  box.append(canvas);
  resize();
  observer.observe(box);
  if (!reduceMotion) frame = requestAnimationFrame(loop);

  return () => {
    stop();
    gl.getExtension("WEBGL_lose_context")?.loseContext(); // browsers only allow a few at once
  };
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
