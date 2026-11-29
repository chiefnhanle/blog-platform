// Deploys a separate copy of the site to another Cloudflare account, with its
// own Worker, D1 database, R2 bucket and secrets.
//
//   npm run instance -- <name>
//
// First run for a name:
//   1. signs in to the other account as a named wrangler auth profile (your
//      default `wrangler login` is left alone)
//   2. creates the D1 database and R2 bucket in that account
//   3. writes wrangler.<name>.jsonc (copied from wrangler.jsonc, with the new
//      account, resources and vars)
//   4. applies migrations, builds, and deploys with generated secrets
//
// Later runs for the same name skip straight to migrate + build + deploy.
// The generated config holds no secrets and is safe to commit.

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";

const name = process.argv[2];
if (!name || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(name)) {
  console.error("Usage: npm run instance -- <name>   (lowercase letters, digits and dashes)");
  process.exit(1);
}

const PROFILE = name;
const CONFIG = `wrangler.${name}.jsonc`;
const rl = createInterface({ input: process.stdin, output: process.stdout });

// --- helpers ---------------------------------------------------------------

function wrangler(args, { capture = false, env = {}, profile = true } = {}) {
  const out = execFileSync("npx", ["wrangler", ...args, ...(profile ? ["--profile", PROFILE] : [])], {
    stdio: capture ? ["inherit", "pipe", "pipe"] : "inherit",
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return capture ? out : undefined;
}

function tryWrangler(args, opts = {}) {
  try {
    return { ok: true, out: wrangler(args, { ...opts, capture: true }) };
  } catch (e) {
    return { ok: false, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
}

async function ask(question, fallback) {
  const answer = (await rl.question(fallback ? `${question} [${fallback}]: ` : `${question}: `)).trim();
  return answer || fallback || "";
}

async function askRequired(question) {
  for (;;) {
    const answer = await ask(question);
    if (answer) return answer;
  }
}

// wrangler.jsonc has comments; strip them (leaving string contents alone) to parse it.
function readJsonc(path) {
  const text = readFileSync(path, "utf8").replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "$1");
  return JSON.parse(text);
}

async function cfApi(path, init = {}) {
  const auth = JSON.parse(wrangler(["auth", "token", "--json"], { capture: true }));
  const token = auth.token;
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...init.headers },
  });
  return res.json();
}

// --- 1. sign in ------------------------------------------------------------

function whoami() {
  const r = tryWrangler(["whoami", "--json"]);
  if (!r.ok) return null;
  try {
    const info = JSON.parse(r.out);
    return info.loggedIn ? info : null;
  } catch {
    return null;
  }
}

let me = whoami();
if (!me) {
  console.log(`\nSigning in to the new Cloudflare account as auth profile "${PROFILE}".`);
  console.log("A browser window will open: log in with the NEW account, not your usual one.\n");
  wrangler(["auth", "create", PROFILE], { profile: false });
  me = whoami();
  if (!me) throw new Error(`Sign-in for profile "${PROFILE}" did not complete.`);
}
console.log(`\nProfile "${PROFILE}" is signed in as ${me.email ?? "(token)"}.`);

// --- 2-3. provision (first run only) ---------------------------------------

let secretsFile = null;
let generatedPassword = null;

