import { access, appendFile, copyFile, rm, writeFile } from "node:fs/promises";
import { largeFiles } from "./assets.mjs";

const SITE_URL = "https://philiphollingsworth.com";
const outputDirectory = new URL("../dist/", import.meta.url);

// Site paths that are prerendered and listed in the sitemap. Keep in step with
// prerender.routes in vite.config.ts.
const routes = ["/", "/blog/", "/career/", "/projects/", "/slop/", "/slop/slop-gunner/", "/slop/2-slop-2-gunner/"];
const pages = routes.map(route => `${route.slice(1)}index.html`);

await Promise.all(pages.map(page => access(new URL(page, outputDirectory))));

// The catch-all not-found route was prerendered at /404. Pages serves
// dist/404.html with a 404 status, so move it there and drop /404/ itself.
await copyFile(
  new URL("404/index.html", outputDirectory),
  new URL("404.html", outputDirectory)
);
await rm(new URL("404/", outputDirectory), { recursive: true, force: true });

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${routes.map(route => `  <url><loc>${SITE_URL}${route}</loc></url>`).join("\n")}
</urlset>
`;
await writeFile(new URL("sitemap.xml", outputDirectory), sitemap);

await Promise.all(
  ["_worker.js", "_routes.json", "nitro.json"].map(path =>
    rm(new URL(path, outputDirectory), { recursive: true, force: true })
  )
);

// Pages refuses files over 25 MiB, so those are sent from R2 instead.
for (const { path, url } of await largeFiles()) {
  await rm(new URL(`assets/${path}`, outputDirectory), { force: true });
  await appendFile(new URL("_redirects", outputDirectory), `\n/assets/${encodeURI(path)} ${url} 302\n`);
}

// Nitro writes a redirect to dist/_worker.js/wrangler.json, which was just removed.
await rm(new URL("../.wrangler/deploy/config.json", import.meta.url), { force: true });

console.log("Static Pages output ready in dist");
