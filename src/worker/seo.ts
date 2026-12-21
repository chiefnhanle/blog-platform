// What search engines and AI tools read. The app draws every page in the browser, so the HTML
// file on its own is an empty box: crawlers that don't run JavaScript (most SEO tools and AI
// crawlers) used to find no words, headings or links at all. Before a page is sent, this writes
// into it:
//   - its own <title>, description, canonical address and sharing (Open Graph) tags
//   - structured data (JSON-LD): who made the site, and what each page is
//   - the page's words and links, visually hidden. The app replaces them with the designed page as
//     soon as it starts, so visitors never see them; they're the same words the page shows.
// It also answers /robots.txt and /sitemap.xml, and gives addresses that don't exist a real 404.

import type { Context } from "hono";
import { isImage, plainText, type Block } from "../shared/richtext";
import { formatDate, PAGE_TITLES, pageTitle, postTitle, SITE } from "../shared/site";
import type { Post } from "../shared/types";
import { readPageBlocks, readSocials } from "./api";
import { getPost, getSettings, listPosts, type Reader } from "./db";
import type { Env } from "./env";
import { mediaUrl } from "./util";

type C = Context<{ Bindings: Env }>;

/** Pages are written as a visitor sees them: never with the owner's hidden hashtags. */
const VISITOR: Reader = { admin: false, categoryTags: new Set() };

// ---------------------------------------------------------------- crawler permissions

/**
 * AI crawlers that collect pages to train models. true lets them in (as before this file
 * existed); false asks them to stay out. Either way, Google and Bing search are unaffected:
 * blocking Google-Extended doesn't remove the site from Google Search or its AI Overviews.
 */
const ALLOW_AI_TRAINING = true;

/** AI crawlers that fetch pages to answer a question or cite them in AI search. Always welcome. */
const AI_SEARCH_BOTS = ["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User"];
const AI_TRAINING_BOTS = ["GPTBot", "ClaudeBot", "CCBot", "Google-Extended", "Applebot-Extended", "meta-externalagent"];

export function robotsTxt(origin: string): string {
  return [
    `# ${SITE.name}`,
    "# Search engines are welcome everywhere. /login and /settings tell them not to list themselves.",
    "User-agent: *",
    "Allow: /",
    "",
    "# AI search and answer tools: welcome",
    ...AI_SEARCH_BOTS.map((b) => `User-agent: ${b}`),
    "Allow: /",
    "",
    `# AI model training: ${ALLOW_AI_TRAINING ? "allowed" : "not allowed"}`,
    ...AI_TRAINING_BOTS.map((b) => `User-agent: ${b}`),
    ALLOW_AI_TRAINING ? "Allow: /" : "Disallow: /",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    "",
  ].join("\n");
}

// ---------------------------------------------------------------- sitemap

export async function sitemapXml(env: Env, origin: string): Promise<string> {
  const [posts, media] = await Promise.all([
    env.DB.prepare("SELECT id, COALESCE(updated_at, created_at) AS modified FROM posts ORDER BY created_at DESC").all<{ id: string; modified: string }>(),
    env.DB
      .prepare("SELECT post_id, r2_key, poster_key, kind FROM media WHERE post_id IS NOT NULL ORDER BY position")
      .all<{ post_id: string; r2_key: string; poster_key: string | null; kind: string }>(),
  ]);
  const images = new Map<string, string[]>();
  for (const m of media.results) {
    const key = m.kind === "video" ? m.poster_key : m.r2_key;
    if (!key) continue;
    const list = images.get(m.post_id) ?? [];
    if (list.length < 1000) list.push(mediaUrl(origin, key)); // the most a sitemap entry may list
    images.set(m.post_id, list);
  }
  const newest = posts.results[0]?.modified;
  const entry = (path: string, modified?: string, pics: string[] = []) =>
    [
      "  <url>",
      `    <loc>${esc(origin + path)}</loc>`,
      ...(modified ? [`    <lastmod>${esc(modified)}</lastmod>`] : []),
      ...pics.map((p) => `    <image:image><image:loc>${esc(p)}</image:loc></image:image>`),
      "  </url>",
    ].join("\n");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    entry("/", newest),
    entry("/echoof", newest),
    entry("/lamb"),
    entry("/about"),
    entry("/contact"),
    ...posts.results.map((p) => entry(`/posts/${p.id}`, p.modified, images.get(p.id))),
    "</urlset>",
    "",
  ].join("\n");
}

