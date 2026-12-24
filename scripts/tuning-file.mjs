// Dev server only: lets a demo's tuning panel save its settings to
// src/demos/<slug>/tuning.json, so they can be committed. Not part of builds.
//
//   POST /__tuning/<slug>   body: the complete JSON file

import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MAX_BYTES = 64 * 1024;

/** True when both have the same keys in the same shape, with only numbers inside. */
function sameShape(a, b) {
  if (typeof a === "number") return Number.isFinite(b);
  if (typeof b !== "object" || b === null) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => k in b && sameShape(a[k], b[k]));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error("too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Vite plugin. */
export function tuningFile() {
  /** What the panel last wrote to each file. */
  const written = new Map();

  return {
    name: "tuning-file",
    apply: "serve",

    configureServer(server) {
      server.middlewares.use("/__tuning/", async (req, res) => {
        const reply = (status, text = "") => {
          res.statusCode = status;
          res.setHeader("content-type", "text/plain");
          res.end(text);
        };
        try {
          const slug = req.url.match(/^\/?([a-z0-9-]+)$/)?.[1];
          if (req.method !== "POST" || !slug) return reply(404, "Not found");
          // Other websites open in the same browser must not be able to write here.
          const origin = req.headers.origin;
          if (!origin || new URL(origin).host !== req.headers.host) {
            return reply(403, "Only this site can save");
          }
          const file = resolve(root, "src/demos", slug, "tuning.json");
          const current = await readFile(file, "utf8").catch(() => null);
          if (current === null) return reply(404, "No tuning.json for this demo");
          const next = JSON.parse(await readBody(req));
          if (!sameShape(JSON.parse(current), next)) {
            return reply(400, "Settings don't match tuning.json. Reload the page.");
          }
          const text = JSON.stringify(next, null, 2) + "\n";
          if (text !== current) {
            written.set(file, text);
            await writeFile(file, text);
          }
          reply(204);
        } catch (error) {
          reply(400, error instanceof Error ? error.message : String(error));
        }
      });
    },

    // Editing the file by hand should reload the page as usual. When the panel
    // wrote it, the page already has the new values and a reload would end the
    // run, so only drop the cached copy for the next page load.
    async hotUpdate({ file, modules, timestamp, read }) {
      const text = written.get(resolve(file));
      if (text === undefined || (await read()) !== text) return;
      for (const module of modules) {
        this.environment.moduleGraph.invalidateModule(module, new Set(), timestamp);
      }
      return [];
    },
  };
}
