import { Hono } from "hono";
import api from "./api";
import type { Env } from "./env";

// Only /api/* and /media/* reach this Worker (see run_worker_first in
// wrangler.jsonc); everything else is the React app, served as static assets.
const app = new Hono<{ Bindings: Env }>();

app.route("/api", api);

// Photos from R2, cached hard: keys are random UUIDs and never reused.
app.get("/media/*", async (c) => {
  const key = c.req.path.slice("/media/".length);
  const obj = await c.env.MEDIA.get(key);
  if (!obj) return c.notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  return new Response(obj.body, { headers });
});

app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