// ---------------------------------------------------------------- pages

interface Image {
  url: string;
  width?: number | null;
  height?: number | null;
  alt?: string | null;
}

interface Page {
  status: number;
  /** The words after "· Echo of Lamb"; none for the landing page */
  title?: string;
  description: string;
  /** Path of the page's one true address; none for pages that shouldn't be listed */
  canonical?: string;
  noindex?: boolean;
  type?: "website" | "article" | "profile";
  image?: Image | null;
  /** The page's words, as HTML */
  body: string;
  /** Structured data about this page, added to what's on every page */
  schema?: Record<string, unknown>;
}

/** The HTML for any address that isn't an API call or a file. */
export async function renderPage(c: C): Promise<Response> {
  const url = new URL(c.req.url);
  const origin = url.origin;
  const settings = await getSettings(c.env.DB);
  const page = await describe(c, url.pathname, origin, settings);

  const shell = await c.env.ASSETS.fetch(new Request(new URL("/", url))); // index.html, freshly: no If-None-Match
  const title = pageTitle(page.title);
  const head = headTags(page, title, origin, settings);

  const res = new HTMLRewriter()
    .on("title", { element: (el) => void el.setInnerContent(title) })
    .on("head", { element: (el) => void el.append(head, { html: true }) })
    .on("#root", { element: (el) => void el.setInnerContent(`<div class="prerender">${page.body}${siteLinks()}</div>`, { html: true }) })
    .transform(shell);

  const headers = new Headers(res.headers);
  headers.delete("etag"); // the file's tag: this page's words change without the file changing
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "public, max-age=0, must-revalidate");
  if (page.noindex) headers.set("x-robots-tag", "noindex");
  return new Response(res.body, { status: page.status, headers });
}

async function describe(c: C, path: string, origin: string, settings: Record<string, string>): Promise<Page> {
  const db = c.env.DB;
  const latestCover = async () => cover((await listPosts(db, origin, VISITOR, null, 5)).posts);

  if (path === "/") {
    return {
      status: 200,
      description: SITE.description,
      canonical: "/",
      image: await latestCover(),
      body: `<main><h1>${esc(SITE.name)}</h1><p>${esc(SITE.credit)}</p><p>${esc(SITE.description)}</p>
        <p><a href="/echoof">Echo of: the gallery</a> · <a href="/lamb">Lamb: the art page</a></p></main>`,
    };
  }

  if (path === "/echoof" || /^\/users\/[^/]+$/.test(path)) {
    const { posts } = await listPosts(db, origin, VISITOR, null, 200);
    const description = `The gallery of ${SITE.name}: photographs, art, writing and video by ${SITE.author}.`;
    const items = posts.map((p) => {
      const rest = p.content.trim().split("\n").slice(1).join(" ").trim();
      return `<li><a href="/posts/${esc(p.id)}">${esc(postTitle(p))}</a> <time datetime="${esc(p.createdAt)}">${esc(formatDate(p.createdAt))}</time>${
        rest ? `<p>${esc(excerpt(rest, 300))}</p>` : ""
      }</li>`;
    });
    return {
      status: 200,
      title: PAGE_TITLES.gallery,
      description,
      canonical: "/echoof",
      image: cover(posts),
      body: `<main><h1>${PAGE_TITLES.gallery}</h1><p>${esc(description)}</p><ul>${items.join("")}</ul></main>`,
      schema: { "@type": "CollectionPage" },
    };
  }

  if (path === "/lamb") {
    const art = await db
      .prepare("SELECT m.poster_key FROM settings s JOIN media m ON m.id = s.value WHERE s.key = 'art_media_id'")
      .first<{ poster_key: string | null }>();
    const description = `Lamb: a moving image by ${SITE.author}, the art page of ${SITE.name}.`;
    return {
      status: 200,
      title: PAGE_TITLES.art,
      description,
      canonical: "/lamb",
      image: art?.poster_key ? { url: mediaUrl(origin, art.poster_key), alt: "Lamb" } : await latestCover(),
      body: `<main><h1>${PAGE_TITLES.art}</h1><p>${esc(description)}</p></main>`,
    };
  }

  if (path === "/about" || path === "/contact") {
    const name = path === "/about" ? "about" : "contact";
    const blocks = readPageBlocks(settings, name);
    const words = sentences(plainText(blocks));
    const fallback =
      name === "about" ? SITE.description : `Get in touch with ${SITE.author} about ${SITE.name}, or find ${SITE.name} on social media.`;
    const firstImage = blocks.find(isImage);
    const socials = Object.values(readSocials(settings)).filter((s): s is string => !!s);
    return {
      status: 200,
      title: PAGE_TITLES[name],
      description: words ? excerpt(words, 155) : fallback,
      canonical: path,
      type: name === "about" ? "profile" : "website",
      image: firstImage ? { url: absolute(origin, `/media/${firstImage.image}`), width: firstImage.width, height: firstImage.height, alt: firstImage.alt } : null,
      body: `<main><h1>${PAGE_TITLES[name]}</h1>${blocksHtml(blocks) || `<p>${esc(fallback)}</p>`}${
        socials.length ? `<ul>${socials.map((s) => `<li><a href="${esc(s)}">${esc(socialName(s))}</a></li>`).join("")}</ul>` : ""
      }</main>`,
      schema: name === "about" ? { "@type": "ProfilePage", mainEntity: { "@id": `${origin}/#author` } } : { "@type": "ContactPage" },
    };
  }

  const post = path.match(/^\/posts\/([^/]+)$/);
  if (post) {
    const p = await getPost(db, origin, VISITOR, decodeURIComponent(post[1]));
    if (p) return postPage(p, origin);
  }

  if (path === "/login" || path === "/settings") {
    const title = path === "/login" ? PAGE_TITLES.login : PAGE_TITLES.settings;
    return { status: 200, title, description: SITE.description, noindex: true, body: `<main><h1>${title}</h1></main>` };
  }

  return {
    status: 404,
    title: PAGE_TITLES.notFound,
    description: SITE.description,
    noindex: true,
    body: `<main><h1>${PAGE_TITLES.notFound}</h1><p>There's no page at this address.</p></main>`,
  };
}

