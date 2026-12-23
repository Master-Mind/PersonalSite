import { defineConfig } from "vite";
import { nitro } from "nitro/vite";

import { solidStart } from "@solidjs/start/config";
import { resumeData } from "./scripts/resume-to-data.mjs";

export default defineConfig({
  plugins: [resumeData(), solidStart({ ssr: false }), nitro()],
  nitro: {
    preset: "cloudflare_pages",
    exportConditions: ["worker"],
    // Nitro's default miniflare dev runner loads solid-js/web twice, so
    // getRequestEvent() returns undefined. Run dev in Node instead.
    devServer: { runner: "node-worker" },
    prerender: {
      routes: ["/", "/blog", "/career", "/contact", "/projects", "/slop", "/slop/slop-gunner"],
      failOnError: true
    }
  }
});