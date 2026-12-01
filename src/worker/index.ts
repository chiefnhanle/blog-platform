import { Hono } from "hono";
import api from "./api";
import type { Env } from "./env";

// Only /api/* and /media/* reach this Worker (see run_worker_first in
// wrangler.jsonc); everything else is the React app, served as static assets.
const app = new Hono<{ Bindings: Env }>();

app.route("/api", api);

// Photos and videos from R2, cached hard: keys are random UUIDs and never reused.
// Range requests are answered with 206, which browsers need to play and seek video.
app.get("/media/*", async (c) => {
  const key = c.req.path.slice("/media/".length);
  const range = c.req.header("range");
  const obj = await c.env.MEDIA.get(key, range ? { range: c.req.raw.headers } : undefined);
  if (!obj) return c.notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  headers.set("accept-ranges", "bytes");
  headers.set("x-content-type-options", "nosniff"); // visitors can upload pictures too
  const r = obj.range as { offset?: number; length?: number; suffix?: number } | undefined;
  if (range && r) {
    const offset = r.suffix !== undefined ? obj.size - r.suffix : (r.offset ?? 0);
    const length = r.suffix !== undefined ? r.suffix : (r.length ?? obj.size - offset);
    headers.set("content-range", `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    headers.set("content-length", String(length));
    return new Response(obj.body, { status: 206, headers });
  }
  headers.set("content-length", String(obj.size));
  return new Response(obj.body, { headers });
});

app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