function postPage(p: Post, origin: string): Page {
  const title = postTitle(p);
  const date = formatDate(p.createdAt);
  const words = p.content.trim();
  const description = words ? excerpt(words.replace(/\s+/g, " "), 155) : `A post from ${date} in ${SITE.name}, by ${SITE.author}.`;
  const image = cover([p]);
  const images = p.media.flatMap((m) => (m.kind === "video" ? (m.posterUrl ? [m.posterUrl] : []) : [m.url]));
  return {
    status: 200,
    title,
    description,
    canonical: `/posts/${p.id}`,
    type: "article",
    image,
    body: `<main><article><h1>${esc(title)}</h1><p><time datetime="${esc(p.createdAt)}">${esc(date)}</time></p>${
      words ? words.split(/\n+/).map((l) => `<p>${esc(l)}</p>`).join("") : ""
    }${image ? `<img src="${esc(image.url)}" alt="${esc(image.alt ?? "")}"${dims(image)}>` : ""}</article>
      <p><a href="/echoof">Back to the gallery</a></p></main>`,
    schema: {
      "@type": "BlogPosting",
      headline: title,
      ...(words ? { description } : {}),
      datePublished: p.createdAt,
      author: { "@id": `${origin}/#author` },
      ...(images.length ? { image: images.slice(0, 20) } : {}),
    },
  };
}

// ---------------------------------------------------------------- head

