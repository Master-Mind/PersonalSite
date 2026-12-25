import { BENCHMARK, FRAME_RATE, FRAME_RATE_GRACE, WAVE, waveSize } from "./config";
import type { View, World } from "./world";

/** Timed waves. The next one starts on schedule even if enemies are left. */
export class Waves {
  wave = 0;
  private timer = 0;
  private queued = 0;
  private perSecond = 0;
  private carry = 0;

  update(dt: number, world: World, view: View) {
    this.timer -= dt;
    // Nothing left to fight: don't make the player wait out the clock.
    if (this.wave > 0 && this.queued === 0 && world.count === 0) {
      this.timer = Math.min(this.timer, WAVE.clearDelay);
    }
    if (this.timer <= 0) {
      this.wave++;
      this.timer = WAVE.seconds;
      this.queued += waveSize(this.wave);
      this.perSecond = this.queued / (WAVE.seconds * WAVE.spawnShare);
    }
    if (this.queued > 0) {
      this.carry += this.perSecond * dt;
      const amount = Math.min(this.queued, Math.floor(this.carry));
      this.carry -= amount;
      this.queued -= amount;
      world.spawnAtEdge(view, amount);
    }
  }
}

/** Average frame rate over the last second. */
export class FpsMeter {
  private readonly stamps: number[] = [];

  reset() {
    this.stamps.length = 0;
  }

  /** Records a frame at `now` (ms). Returns null until a full second is known. */
  frame(now: number): number | null {
    const { stamps } = this;
    stamps.push(now);
    // Keep one stamp at or beyond a second ago as the start of the window.
    while (stamps.length > 2 && now - stamps[1] >= 1000) stamps.shift();
    const span = now - stamps[0];
    if (span < 1000) return null;
    return ((stamps.length - 1) * 1000) / span;
  }
}

/** Ends a game that has become too slow, and warns before it does. */
export class FrameRateLimit {
  private tooLowSince: number | null = null;

  reset() {
    this.tooLowSince = null;
  }

  update(now: number, fps: number | null): "fine" | "low" | "failed" {
    // Rounded, so it matches the number on screen.
    const rate = fps === null ? Infinity : Math.round(fps);
    if (rate >= FRAME_RATE.fail) {
      this.tooLowSince = null;
    } else {
      // A single hiccup lowers the average for a second. Wait that out.
      this.tooLowSince ??= now;
      if (now - this.tooLowSince >= FRAME_RATE_GRACE * 1000) return "failed";
    }
    return rate < Math.max(FRAME_RATE.warn, FRAME_RATE.fail) ? "low" : "fine";
  }
}

export interface BenchmarkResult {
  total: number;
  onScreen: number;
  /** True when the enemy limit was reached before the frame rate dropped. */
  full: boolean;
}

/** Keeps adding enemies until the average frame rate falls below the limit. */
export class Benchmark {
  peakTotal = 0;
  peakOnScreen = 0;
  private target = BENCHMARK.start;
  private elapsed = 0;

  update(
    dt: number,
    fps: number | null,
    world: World,
    view: View,
    onScreen: number,
  ): BenchmarkResult | null {
    this.elapsed += dt;
    if (this.elapsed > BENCHMARK.warmup && fps !== null) {
      // A 60 Hz screen that falls to every second refresh really runs at
      // 29.97, so compare the rounded rate or it would stop with half the
      // frame time unused.
      if (Math.round(fps) < BENCHMARK.minFps) return this.result(false);
      this.peakTotal = Math.max(this.peakTotal, world.count);
      this.peakOnScreen = Math.max(this.peakOnScreen, onScreen);
      if (world.count >= world.capacity) return this.result(true);
    }
    this.target += Math.max(BENCHMARK.minGrowth, this.target * BENCHMARK.growth) * dt;
    // Tops up kills as well, so the count only ever climbs.
    const missing = Math.floor(this.target) - world.count;
    if (missing > 0) world.spawnAtEdge(view, missing);
    return null;
  }

  private result(full: boolean): BenchmarkResult {
    return { total: this.peakTotal, onScreen: this.peakOnScreen, full };
  }
}
