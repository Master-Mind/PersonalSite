import { AutoPlayer } from "./autoplay";
import { BENCHMARK, FRAME_RATE, PLAYER, WEAPON_NAMES, WEAPONS } from "./config";
import "./hud.css";
import { Benchmark, FpsMeter, FrameRateLimit, Waves, type BenchmarkResult } from "./modes";
import { Renderer } from "./render";
import type { BenchmarkReport } from "./results";
import { playSounds, wakeOnInput } from "./sound";
import type { Art } from "./sprites";
import { mountTuner } from "./tuner";
import { loadSaved, rulesChanged } from "./tuning-store";
import { World, type Input } from "./world";

const BEST_KEY = "2-slop-2-gunner-best-wave";

type Mode = "waves" | "benchmark";
type Screen = "menu" | "playing" | "paused" | "over";

function readBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeBest(wave: number) {
  try {
    localStorage.setItem(BEST_KEY, String(wave));
  } catch {
    /* storage unavailable */
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  parent: HTMLElement,
  text = "",
) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  parent.appendChild(node);
  return node;
}

const whole = (n: number) => Math.round(n).toLocaleString("en-US");

/**
 * Mounts the JavaScript version of 2 Slop 2 Gunner into `host` and its tuning
 * panel into `panelHost`. Returns a cleanup function.
 */
