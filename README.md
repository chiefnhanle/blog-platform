# blog-platform

A self-hosted, single-owner photo microblog on Cloudflare Workers. You post photos; visitors can leave anonymous comments. No accounts, no federation, no third-party services beyond Cloudflare.

- **Worker:** Hono, D1 for data, R2 for photos
- **Frontend:** React 19 + React Router + Tailwind v4, served as Workers static assets. Single-column layout inspired by Hollo's profile page
- **Comments:** anonymous (optional nickname, picture and text style), protected by Cloudflare Turnstile and rate-limited per hashed IP; you can hide or delete any comment

## Run locally

```sh
npm install
cp .dev.vars.example .dev.vars   # default password: change-me
npm run db:migrate:local
npm run dev                      # http://localhost:5173
npm run seed:local               # optional: sample posts, photos and comments (dev server must be running)
npm run test:e2e                 # Playwright end-to-end tests, desktop + mobile (starts the dev server if needed)
```

Sign in at `/login` (deliberately not linked anywhere on the site), then post from the composer on the home page. Photos are resized to 2048px and re-encoded to WebP in the browser, which also strips EXIF/GPS data.

## Deploying: tutorial

There are three ways to get the site running, depending on where you are:

| You want to… | Go to |
| --- | --- |
| Deploy automatically on every push to `main` | [1. Continuous deployment (GitHub Actions)](#1-continuous-deployment-github-actions) |
| Work on / deploy from another computer, same Cloudflare account | [2. Set up a new computer](#2-set-up-a-new-computer) |
| Run a separate copy in a different Cloudflare account | [3. Deploy to another Cloudflare account](#3-deploy-to-another-cloudflare-account) |

First-time setup of the main site (only needed once, ever, per Cloudflare account) is at the end: [First-time setup](#first-time-setup-main-site).

### 1. Continuous deployment (GitHub Actions)

`.github/workflows/deploy.yml` runs on every push to `main`:

1. `check`: `npm ci`, typecheck + build, Playwright e2e tests against a local D1 (desktop and phone in parallel)
2. `deploy`: apply D1 migrations to the remote database, then `wrangler deploy`
3. `deploy (<name>)`: the same for every extra instance (see section 3), in parallel

Pull requests only run `check`. You can also start a deploy by hand: GitHub → Actions → Deploy → **Run workflow**.

**One-time setup:**

1. Create an API token at dash.cloudflare.com → My Profile → API Tokens → **Create Token** → **Edit Cloudflare Workers** template. Then:
   - add the permission **Account → D1 → Edit**
   - under **Account Resources**, choose *Include → \<your account\>* (the one whose ID is `account_id` in `wrangler.jsonc`)
2. Add it to GitHub as a repository secret named `CLOUDFLARE_API_TOKEN`:
   ```sh
   gh secret set CLOUDFLARE_API_TOKEN   # paste the token when asked
   ```
   (or GitHub → Settings → Secrets and variables → Actions → New repository secret)
3. Push to `main`, or re-run the latest workflow.

If the "Apply database migrations" step fails with `The given account is not valid or is not authorized to access this service [code: 7403]`, the token is missing D1 permission or was made for a different account. Create a new one as in step 1 and replace the secret.

Worker secrets (`ADMIN_PASSWORD`, `SESSION_SECRET`, `TURNSTILE_SECRET_KEY`) live in Cloudflare, not GitHub, and survive deploys.

### 2. Set up a new computer

Everything the site needs is either in the repo or in Cloudflare, so a new machine only needs the code and a login:

```sh
git clone https://github.com/chiefnhanle/blog-platform.git
cd blog-platform
npm install
cp .dev.vars.example .dev.vars    # local-only secrets; default password: change-me
npm run db:migrate:local
npm run dev                       # http://localhost:5173
```

Local dev uses its own empty database in `.wrangler/` (run `npm run seed:local` for sample posts). It doesn't touch the live site, except video uploads: Media Transformations has no local simulation, so `npx wrangler login` is needed for those.

To ship from this computer, just push to `main` and let CI deploy (section 1). To deploy by hand instead:

```sh
npx wrangler login                # same Cloudflare account as account_id in wrangler.jsonc
npm run db:migrate:remote
npm run deploy
```

To deploy an extra instance by hand from a new computer, run `npm run instance -- <name>`. Its config (`wrangler.<name>.jsonc`) is committed, so it signs in to that account once and redeploys.

### 3. Deploy to another Cloudflare account

```sh
npm run instance -- <name>
```

The first run signs in to the other account as a named wrangler auth profile (`<name>`), so your normal `wrangler login` stays as it is. It then creates that account's D1 database and R2 bucket, asks for a Turnstile site key and secret (it prints the hostname to put on the widget), writes `wrangler.<name>.jsonc`, applies migrations, builds and deploys. The admin password is generated and printed once. Running it again for the same name redeploys the current code: migrate, build, deploy.

If R2 isn't enabled on the new account yet, enable it in the dashboard (R2 → enable) and run the command again.

**To have CI deploy it too:**

1. Commit `wrangler.<name>.jsonc` and push.
2. In the **other** account, create an API token exactly as in section 1.
3. Add it to GitHub as `CLOUDFLARE_API_TOKEN_<NAME>`: uppercase, dashes become underscores. For `wrangler.my-friend.jsonc`:
   ```sh
   gh secret set CLOUDFLARE_API_TOKEN_MY_FRIEND
   ```

Every push to `main` then deploys each instance in its own job. A failure in one doesn't stop the others, and an instance without its secret is skipped with a warning.

### First-time setup (main site)

Only needed when creating the site from scratch in a fresh Cloudflare account. The current `wrangler.jsonc` already points at existing resources.

```sh
npx wrangler login
npx wrangler d1 create blog-platform         # put the id into wrangler.jsonc, plus your account_id
npx wrangler r2 bucket create blog-platform-media
npm run db:migrate:remote
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET       # long random string, e.g. `openssl rand -hex 32`
npx wrangler secret put TURNSTILE_SECRET_KEY # from the Turnstile dashboard
npm run deploy
```

Also set `TURNSTILE_SITE_KEY` in `wrangler.jsonc` to your real site key, and `HANDLE` to the username you want. After that, set up CI (section 1) and deploys happen on push.
