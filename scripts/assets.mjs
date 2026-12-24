// Keeps large files out of git. assets.json lists them, Cloudflare R2 stores
// them, and they are copied into public/assets, which git ignores.
//
//   npm run assets:pull              download what's missing (dev and build do this too)
//   npm run assets:push -- <files>   upload files and add them to assets.json
//
// See "Assets" in README.md.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";

const PUBLIC_URL = "https://assets.philiphollingsworth.com";
// Where uploads go. The account's address isn't a secret, only the key is.
const BUCKET_URL = "https://9526094c703dfbc6e39d3e82b34ec36c.r2.cloudflarestorage.com/personal-site-assets";
// Cloudflare Pages refuses larger files.
const PAGES_LIMIT = 25 * 1024 * 1024;

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LIST = join(root, "assets.json");
const FOLDER = join(root, "public/assets");
// The checksum of each file as it was last pulled or pushed, to tell a file
// that was edited here from one that is merely out of date.
const SYNCED = join(root, ".assets-synced.json");

const TYPES = {
  ".bin": "application/octet-stream",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".jpg": "image/jpeg",
  ".js": "text/javascript",
  ".json": "application/json",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".png": "image/png",
  ".wasm": "application/wasm",
  ".wav": "audio/wav",
  ".webp": "image/webp",
};

const local = path => join(FOLDER, path);
const checksum = data => createHash("sha256").update(data).digest("hex");
// Naming files by checksum means a new version never replaces an old one, so
// older branches and deployments keep working.
const remoteName = (path, sha256) => sha256 + extname(path).toLowerCase();
const showSize = bytes => (bytes < 1e6 ? `${Math.ceil(bytes / 1e3)} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

/** An error to show without a stack trace. */
class Problem extends Error {}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw new Problem(`Can't read ${relative(root, file)}: ${error.message}`);
  }
}

