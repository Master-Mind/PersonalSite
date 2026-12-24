// The JavaScript version's rules and sprite list, driven the same way as
// src/lib.rs drives the Rust ones. Bundled by compare.mjs.

import { AutoPlayer } from "../../../src/demos/2-slop-2-gunner/autoplay";
import { Benchmark, Waves } from "../../../src/demos/2-slop-2-gunner/modes";
import { Renderer } from "../../../src/demos/2-slop-2-gunner/render";
import { World } from "../../../src/demos/2-slop-2-gunner/world";

const view = { halfW: 460, halfD: 345 / 0.57735 };

export function createRun(seed: number, mode: "waves" | "benchmark") {
  const world = new World(seed);
  world.invincible = mode === "benchmark";
  const bot = new AutoPlayer();
  const waves = new Waves();
  const bench = new Benchmark();
  // Only the part of the renderer that builds the sprite list. The rest needs
  // a graphics context.
  const renderer = Object.create(Renderer.prototype);
  Object.assign(renderer, { view, used: 0, enemiesOnScreen: 0, data: new Float32Array(8 << 19) });

  return {
    world,
    step(dt: number) {
      const input = bot.update(dt, world, view);
      if (mode === "waves") waves.update(dt, world, view);
      else bench.update(dt, null, world, view, renderer.enemiesOnScreen);
      world.step(dt, input, view);
    },
    fill() {
      renderer.fill(world, true);
    },
    onScreen: () => renderer.enemiesOnScreen as number,
    sprites: () => renderer.data.subarray(0, renderer.used * 8) as Float32Array,
  };
}