export function mountTwoSlopTwoGunner(
  host: HTMLElement,
  panelHost: HTMLElement,
  onBenchmark: (report: BenchmarkReport) => void,
  art: Art,
): () => void {
  loadSaved();
  const root = el("div", "s2g", host);
  const canvas = el("canvas", "s2g-canvas", root);
  let renderer: Renderer;
  try {
    renderer = new Renderer(canvas, art);
  } catch (error) {
    root.remove();
    throw error;
  }
  const { view } = renderer;

  // ---- HUD ---------------------------------------------------------------
  const hud = el("div", "s2g-hud", root);
  const status = el("div", "s2g-status", hud);
  const health = el("div", "s2g-health", hud);
  const healthFill = el("div", "s2g-health-fill", health);
  const warning = el("div", "s2g-warning", hud);
  const weapons = el("div", "s2g-weapons", hud);
  const overlay = el("div", "s2g-overlay", root);
  const fullscreen = el("button", "s2g-button s2g-fullscreen", root, "Full screen");
  fullscreen.type = "button";
  // iPhones can't put a page element in full screen.
  fullscreen.hidden = !document.fullscreenEnabled;

  function setText(node: HTMLElement, text: string) {
    if (node.textContent !== text) node.textContent = text;
  }

  function showOverlay(title: string, lines: string[], buttons: [string, () => void][]) {
    overlay.replaceChildren();
    el("h2", "s2g-title", overlay, title);
    for (const line of lines) el("p", "s2g-line", overlay, line);
    const row = el("div", "s2g-buttons", overlay);
    for (const [label, action] of buttons) {
      const button = el("button", "s2g-button", row, label);
      button.type = "button";
      button.addEventListener("click", action);
    }
    overlay.hidden = false;
  }

  // ---- State -------------------------------------------------------------
  let screen: Screen = "menu";
  let mode: Mode = "waves";
  let world = new World(1, 1);
  let waves = new Waves();
  let bench = new Benchmark();
  let bot = new AutoPlayer();
  /** Settings differed from the checked-in ones at some point in this run. */
  let tuned = false;
  const meter = new FpsMeter();
  const limit = new FrameRateLimit();
  let slow = false;
  let fps: number | null = null;
  let stepMs = 0;
  let drawMs = 0;
  let hudTimer = 0;
  let lastFrame = performance.now();

  const keys = new Set<string>();
  const input: Input = { moveX: 0, moveY: 0, aimX: 1, aimY: 0, fire: false };
  // Mouse position in canvas pixels. The aim point is worked out from it every
  // frame, since the ground slides underneath as the player moves.
  let mouseX = 0;
  let mouseY = 0;
  let firing = false;
  let touch = false;
  let touching: number | null = null;

  function showMenu() {
    screen = "menu";
    world = new World(1, 1);
    hud.hidden = true;
    const best = readBest();
    showOverlay(
      "2 Slop 2 Gunner",
      [
        "WASD or arrows to move, hold left mouse to shoot, P to pause.",
        "On a touch screen, drag to move. You shoot the nearest slop on your own.",
        ...(best > 0 ? [`Best: wave ${best}`] : []),
      ],
      [
        ["Play", () => start("waves")],
        ["Benchmark", () => start("benchmark")],
      ],
    );
  }

  function start(next: Mode) {
    mode = next;
    // Benchmarks share a seed so runs are comparable.
    world = new World(mode === "benchmark" ? 1 : Math.floor(Math.random() * 2 ** 31));
    world.invincible = mode === "benchmark";
    waves = new Waves();
    bench = new Benchmark();
    bot = new AutoPlayer();
    tuned = rulesChanged();
    clearInput();
    hud.hidden = false;
    health.hidden = mode === "benchmark";
    screen = "playing";
    overlay.hidden = true;
    resetClock();
    host.focus({ preventScroll: true });
  }

  function clearInput() {
    keys.clear();
    firing = false;
    touching = null;
  }

  function resetClock() {
    meter.reset();
    limit.reset();
    slow = false;
    fps = null;
    hudTimer = 0;
    lastFrame = performance.now();
  }

  function pause() {
    if (screen !== "playing") return;
    screen = "paused";
    clearInput();
    showOverlay("Paused", [], [
      ["Resume", resume],
      ["Menu", showMenu],
    ]);
  }

  function resume() {
    if (screen !== "paused") return;
    screen = "playing";
    overlay.hidden = true;
    resetClock();
    host.focus({ preventScroll: true });
  }

  function gameOver(tooSlow = false) {
    screen = "over";
    clearInput();
    const best = Math.max(readBest(), tuned ? 0 : waves.wave);
    writeBest(best);
    showOverlay(
      tooSlow ? "Too much slop" : "Slopped",
      [
        ...(tooSlow ? [`The frame rate dropped below ${FRAME_RATE.fail} FPS.`] : []),
        `Wave ${waves.wave}, ${whole(world.kills)} kills`,
        tuned ? "Changed settings, so this doesn't count as a best." : `Best: wave ${best}`,
      ],
      [
        ["Play again", () => start("waves")],
        ["Menu", showMenu],
      ],
    );
  }

  function benchmarkDone(result: BenchmarkResult) {
    screen = "over";
    onBenchmark({
      total: result.total,
      onScreen: result.onScreen,
      rulesMs: stepMs,
      drawingMs: drawMs,
      width: renderer.pixelWidth,
      height: renderer.pixelHeight,
      tuned,
    });
    const tooSlow = result.total === 0;
    showOverlay(
      tooSlow ? "Too slow" : `${whole(result.total)} enemies`,
      [
        ...(tooSlow
          ? [`This device never reached ${BENCHMARK.minFps} FPS.`]
          : [
              result.full
                ? `That is the limit, and it was still running at ${Math.round(fps ?? 0)} FPS.`
                : `Most at once before dropping below ${BENCHMARK.minFps} FPS.`,
              `${whole(result.onScreen)} of them on screen at the peak`,
            ]),
        `Last frames: ${stepMs.toFixed(1)} ms game logic, ${drawMs.toFixed(1)} ms engine and drawing`,
        `${renderer.pixelWidth} × ${renderer.pixelHeight} pixels`,
        ...(tuned ? ["Run with changed settings"] : []),
      ],
      [
        ["Run again", () => start("benchmark")],
        ["Menu", showMenu],
      ],
    );
  }

  // ---- Input -------------------------------------------------------------
  function readInput(): Input {
    let x = 0;
    let y = 0;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) x -= 1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) x += 1;
    if (keys.has("KeyW") || keys.has("ArrowUp")) y += 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) y -= 1;
    const aim = renderer.toGround(mouseX, mouseY);
    input.fire = firing;
    if (touch) {
      if (touching !== null) {
        // Walk toward the finger, slower when it is close to the player.
        const d = Math.hypot(aim.x, aim.y);
        const pull = d < 14 ? 0 : Math.min(1, d / 90);
        x = (aim.x / (d || 1)) * pull;
        y = (aim.y / (d || 1)) * pull;
      }
      const target = nearestEnemy();
      input.fire = target !== -1;
      if (target !== -1) {
        aim.x = world.ex[target] - world.px;
        aim.y = world.ey[target] - world.py;
      }
    }
    input.moveX = x;
    input.moveY = y;
    input.aimX = world.px + aim.x;
    input.aimY = world.py + aim.y;
    return input;
  }

  /** Nearest enemy on screen, or -1. */
  function nearestEnemy() {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < world.count; i++) {
      const dx = world.ex[i] - world.px;
      const dy = world.ey[i] - world.py;
      if (Math.abs(dx) > view.halfW || Math.abs(dy) > view.halfD) continue;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  // ---- Loop --------------------------------------------------------------
  function frame() {
    const now = performance.now();
    // Below 20 FPS the game slows down rather than taking huge steps.
    const dt = Math.min((now - lastFrame) / 1000, 0.05);
    lastFrame = now;

    if (screen === "playing") {
      fps = meter.frame(now);
      const benchmark = mode === "benchmark";
      const move = benchmark ? bot.update(dt, world, view) : readInput();
      if (benchmark) {
        const result = bench.update(dt, fps, world, view, renderer.enemiesOnScreen);
        if (result) benchmarkDone(result);
      } else {
        waves.update(dt, world, view);
      }
      if (screen === "playing") {
        world.step(dt, move, view);
        // Benchmarks stay silent, so sound can't affect the result.
        if (!benchmark) playSounds(world.heard);
        world.heard.fill(0);
        stepMs += (performance.now() - now - stepMs) * 0.1;
        const state = benchmark ? "fine" : limit.update(now, fps);
        slow = state === "low";
        if (world.hp <= 0) gameOver();
        else if (state === "failed") gameOver(true);
      }
      hudTimer -= dt;
      if (hudTimer <= 0) {
        hudTimer = 0.1;
        updateHud();
      }
    }

    const drawStart = performance.now();
    renderer.draw(world, screen !== "menu");
    drawMs += (performance.now() - drawStart - drawMs) * 0.1;
  }

  function updateHud() {
    const rate = fps === null ? "–" : String(Math.round(fps));
    setText(
      status,
      mode === "benchmark"
        ? `${rate} FPS   ${whole(world.count)} enemies   ${whole(renderer.enemiesOnScreen)} on screen`
        : `Wave ${waves.wave}   ${whole(world.count)} enemies   ${whole(world.kills)} kills   ${rate} FPS`,
    );
    healthFill.style.width = `${Math.min(1, world.hp / PLAYER.hp) * 100}%`;
    const end = FRAME_RATE.fail > 0 ? ` Game over below ${FRAME_RATE.fail} FPS.` : "";
    setText(warning, slow ? `Low frame rate.${end}` : "");
    setText(
      weapons,
      WEAPONS.filter(w => world.level[w] > 0)
        .map(w => `${WEAPON_NAMES[w]} ${world.level[w]}`)
        .join("   "),
    );
  }

  // ---- Events ------------------------------------------------------------
  const listeners = new AbortController();
  const { signal } = listeners;
  wakeOnInput(root, signal);
  wakeOnInput(host, signal);

  function track(e: PointerEvent) {
    const box = canvas.getBoundingClientRect();
    mouseX = e.clientX - box.left;
    mouseY = e.clientY - box.top;
  }

  canvas.addEventListener(
    "pointerdown",
    e => {
      e.preventDefault();
      host.focus({ preventScroll: true });
      if (screen !== "playing") return;
      touch = e.pointerType !== "mouse";
      if (touch) {
        if (touching !== null) return;
        touching = e.pointerId;
      } else if (e.button === 0) {
        firing = true;
      }
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* pointer already released; capture is best-effort */
      }
      track(e);
    },
    { signal },
  );
  canvas.addEventListener(
    "pointermove",
    e => {
      if (e.pointerType === "mouse") {
        touch = false;
        track(e);
      } else if (e.pointerId === touching) {
        track(e);
      }
    },
    { signal },
  );
  function release(e: PointerEvent) {
    if (e.pointerType === "mouse") {
      if (e.button === 0 || e.type === "pointercancel") firing = false;
    } else if (e.pointerId === touching) {
      touching = null;
    }
  }
  canvas.addEventListener("pointerup", release, { signal });
  canvas.addEventListener("pointercancel", release, { signal });
  canvas.addEventListener("contextmenu", e => e.preventDefault(), { signal });

  const MOVE_KEYS = new Set([
    "KeyW",
    "KeyA",
    "KeyS",
    "KeyD",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
  ]);
  host.addEventListener(
    "keydown",
    e => {
      if (e.code === "KeyP" || e.code === "Escape") {
        if (screen === "playing") pause();
        else if (screen === "paused") resume();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (screen === "playing" && MOVE_KEYS.has(e.code)) {
        e.preventDefault();
        keys.add(e.code);
      }
    },
    { signal },
  );
  window.addEventListener("keyup", e => keys.delete(e.code), { signal });
  window.addEventListener("blur", () => mode === "waves" && pause(), { signal });
  // A hidden tab stops drawing, which would wreck a benchmark's frame rate.
  document.addEventListener("visibilitychange", () => document.hidden && pause(), { signal });

  fullscreen.addEventListener(
    "click",
    () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void root.requestFullscreen().catch(() => {});
      host.focus({ preventScroll: true });
    },
    { signal },
  );
  document.addEventListener(
    "fullscreenchange",
    () => {
      setText(fullscreen, document.fullscreenElement === root ? "Exit full screen" : "Full screen");
    },
    { signal },
  );

  const resizer = new ResizeObserver(() => {
    renderer.resize();
    // Resizing clears the canvas, so draw again before the browser paints.
    renderer.draw(world, screen !== "menu");
    if (screen === "playing") resetClock();
  });
  resizer.observe(canvas);

  const unmountTuner = mountTuner(
    panelHost,
    // Nobody can play and drag sliders at once. The benchmark plays itself, so
    // it keeps running and shows changes live.
    () => mode === "waves" && pause(),
    () => (tuned ||= rulesChanged()),
  );

  showMenu();
  renderer.engine.runRenderLoop(frame);

  return () => {
    listeners.abort();
    unmountTuner();
    resizer.disconnect();
    renderer.dispose();
    root.remove();
  };
}
