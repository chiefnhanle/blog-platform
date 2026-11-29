# blog-platform

A self-hosted, single-owner photo microblog on Cloudflare Workers. You post photos; visitors can leave anonymous comments. No accounts, no federation, no third-party services beyond Cloudflare.

- **Worker:** Hono, D1 for data, R2 for photos
- **Frontend:** React 19 + React Router + Tailwind v4, served as Workers static assets. Single-column layout inspired by Hollo's profile page
- **Comments:** anonymous (optional nickname), protected by Cloudflare Turnstile and rate-limited per hashed IP; you can hide or delete any comment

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

## Deploy

```sh
npx wrangler d1 create blog-platform        # put the id into wrangler.jsonc
npx wrangler r2 bucket create blog-platform-media
npm run db:migrate:remote
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET       # long random string
npx wrangler secret put TURNSTILE_SECRET_KEY # from the Turnstile dashboard
npm run deploy
```

Also set `TURNSTILE_SITE_KEY` in `wrangler.jsonc` to your real site key, and `HANDLE` to the username you want.

## Deploy another instance (separate Cloudflare account)

```sh
npm run instance -- <name>
```

The first run signs in to the other account as a named wrangler auth profile (`<name>`), so your normal `wrangler login` stays as it is. It then creates that account's D1 database and R2 bucket, asks for a Turnstile site key and secret (it prints the hostname to put on the widget), writes `wrangler.<name>.jsonc`, applies migrations, builds and deploys. The admin password is generated and printed once. Running it again for the same name redeploys the current code: migrate, build, deploy.

If R2 isn't enabled on the new account yet, enable it in the dashboard (R2 → enable) and run the command again.

## CI/CD

`.github/workflows/deploy.yml` runs on every push to `main`: typecheck + build, Playwright e2e tests, apply D1 migrations, then `wrangler deploy`. Pull requests run the typecheck, build and e2e tests without deploying.

It needs one GitHub repository secret (the account ID is in `wrangler.jsonc`):

- `CLOUDFLARE_API_TOKEN`: create at dash.cloudflare.com → My Profile → API Tokens, using the **Edit Cloudflare Workers** template plus **Account → D1 → Edit**

Extra instances deploy too: every committed `wrangler.<name>.jsonc` gets its own job (in parallel with the main deploy, and a failure in one doesn't stop the others). Each needs a token from **its own** account, stored as `CLOUDFLARE_API_TOKEN_<NAME>` (uppercase, dashes become underscores, e.g. `CLOUDFLARE_API_TOKEN_MY_FRIEND` for `wrangler.my-friend.jsonc`), with the same permissions as above. An instance without its secret is skipped with a warning.

Worker secrets (`ADMIN_PASSWORD`, `SESSION_SECRET`, `TURNSTILE_SECRET_KEY`) live in Cloudflare, not GitHub, and survive deploys.
