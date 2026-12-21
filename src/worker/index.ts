import { Hono } from "hono";
import api from "./api";
import type { Env } from "./env";
import { renderPage, robotsTxt, sitemapXml } from "./seo";

// Everything but the built files in /assets/ and a few fixed images reaches this Worker (see
// run_worker_first in wrangler.jsonc): the API, photos, and every page, which seo.ts fills in
// for search engines before sending.
const app = new Hono<{ Bindings: Env }>();

const isLocal = (host: string) => host === "localhost" || host === "127.0.0.1" || host === "[::1]";

// One address per page: https, and no slash on the end
app.use("*", async (c, next) => {
  const url = new URL(c.req.url);
  if (url.protocol === "http:" && !isLocal(url.hostname)) {
    url.protocol = "https:";
    return c.redirect(url.href, 301);
  }
  if (url.pathname.length > 1 && url.pathname.endsWith("/") && !url.pathname.startsWith("/api/")) {
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    return c.redirect(url.href, 301);
  }
  await next();
});

// API answers are for the app, not for search results
app.use("/api/*", async (c, next) => {
  await next();
  try {
    c.res.headers.set("x-robots-tag", "noindex");
  } catch {
    // headers that can't be changed: leave them
  }
});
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

app.get("/robots.txt", (c) => c.text(robotsTxt(new URL(c.req.url).origin)));

app.get("/sitemap.xml", async (c) =>
  c.body(await sitemapXml(c.env, new URL(c.req.url).origin), 200, { "content-type": "application/xml; charset=utf-8" }),
);

// Old addresses, moved for good (the app forwards them too, for links inside it)
for (const [from, to] of [["/art", "/lamb"], ["/gallery", "/echoof"]]) {
  app.get(from, (c) => {
    const url = new URL(c.req.url);
    url.pathname = to;
    return c.redirect(url.href, 301);
  });
}

app.on(["GET", "HEAD"], "*", async (c) => {
  // Local dev only: Vite's own modules (/@vite/client, /@react-refresh, /__vite_ping…)
  if (/^\/(@|__)/.test(c.req.path)) return c.env.ASSETS.fetch(c.req.raw);
  // A file (anything with an extension), or a page
  if (/\.[a-z0-9]+$/i.test(c.req.path)) {
    const file = await c.env.ASSETS.fetch(c.req.raw);
    // No such file: the assets fall back to the app's page, which would say 200
    if (!(file.headers.get("content-type") ?? "").startsWith("text/html")) return file;
  }
  return renderPage(c); // unknown addresses get a 404
});

app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