if (!existsSync(CONFIG)) {
  const accounts = me.accounts ?? [];
  let account = accounts[0];
  if (accounts.length > 1) {
    accounts.forEach((a, i) => console.log(`  ${i + 1}. ${a.name} (${a.id})`));
    account = accounts[Number(await ask("Which account?", "1")) - 1];
  }
  if (!account) throw new Error("No account found for this profile.");
  console.log(`Using account ${account.name} (${account.id}).\n`);

  const workerName = await ask("Worker name", name);
  const handle = await ask("Handle shown on the profile (@...)", name);
  const dbName = workerName;
  const bucketName = `${workerName}-media`;
  const env = { CLOUDFLARE_ACCOUNT_ID: account.id };

  // D1
  const listDbs = () => JSON.parse(wrangler(["d1", "list", "--json"], { capture: true, env }));
  let db = listDbs().find((d) => d.name === dbName);
  if (db) {
    console.log(`D1 database ${dbName} already exists, reusing it.`);
  } else {
    wrangler(["d1", "create", dbName], { env });
    db = listDbs().find((d) => d.name === dbName);
  }
  const dbId = db?.uuid ?? db?.id;
  if (!dbId) throw new Error(`Could not find the id of D1 database ${dbName}.`);

  // R2
  const r2 = tryWrangler(["r2", "bucket", "create", bucketName], { env });
  if (!r2.ok && !/already exists|already own/i.test(r2.out)) {
    console.error(r2.out);
    if (/10042|enable R2|not enabled/i.test(r2.out)) {
      console.error("\nR2 isn't enabled on this account yet. Open the dashboard → R2 → enable it (free tier is fine), then run this again.");
    }
    process.exit(1);
  }
  console.log(`R2 bucket ${bucketName} ready.`);

  // workers.dev subdomain, so we know the site's hostname for Turnstile
  let sub = (await cfApi(`/accounts/${account.id}/workers/subdomain`)).result?.subdomain;
  if (!sub) {
    const wanted = await askRequired("This account has no workers.dev subdomain yet. Pick one (<this>.workers.dev)");
    const res = await cfApi(`/accounts/${account.id}/workers/subdomain`, {
      method: "PUT",
      body: JSON.stringify({ subdomain: wanted }),
    });
    if (!res.success) throw new Error(`Could not register subdomain: ${JSON.stringify(res.errors)}`);
    sub = res.result.subdomain;
  }
  const host = `${workerName}.${sub}.workers.dev`;

  // Turnstile (wrangler's OAuth login can't create widgets, so this step is manual)
  console.log(`\nCreate a Turnstile widget in the new account: dashboard → Turnstile → Add widget,`);
  console.log(`hostname: ${host}  (add your custom domain too if you'll use one), mode: Managed.\n`);
  const siteKey = await askRequired("Turnstile site key");
  const turnstileSecret = await askRequired("Turnstile secret key");

  // Config, derived from the main one so bindings and settings stay in sync
  const base = readJsonc("wrangler.jsonc");
  const config = {
    ...base,
    name: workerName,
    account_id: account.id,
    vars: { ...base.vars, HANDLE: handle, TURNSTILE_SITE_KEY: siteKey },
    d1_databases: base.d1_databases.map((d) => ({ ...d, database_name: dbName, database_id: dbId })),
    r2_buckets: base.r2_buckets.map((b) => ({ ...b, bucket_name: bucketName })),
  };
  writeFileSync(
    CONFIG,
    `// Generated by scripts/instance.mjs for the "${name}" instance. Deploy with: npm run instance -- ${name}\n` +
      `// Secrets (ADMIN_PASSWORD, SESSION_SECRET, TURNSTILE_SECRET_KEY) live in Cloudflare.\n` +
      JSON.stringify(config, null, 2) +
      "\n",
  );
  console.log(`\nWrote ${CONFIG}.`);

  // Secrets go up with the first deploy via a temp file that is deleted right after
  generatedPassword = randomBytes(12).toString("base64url");
  const dir = mkdtempSync(join(tmpdir(), `blog-${name}-`));
  secretsFile = join(dir, "secrets.json");
  writeFileSync(
    secretsFile,
    JSON.stringify({
      ADMIN_PASSWORD: generatedPassword,
      SESSION_SECRET: randomBytes(32).toString("base64url"),
      TURNSTILE_SECRET_KEY: turnstileSecret,
    }),
    { mode: 0o600 },
  );
}
rl.close();

// --- 4. migrate, build, deploy ---------------------------------------------

const REDIRECT = ".wrangler/deploy/config.json";
try {
  wrangler(["d1", "migrations", "apply", "DB", "--remote", "--config", CONFIG]);

  // The Cloudflare vite plugin reads WRANGLER_CONFIG (see vite.config.ts) and writes
  // the deployable bundle + config to dist/, plus a redirect that `wrangler deploy` follows.
  execFileSync("npm", ["run", "build"], { stdio: "inherit", env: { ...process.env, WRANGLER_CONFIG: CONFIG } });

  wrangler(["deploy", ...(secretsFile ? ["--secrets-file", secretsFile] : [])]);
} finally {
  if (secretsFile) rmSync(join(secretsFile, ".."), { recursive: true, force: true });
  // Don't leave the redirect pointing at this instance, so a bare `wrangler deploy`
  // can't accidentally target it later.
  rmSync(REDIRECT, { force: true });
}

if (generatedPassword) {
  console.log(`\nDone. Sign in at /login with this password (shown once, not stored anywhere):\n\n  ${generatedPassword}\n`);
  console.log(`Change it any time with: npx wrangler secret put ADMIN_PASSWORD --config ${CONFIG} --profile ${PROFILE}`);
  const secretName = `CLOUDFLARE_API_TOKEN_${name.toUpperCase().replaceAll("-", "_")}`;
  console.log(`\nTo auto-deploy this instance on every push to main:`);
  console.log(`  1. commit ${CONFIG}`);
  console.log(`  2. in the NEW account, create an API token (Edit Cloudflare Workers template + Account → D1 → Edit)`);
  console.log(`  3. add it as the GitHub repository secret ${secretName}`);
} else {
  console.log(`\nDeployed "${name}".`);
}