/** Writes next to the target first, so an interrupted run leaves no half file. */
async function write(file, data) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.part`, data);
  await rename(`${file}.part`, file);
}

const readList = () => readJson(LIST, {});
const writeSorted = (file, entries) =>
  write(file, `${JSON.stringify(Object.fromEntries(Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`);

async function localChecksum(path) {
  try {
    return checksum(await readFile(local(path)));
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

/** Every file in a folder, as paths relative to it. Skips hidden files. */
async function filesIn(folder) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  return entries
    .filter(entry => entry.isFile() && !entry.name.startsWith(".") && !entry.name.endsWith(".part"))
    .map(entry => relative(folder, join(entry.parentPath, entry.name)).split(sep).join("/"));
}

/** Files too large for Pages, which the site sends visitors to R2 for. */
export async function largeFiles() {
  return Object.entries(await readList())
    .filter(([, entry]) => entry.size > PAGES_LIMIT)
    .map(([path, entry]) => ({ path, url: `${PUBLIC_URL}/${remoteName(path, entry.sha256)}` }));
}

// Pull

async function download(path, sha256) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${PUBLIC_URL}/${remoteName(path, sha256)}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = Buffer.from(await response.arrayBuffer());
      if (checksum(data) !== sha256) throw new Error("the download doesn't match its checksum");
      return data;
    } catch (error) {
      if (attempt === 3) throw new Error(error.cause?.message ?? error.message);
      await sleep(attempt * 1000);
    }
  }
}

/**
 * Makes public/assets match assets.json. Files edited here are left alone.
 * Returns what couldn't be fetched.
 */
async function pull() {
  const list = await readList();
  const synced = await readJson(SYNCED, {});
  const missing = [];

  // Pulled for another branch, and not used on this one.
  for (const [path, sha256] of Object.entries(synced)) {
    if (list[path]) continue;
    if ((await localChecksum(path)) === sha256) await rm(local(path));
    delete synced[path];
  }

  async function update(path, { sha256, size }) {
    // A folder is a zip that still has to be unpacked.
    const here = path.endsWith("/") ? undefined : await localChecksum(path);
    if (here && here !== sha256 && here !== synced[path]) {
      console.log(`Kept your own version of ${path}. Upload it with assets:push, or delete it to get the listed one.`);
    } else if (!sha256) {
      missing.push(`${path}: not in R2 yet. The Assets workflow on GitHub is adding it, and its commit starts a new build.`);
    } else {
      if (here !== sha256) {
        try {
          await write(local(path), await download(path, sha256));
          console.log(`Downloaded ${path} (${showSize(size)})`);
        } catch (error) {
          missing.push(`${path}: ${error.message}`);
          return;
        }
      }
      synced[path] = sha256;
    }
  }
  const waiting = Object.entries(list);
  const worker = async () => {
    for (let next; (next = waiting.shift()); ) await update(...next);
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  await writeSorted(SYNCED, synced);

  for (const path of await filesIn(FOLDER)) {
    if (!list[path]) console.log(`${path} is only on this computer. Upload it with assets:push before using it on the site.`);
  }
  return missing;
}

// Push

function bucketKey() {
  try {
    process.loadEnvFile(join(root, ".env"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const { R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey } = process.env;
  if (!accessKeyId || !secretAccessKey) {
    throw new Problem("Uploading needs R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY, in .env here or as Actions secrets on GitHub.");
  }
  return { accessKeyId, secretAccessKey };
}

let bucket;
/** Uploads a file unless R2 already has it. Returns whether it did. */
async function upload(path, data, sha256) {
  if (!bucket) {
    const { AwsClient } = await import("aws4fetch");
    bucket = new AwsClient({ ...bucketKey(), service: "s3", region: "auto" });
  }
  const url = `${BUCKET_URL}/${remoteName(path, sha256)}`;
  const check = await bucket.fetch(url, { method: "HEAD" });
  if (check.ok) return false;
  if (check.status !== 404) throw new Problem(refusal(check.status));

  const sent = await bucket.fetch(url, {
    method: "PUT",
    body: data,
    headers: {
      "cache-control": "public, max-age=31536000, immutable",
      "content-type": TYPES[extname(path).toLowerCase()] ?? "application/octet-stream",
      // R2 compares this with what arrives.
      "x-amz-content-sha256": sha256,
    },
  });
  if (!sent.ok) throw new Problem(refusal(sent.status));
  return true;
}

const refusal = status =>
  status === 401 || status === 403
    ? "R2 refused the key. It needs Object Read & Write access to personal-site-assets."
    : `R2 answered with an error (HTTP ${status}).`;

/** Uploads one file, copies it into public/assets and adds it to `list`. */
async function store(list, path, data, details) {
  const sha256 = checksum(data);
  const uploaded = await upload(path, data, sha256);
  if ((await localChecksum(path)) !== sha256) await write(local(path), data);
  list[path] = { sha256, size: data.length, ...details };

  console.log(`${path}  ${showSize(data.length)}`);
  console.log(`  ${uploaded ? "uploaded to" : "already at"} ${PUBLIC_URL}/${remoteName(path, sha256)}`);
  if (data.length > PAGES_LIMIT) {
    console.log("  over 25 MB, so visitors get it straight from R2. See \"Large files\" in README.md.");
  }
}

/** Saves `list` after storing `paths`. Last, so a failed upload changes nothing. */
async function save(list, paths) {
  const synced = await readJson(SYNCED, {});
  for (const path of paths) synced[path] = list[path].sha256;
  await writeSorted(LIST, list);
  await writeSorted(SYNCED, synced);
}

const CREDITS = ["license", "author", "source"];
/** What's still needed to credit a file. "own" means you made it yourself. */
const missingCredits = details => CREDITS.filter(name => !details[name] && (name === "license" || details.license !== "own"));

/** Asks for the credits that weren't given, suggesting the ones on file. */
async function askCredits(given, known = {}) {
  const details = Object.fromEntries(CREDITS.filter(name => given[name]).map(name => [name, given[name]]));
  if (!missingCredits(details).length) return details;
  if (!process.stdin.isTTY) {
    throw new Problem(`Say where this comes from: ${missingCredits(details).map(name => `--${name}`).join(", ")}.`);
  }
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const questions = { license: 'License, like CC0-1.0 or CC-BY-4.0 ("own" if you made it)', author: "Author", source: "Link to its page" };
  for (let name; (name = missingCredits(details)[0]); ) {
    const answer = await terminal.question(`${questions[name]}${known[name] ? ` [${known[name]}]` : ""}: `);
    details[name] = answer.trim() || known[name];
  }
  terminal.close();
  return details;
}

/** Turns the files and folders on the command line into { file, path } pairs. */
async function chosenFiles(names, { demo, as }) {
  if (!names.length) throw new Problem("Name a file: npm run assets:push -- <file> --demo <demo>");
  if (as && names.length > 1) throw new Problem("--as works with one file or folder at a time.");
  const chosen = [];
  for (const name of names) {
    // npm runs this in the repository root, wherever it was called from.
    const file = resolve(process.env.INIT_CWD ?? ".", name);
    const info = await stat(file).catch(() => {
      throw new Problem(`Can't find ${name}`);
    });
    const inside = relative(FOLDER, file);
    const inPlace = inside && !inside.startsWith("..");
    if (!inPlace && !demo) throw new Problem("Say which demo it's for: --demo <demo>");
    const path = inPlace ? inside : join(demo, as ?? basename(file));
    if (relative(FOLDER, local(path)).startsWith("..")) throw new Problem(`${path} is outside public/assets.`);
    if (info.isDirectory()) {
      for (const child of await filesIn(file)) chosen.push({ file: join(file, child), path: join(path, child) });
    } else chosen.push({ file, path });
  }
  return chosen.map(({ file, path }) => ({ file, path: path.split(sep).join("/") }));
}

