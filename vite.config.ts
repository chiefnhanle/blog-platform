import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // WRANGLER_CONFIG lets scripts/instance.mjs build against another instance's config
  plugins: [react(), tailwindcss(), cloudflare({ configPath: process.env.WRANGLER_CONFIG })],
});
