// Compares the JavaScript, WebAssembly and native versions of 2 Slop 2 Gunner
// without drawing anything.
//
//   node bench/compare.mjs            check they play the same, then time them
//   node bench/compare.mjs --check    only the check
//   node bench/compare.mjs --no-check only the timing
//
// Needs `npm ci` in the repository root, and Rust with the
// wasm32-unknown-unknown target. Run it from anywhere.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { rolldown } from "rolldown";

const here = dirname(fileURLToPath(import.meta.url));
const workspace = resolve(here, "..");
const SIZES = [5_000, 10_000, 20_000, 50_000, 100_000];
const ROUNDS = 7;

// ---- Loading each version ------------------------------------------------

const cargo = (...args) =>
  execFileSync("cargo", args, { cwd: workspace, stdio: ["ignore", "inherit", "inherit"] });
const target = JSON.parse(
  execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1"], {
    cwd: workspace,
    maxBuffer: 1 << 26,
  }),
).target_directory;

async function loadJs() {
  const dir = mkdtempSync(join(tmpdir(), "slop-bench-"));
  try {
    const bundle = await rolldown({ input: join(here, "js-version.ts"), platform: "node" });
    await bundle.write({ dir, format: "esm", entryFileNames: "js-version.mjs" });
    return await import(pathToFileURL(join(dir, "js-version.mjs")).href);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

async function loadWasm() {
  cargo("build", "-q", "-p", "slop-bench", "--lib", "--profile", "web", "--target", "wasm32-unknown-unknown");
  const bytes = readFileSync(join(target, "wasm32-unknown-unknown/web/slop_bench.wasm"));
  return (await WebAssembly.instantiate(bytes, {})).instance.exports;
}

function wasmRun(wasm, seed, mode) {
  const run = mode === "waves" ? wasm.run_waves(seed) : wasm.run_benchmark();
  return {
    step: dt => wasm.run_step(run, dt),
    fill: () => wasm.run_fill(run),
    count: () => wasm.run_count(run),
    onScreen: () => wasm.run_on_screen(run),
    free: () => wasm.run_free(run),
    state: () => ({
      count: wasm.run_count(run),
      kills: wasm.run_kills(run),
      hp: wasm.run_hp(run),
      px: wasm.run_px(run),
      py: wasm.run_py(run),
      levels: [0, 1, 2].map(w => wasm.run_level(run, w)).join(),
      heard: [0, 1, 2, 3, 4, 5, 6].map(s => wasm.run_heard(run, s)).join(),
    }),
    enemyX: () => new Float32Array(wasm.memory.buffer, wasm.run_enemy_x(run), wasm.run_count(run)),
    sprites: () =>
      new Float32Array(wasm.memory.buffer, wasm.run_sprites(run), wasm.run_sprite_count(run) * 8),
  };
}

// ---- Check ---------------------------------------------------------------

const jsState = ({ count, kills, hp, px, py, level, heard }) => ({
  count,
  kills,
  hp,
  px,
  py,
  levels: Object.values(level).join(),
  heard: heard.join(),
});

function firstDifference(a, b) {
  if (a.length !== b.length) return `lengths ${a.length} and ${b.length}`;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return `[${i}]: ${a[i]} and ${b[i]}`;
  return null;
}

/** Plays both versions side by side and stops at the first difference. */
function check(js, wasm) {
  // Browsers and Rust round sine and friends differently in the last digit, and
  // the smallest difference grows into a different game. Lending Rust's math to
  // JavaScript leaves only differences in the port itself.
  const original = {};
  for (const name of ["sin", "cos", "exp", "log", "pow", "atan2", "hypot"]) {
    original[name] = Math[name];
    Math[name] = wasm[`math_${name}`];
  }
  try {
    for (const [mode, seed, seconds] of [
      ["waves", 1, 240],
      ["waves", 2, 240],
      ["waves", 3, 240],
      ["benchmark", 1, 35],
    ]) {
      const a = js.createRun(seed, mode);
      const b = wasmRun(wasm, seed, mode);
      const steps = seconds * 60;
      for (let i = 0; i < steps && a.world.hp > 0; i++) {
        a.step(1 / 60);
        b.step(1 / 60);
        const [x, y] = [JSON.stringify(jsState(a.world)), JSON.stringify(b.state())];
        if (x !== y) throw new Error(`${mode} ${seed} differs at step ${i}:\n  ${x}\n  ${y}`);
        if (i % 60 !== 0) continue;
        a.fill();
        b.fill();
        const difference =
          firstDifference(a.world.ex.subarray(0, a.world.count), b.enemyX()) ??
          firstDifference(a.sprites(), b.sprites());
        if (difference) throw new Error(`${mode} ${seed} differs at step ${i}: ${difference}`);
      }
      const { count, kills } = a.world;
      console.log(`same: ${mode} seed ${seed}, ${seconds} s, ${kills} kills, ${count} enemies at the end`);
    }
  } finally {
    Object.assign(Math, original);
  }
}

// ---- Timing --------------------------------------------------------------

const median = values => values.sort((a, b) => a - b)[values.length >> 1];

/** One benchmark run, timed at each size. src/main.rs does the same natively. */
function time(run, count) {
  return SIZES.map(size => {
    while (count() < size) {
      run.step(1 / 30);
      run.fill();
    }
    const steps = [];
    const fills = [];
    for (let i = 0; i < 40; i++) {
      const start = performance.now();
      run.step(1 / 30);
      const stepped = performance.now();
      run.fill();
      fills.push(performance.now() - stepped);
      steps.push(stepped - start);
    }
    return { rules: median(steps), sprites: median(fills) };
  });
}

function timeNative() {
  const output = execFileSync(join(target, "release/slop-bench"), SIZES.map(String), { encoding: "utf8" });
  return output.trim().split("\n").map(line => {
    const [, , rules, sprites] = line.split(" ").map(Number);
    return { rules, sprites };
  });
}

const js = await loadJs();
const wasm = await loadWasm();
if (!process.argv.includes("--no-check")) check(js, wasm);

if (!process.argv.includes("--check")) {
  cargo("build", "-q", "-p", "slop-bench", "--release");
  const versions = {
    JavaScript() {
      const run = js.createRun(1, "benchmark");
      return time(run, () => run.world.count);
    },
    WebAssembly() {
      const run = wasmRun(wasm, 1, "benchmark");
      const result = time(run, run.count);
      run.free();
      return result;
    },
    Native: timeNative,
  };
  // Other programs can only make a round slower, never faster. So take turns,
  // and keep the best round of each.
  const best = {};
  for (let round = 0; round < ROUNDS; round++) {
    for (const [name, run] of Object.entries(versions)) {
      const result = run();
      best[name] ??= result;
      best[name] = best[name].map((old, i) => ({
        rules: Math.min(old.rules, result[i].rules),
        sprites: Math.min(old.sprites, result[i].sprites),
      }));
    }
  }
  for (const [part, title] of [
    ["rules", "Game rules"],
    ["sprites", "Building the sprite list"],
  ]) {
    console.log(`\n${title}, ms per frame (best of ${ROUNDS} rounds)`);
    console.table(
      Object.fromEntries(
        SIZES.map((size, i) => [
          size.toLocaleString("en-US"),
          Object.fromEntries(
            Object.entries(best).map(([name, r]) => [name, Number(r[i][part].toFixed(2))]),
          ),
        ]),
      ),
    );
  }
}
