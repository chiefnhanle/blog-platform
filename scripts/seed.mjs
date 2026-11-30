// Fills the LOCAL dev site with sample posts, photos and comments.
//
//   npm run dev          # in one terminal
//   npm run seed:local   # in another
//
// Posts and photos go through the real API (so R2 + D1 are populated the
// same way the app does it). Comments, likes and backdated timestamps are written
// with SQL afterwards, because the comment endpoint is rate-limited.
// Photos come from Lorem Picsum (https://picsum.photos), cached in .wrangler/.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const PASSWORD = process.env.ADMIN_PASSWORD ?? readDevVar("ADMIN_PASSWORD") ?? "change-me";
const CACHE = ".wrangler/seed-cache";
const RUN = Date.now().toString(36); // keeps ids unique when the seed is run more than once

function readDevVar(name) {
  if (!existsSync(".dev.vars")) return null;
  const line = readFileSync(".dev.vars", "utf8").split("\n").find((l) => l.startsWith(`${name}=`));
  return line?.slice(name.length + 1).trim() || null;
}

// [caption, [picsum ids], days ago]
const POSTS = [
  ["Morning light over the harbour. Worth the 5am alarm. #sunrise #harbour", [1015], 41],
  ["Found this little trail behind the campsite.\n\nNo one else around for hours. #hiking #travel", [1018, 1036], 38],
  ["", [1039], 35],
  ["Coffee, notebook, rain. Perfect Sunday.", [1060], 31],
  ["Road trip, day 3. The car is now 40% snacks. #travel #roadtrip", [1043, 1044, 1047], 28],
  ["Fog rolling in faster than I could walk. #hiking #weather", [1035], 24],
  ["Some shots from the weekend in the mountains 🏔️ #hiking #travel", [1016, 1019, 1020, 1022], 20],
  ["City at dusk. Still can't decide if I prefer this or the beach. #city #film", [1031], 16],
  ["Tried film-style editing on these, thoughts? #film #professional", [1050, 1053], 12],
  ["Quiet streets before the market opens. #city", [1067], 8],
  ["New lens arrived! First test shot. #gear #professional", [1069], 5],
  ["Last light of the day 🌅 https://example.com/full-gallery", [1074, 1080], 2],
  ["Just a nice tree.", [1082], 0.2],
];

const NAMES = [null, null, null, "Mai", "Tom", "jules", "Priya", "a stranger", null, "Kenji", "Lena"];
const COMMENTS = [
  "This is gorgeous 😍",
  "Where was this taken?",
  "The colours in this are unreal",
  "Okay I need to go here now",
  "Love the composition!",
  "That light though",
  "What camera do you use?",
  "Saving this as my wallpaper, hope that's ok",
  "Beautiful. Thanks for sharing.",
  "Looks so peaceful",
  "The second one is my favourite",
  "Wow. Just wow.",
  "Miss this place so much",
  "Film look works really well here",
];

const pick = (arr, i) => arr[i % arr.length];

async function photo(id) {
  mkdirSync(CACHE, { recursive: true });
  const file = `${CACHE}/${id}.jpg`;
  if (!existsSync(file)) {
    const res = await fetch(`https://picsum.photos/id/${id}/1600/1067`);
    if (!res.ok) throw new Error(`picsum ${id}: ${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return new Blob([readFileSync(file)], { type: "image/jpeg" });
}

let cookie = "";
async function api(path, init = {}) {
  const res = await fetch(`${BASE}/api${path}`, { ...init, headers: { cookie, ...init.headers } });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  cookie = res.headers.get("set-cookie")?.split(";")[0] ?? cookie;
  return res.json();
}

const sql = (v) => (v === null ? "NULL" : `'${String(v).replace(/'/g, "''")}'`);

async function main() {
  await fetch(BASE).catch(() => {
    throw new Error(`Dev server isn't running at ${BASE}. Start it with: npm run dev`);
  });

  await api("/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: PASSWORD }),
  });
  console.log("signed in");

  const profile = new FormData();
  profile.set("displayName", "Nhan");
  profile.set("bio", "Photos from wherever I happen to be.\nMostly landscapes, occasionally coffee.");
  profile.set("avatar", await photo(64), "avatar.jpg");
  profile.set("header", await photo(1002), "header.jpg");
  await api("/admin/profile", { method: "PUT", body: profile });
  console.log("profile set");

  const statements = [];
  let n = 0;
  for (const [i, [caption, ids, daysAgo]] of POSTS.entries()) {
    const media = [];
    for (const id of ids) {
      const form = new FormData();
      form.set("file", await photo(id), `${id}.jpg`);
      form.set("width", "1600");
      form.set("height", "1067");
      const { id: mediaId } = await api("/admin/media", { method: "POST", body: form });
      media.push({ id: mediaId, alt: `Sample photo #${id}` });
    }
    const post = await api("/admin/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: caption, media }),
    });
    const created = new Date(Date.now() - daysAgo * 86_400_000);
    statements.push(`UPDATE posts SET created_at = ${sql(created.toISOString())} WHERE id = ${sql(post.id)};`);

    const count = (i * 7) % 5; // 0–4 comments, varied
    for (let c = 0; c < count; c++) {
      n++;
      const at = new Date(created.getTime() + (c + 1) * 3_600_000 * (1 + (n % 5)));
      statements.push(
        `INSERT INTO comments (id, post_id, author_name, body, created_at) VALUES (${sql(`seed-${RUN}-${n}`)}, ${sql(post.id)}, ${sql(pick(NAMES, n))}, ${sql(pick(COMMENTS, n * 3))}, ${sql(at.toISOString())});`,
      );
    }
    const likes = ((i * 13) % 17) + 1; // 1–17 likes, varied
    for (let l = 0; l < likes; l++) {
      statements.push(
        `INSERT INTO likes (post_id, visitor_hash, created_at) VALUES (${sql(post.id)}, ${sql(`seed-${RUN}-${i}-${l}`)}, ${sql(created.toISOString())});`,
      );
    }
    console.log(`post ${i + 1}/${POSTS.length} (${ids.length} photo${ids.length > 1 ? "s" : ""}, ${count} comments)`);
  }

  const oldest = new Date(Date.now() - 45 * 86_400_000).toISOString();
  statements.push(`INSERT INTO settings (key, value) VALUES ('joined_at', ${sql(oldest)}) ON CONFLICT (key) DO UPDATE SET value = excluded.value;`);

  const file = `${CACHE}/seed.sql`;
  writeFileSync(file, statements.join("\n"));
  execFileSync("npx", ["wrangler", "d1", "execute", "DB", "--local", `--file=${file}`], { stdio: "ignore" });
  console.log(`done: ${POSTS.length} posts, ${n} comments → ${BASE}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
