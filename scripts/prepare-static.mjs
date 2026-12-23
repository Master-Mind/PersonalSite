import { access, copyFile, rm } from "node:fs/promises";

const outputDirectory = new URL("../dist/", import.meta.url);
const pages = [
  "index.html",
  "blog/index.html",
  "career/index.html",
  "contact/index.html",
  "projects/index.html",
  "slop/index.html",
  "slop/slop-gunner/index.html"
];

await Promise.all(pages.map(page => access(new URL(page, outputDirectory))));
await copyFile(
  new URL("index.html", outputDirectory),
  new URL("404.html", outputDirectory)
);

await Promise.all(
  ["_worker.js", "_routes.json", "nitro.json"].map(path =>
    rm(new URL(path, outputDirectory), { recursive: true, force: true })
  )
);

// Nitro writes a redirect to dist/_worker.js/wrangler.json, which was just removed.
await rm(new URL("../.wrangler/deploy/config.json", import.meta.url), { force: true });

console.log("Static Pages output ready in dist");