async function push(names, options) {
  const chosen = await chosenFiles(names, options);
  const list = await readList();
  const details = options.build ? { build: options.build } : await askCredits(options, list[chosen[0]?.path]);
  for (const { file, path } of chosen) await store(list, path, await readFile(file), details);
  await save(list, chosen.map(({ path }) => path));
  console.log("Commit assets.json to finish.");
}

/** The files in a zip as { path, data }, without the clutter macOS adds. */
async function unzip(archive) {
  const folder = await mkdtemp(join(tmpdir(), "assets-"));
  try {
    await writeFile(join(folder, "archive.zip"), archive);
    await promisify(execFile)("unzip", ["-q", "archive.zip", "-d", "files"], { cwd: folder });
    const paths = (await filesIn(join(folder, "files"))).filter(path => !path.startsWith("__MACOSX/"));
    return await Promise.all(paths.map(async path => ({ path, data: await readFile(join(folder, "files", path)) })));
  } finally {
    await rm(folder, { recursive: true });
  }
}

/**
 * For the Assets workflow: uploads the files that are only listed by link. An
 * entry whose name ends in a slash is a zip, and gets replaced by its files.
 */
async function addLinked() {
  const list = await readList();
  const added = [];
  const failed = [];
  for (const [path, entry] of Object.entries(list)) {
    if (entry.sha256 || !entry.link) continue;
    try {
      const needed = missingCredits(entry);
      if (needed.length) throw new Error(`no ${needed.join(" or ")} given`);
      const response = await fetch(entry.link);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (response.headers.get("content-type")?.startsWith("text/html")) {
        throw new Error("the link leads to a web page, not a file");
      }
      const data = Buffer.from(await response.arrayBuffer());
      const files = path.endsWith("/") ? await unzip(data) : [{ path: "", data }];
      if (path.endsWith("/")) delete list[path];
      for (const file of files) {
        await store(list, path + file.path, file.data, entry);
        added.push(path + file.path);
      }
    } catch (error) {
      if (error instanceof Problem) throw error;
      failed.push(`${path}: ${error.cause?.message ?? error.message}`);
    }
  }
  await save(list, added);
  return failed;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      demo: { type: "string" },
      as: { type: "string" },
      license: { type: "string" },
      author: { type: "string" },
      source: { type: "string" },
      // For the workflow: marks a file as compiled from this version of its source.
      build: { type: "string" },
      // Report missing files without failing.
      lenient: { type: "boolean", default: Boolean(process.env.ASSETS_LENIENT) },
    },
  });
  const [command, ...names] = positionals;
  const commands = { pull, push: () => push(names, values), "add-linked": addLinked };
  if (!Object.hasOwn(commands, command)) throw new Problem("Use pull or push. See \"Assets\" in README.md.");

  const problems = (await commands[command]()) ?? [];
  if (!problems.length) return;
  console.error(`Missing assets:\n${problems.map(problem => `  ${problem}`).join("\n")}`);
  if (command === "pull" && values.lenient) console.error("Carrying on without them.");
  else process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main().catch(error => {
    const expected = error instanceof Problem || error.code?.startsWith("ERR_PARSE_ARGS");
    console.error(expected ? error.message : error);
    process.exitCode = 1;
  });
}
