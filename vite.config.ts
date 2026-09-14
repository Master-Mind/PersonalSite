import { defineConfig } from "vite";
import { nitro } from "nitro/vite";

import { solidStart } from "@solidjs/start/config";

export default defineConfig({
  plugins: [solidStart({ ssr: false }), nitro()],
  nitro: {
    preset: "cloudflare_pages",
    exportConditions: ["worker"],
    prerender: {
      routes: ["/", "/blog", "/career", "/contact", "/projects"],
      failOnError: true
    }
  }
});