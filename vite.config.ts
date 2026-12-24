import { defineConfig } from "vite";
import { nitro } from "nitro/vite";

import { solidStart } from "@solidjs/start/config";
import { resumeData } from "./scripts/resume-to-data.mjs";
import { tuningFile } from "./scripts/tuning-file.mjs";

export default defineConfig({
  plugins: [resumeData(), tuningFile(), solidStart({ ssr: true }), nitro()],
  nitro: {
    preset: "cloudflare_pages",
    exportConditions: ["worker"],
    // Nitro's default miniflare dev runner loads solid-js/web twice, so
    // getRequestEvent() returns undefined. Run dev in Node instead.
    devServer: { runner: "node-worker" },
    prerender: {
      // "/404" renders the catch-all not-found route; prepare-static moves it to 404.html.
      routes: ["/", "/blog", "/career", "/projects", "/slop", "/slop/slop-gunner", "/slop/2-slop-2-gunner", "/404"],
      failOnError: true
    }
  }
});