function headTags(page: Page, title: string, origin: string, settings: Record<string, string>): string {
  const canonical = page.canonical ? origin + page.canonical : null;
  const socials = Object.values(readSocials(settings)).filter((s): s is string => !!s);
  const tags = [
    // The page's words are only for crawlers: the app replaces them as soon as it starts
    `<style>.prerender{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}</style>`,
    // ...unless JavaScript is off or fails: then they're the page, rather than a blank one
    `<noscript><style>.prerender{position:static;width:auto;height:auto;overflow:visible;clip-path:none;white-space:normal;max-width:40rem;margin:2rem auto;padding:0 1rem;font-family:system-ui,sans-serif;line-height:1.5}.prerender img{max-width:100%;height:auto}</style></noscript>`,
    `<meta name="description" content="${esc(page.description)}">`,
    page.noindex ? `<meta name="robots" content="noindex">` : "",
    canonical ? `<link rel="canonical" href="${esc(canonical)}">` : "",
    `<meta name="author" content="${esc(SITE.author)}">`,
    `<meta property="og:site_name" content="${esc(SITE.name)}">`,
    `<meta property="og:type" content="${page.type ?? "website"}">`,
    `<meta property="og:title" content="${esc(page.title ?? SITE.name)}">`,
    `<meta property="og:description" content="${esc(page.description)}">`,
    canonical ? `<meta property="og:url" content="${esc(canonical)}">` : "",
    `<meta property="og:locale" content="${SITE.locale.replace("-", "_")}">`,
    ...(page.image
      ? [
          `<meta property="og:image" content="${esc(page.image.url)}">`,
          page.image.width ? `<meta property="og:image:width" content="${page.image.width}">` : "",
          page.image.height ? `<meta property="og:image:height" content="${page.image.height}">` : "",
          page.image.alt ? `<meta property="og:image:alt" content="${esc(page.image.alt)}">` : "",
          `<meta name="twitter:card" content="summary_large_image">`,
        ]
      : [`<meta name="twitter:card" content="summary">`]),
  ];

  if (page.status === 200 && !page.noindex) {
    const graph: Record<string, unknown>[] = [
      {
        "@type": "Person",
        "@id": `${origin}/#author`,
        name: SITE.author,
        url: `${origin}/about`,
        ...(socials.length ? { sameAs: socials } : {}),
      },
      {
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        name: SITE.name,
        url: `${origin}/`,
        description: SITE.description,
        inLanguage: SITE.locale,
        author: { "@id": `${origin}/#author` },
      },
    ];
    if (page.schema && canonical) graph.push({ ...page.schema, "@id": canonical, url: canonical, name: page.title ?? SITE.name, isPartOf: { "@id": `${origin}/#website` } });
    // "<" escaped so nothing in it can end the script tag
    tags.push(`<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c")}</script>`);
  }
  return tags.filter(Boolean).join("\n    ") + "\n  ";
}

/** Links on every page, so a crawler can find its way round the whole site. */
function siteLinks(): string {
  const links: [string, string][] = [
    ["/", SITE.name],
    ["/echoof", PAGE_TITLES.gallery],
    ["/lamb", PAGE_TITLES.art],
    ["/about", PAGE_TITLES.about],
    ["/contact", PAGE_TITLES.contact],
    [SITE.shop, "Shop"],
  ];
  return `<nav aria-label="Site">${links.map(([href, text]) => `<a href="${esc(href)}">${esc(text)}</a>`).join(" ")}</nav>`;
}

// ---------------------------------------------------------------- helpers

/** The first picture among some posts, for sharing previews. */
function cover(posts: Post[]): Image | null {
  for (const p of posts) {
    const m = p.media[0];
    if (!m) continue;
    if (m.kind === "video") {
      if (m.posterUrl) return { url: m.posterUrl, alt: m.alt };
      continue;
    }
    return { url: m.url, width: m.width, height: m.height, alt: m.alt };
  }
  return null;
}

function blocksHtml(blocks: Block[]): string {
  return blocks
    .map((b) => {
      if (isImage(b)) return `<img src="/media/${esc(b.image)}" alt="${esc(b.alt)}" width="${b.width}" height="${b.height}">`;
      if (b.runs.length === 0) return "";
      const runs = b.runs.map((r) => {
        let t = esc(r.text);
        if (r.italic) t = `<em>${t}</em>`;
        if (r.bold) t = `<strong>${t}</strong>`;
        return t;
      });
      return `<p>${runs.join("")}</p>`;
    })
    .join("");
}

/** Lines of text as sentences, so separate lines don't run into each other in a description. */
function sentences(text: string): string {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (/[.!?…:;]$/.test(l) ? l : `${l}.`))
    .join(" ");
}

function excerpt(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max / 2)).trimEnd()}…`;
}

function socialName(href: string): string {
  const host = new URL(href).hostname.replace(/^www\./, "");
  return host.includes("instagram") ? "Instagram" : host.includes("pinterest") || host === "pin.it" ? "Pinterest" : host.includes("youtu") ? "YouTube" : host;
}

const dims = (i: Image) => (i.width && i.height ? ` width="${i.width}" height="${i.height}"` : "");
const absolute = (origin: string, path: string) => new URL(path, origin).href;

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
