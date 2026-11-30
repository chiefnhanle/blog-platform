import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // WRANGLER_CONFIG lets scripts/instance.mjs build against another instance's config
  // remoteBindings: local dev calls the real Media Transformations service (it has
  // no local version). CI has no Cloudflare login, so it runs without; only video
  // upload is unavailable there.
  plugins: [react(), tailwindcss(), cloudflare({ configPath: process.env.WRANGLER_CONFIG, remoteBindings: !process.env.CI })],
});
