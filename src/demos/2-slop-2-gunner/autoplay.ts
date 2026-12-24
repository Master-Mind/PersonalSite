import type { Input, Pickup, View, World } from "./world";

// The benchmark's player. A small state machine:
//   kite      hold ground and shoot, backing off when enemies get close
//   grab      run for a nearby pickup
//   breakout  surrounded: push through for a moment, toward a pickup if there
//             is one, otherwise wherever the crowd is thinnest

export type AutoState = "kite" | "grab" | "breakout";

const SECTORS = 16;
const NEAR = 80;
const DODGE = 150;
const FAR = 260;
const THINK_EVERY = 0.1;
const BINS = 16;

export class AutoPlayer {
  state: AutoState = "kite";
  readonly input: Input = { moveX: 0, moveY: 0, aimX: 1, aimY: 0, fire: true };

  private thinkTimer = 0;
  private stateTimer = 0;
  private target: Pickup | null = null;
  private heading = 0;
  // What is in each direction: enemies close by, a danger score that rises
  // steeply with closeness, and enemies in the wider area.
  private readonly near = new Float32Array(SECTORS);
  private readonly danger = new Float32Array(SECTORS);
  private readonly far = new Float32Array(SECTORS);
  private readonly bins = new Int32Array(BINS * BINS);

  update(dt: number, world: World, view: View): Input {
    this.stateTimer -= dt;
    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = THINK_EVERY;
      this.look(world, view);
      this.chooseState(world);
    }
    this.move(world);
    return this.input;
  }

  private look(world: World, view: View) {
    const { ex, ey, count, px, py } = world;
    const { near, danger, far, bins } = this;
    near.fill(0);
    danger.fill(0);
    far.fill(0);
    bins.fill(0);
    for (let i = 0; i < count; i++) {
      const dx = ex[i] - px;
      const dy = ey[i] - py;
      const bx = Math.floor(((dx / view.halfW + 1) * BINS) / 2);
      const by = Math.floor(((dy / view.halfD + 1) * BINS) / 2);
      if (bx >= 0 && by >= 0 && bx < BINS && by < BINS) bins[by * BINS + bx]++;
      const d2 = dx * dx + dy * dy;
      if (d2 > FAR * FAR) continue;
      const s = sectorOf(Math.atan2(dy, dx));
      far[s]++;
      if (d2 < NEAR * NEAR) near[s]++;
      if (d2 < DODGE * DODGE) danger[s] += (1 - Math.sqrt(d2) / DODGE) ** 2;
    }

    // Aim at the busiest part of the screen.
    let best = 0;
    for (let b = 1; b < bins.length; b++) if (bins[b] > bins[best]) best = b;
    if (bins[best] > 0) {
      const bx = (((best % BINS) + 0.5) * 2) / BINS - 1;
      const by = ((Math.floor(best / BINS) + 0.5) * 2) / BINS - 1;
      this.input.aimX = px + bx * view.halfW;
      this.input.aimY = py + by * view.halfD;
    }
  }

  private chooseState(world: World) {
    if (this.state === "breakout" && this.stateTimer > 0) return;

    let blocked = 0;
    for (let s = 0; s < SECTORS; s++) if (this.near[s] > 0) blocked++;
    if (blocked >= SECTORS * 0.7) {
      this.state = "breakout";
      this.stateTimer = 0.9;
      const pickup = this.nearestPickup(world, () => true);
      this.heading = pickup
        ? Math.atan2(pickup.y - world.py, pickup.x - world.px)
        : angleOf(this.thinnest());
      return;
    }

    this.target = this.nearestPickup(world, angle => this.near[sectorOf(angle)] === 0);
    this.state = this.target ? "grab" : "kite";
  }

  private nearestPickup(world: World, reachable: (angle: number) => boolean) {
    let best: Pickup | null = null;
    let bestD = Infinity;
    for (const p of world.pickups) {
      const dx = p.x - world.px;
      const dy = p.y - world.py;
      const d = Math.hypot(dx, dy);
      if (d < bestD && reachable(Math.atan2(dy, dx))) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private move(world: World) {
    const { input, target } = this;
    if (this.state === "grab" && target) {
      this.heading = this.steer(Math.atan2(target.y - world.py, target.x - world.px));
    } else if (this.state === "kite") {
      let danger = 0;
      for (let s = 0; s < SECTORS; s++) danger += this.danger[s];
      if (danger < 0.1) {
        input.moveX = 0;
        input.moveY = 0;
        return;
      }
      this.heading = this.steer(angleOf(this.thinnest()));
    }
    input.moveX = Math.cos(this.heading);
    input.moveY = Math.sin(this.heading);
  }

  /** Closest safe direction to the wanted one. */
  private steer(wanted: number) {
    let best = wanted;
    let bestCost = Infinity;
    for (let s = 0; s < SECTORS; s++) {
      const angle = angleOf(s);
      let cost = 1 - Math.cos(angle - wanted);
      for (let k = -2; k <= 2; k++) {
        cost += (3 - Math.abs(k)) * this.danger[(s + k + SECTORS) % SECTORS] * 2;
      }
      if (cost < bestCost) {
        bestCost = cost;
        best = angle;
      }
    }
    return best;
  }

  /** Direction with the fewest enemies, counting its neighbors too. */
  private thinnest() {
    let best = 0;
    let bestCost = Infinity;
    for (let s = 0; s < SECTORS; s++) {
      let cost = 0;
      for (let k = -2; k <= 2; k++) {
        const n = (s + k + SECTORS) % SECTORS;
        cost += (3 - Math.abs(k)) * (this.danger[n] * 20 + this.far[n]);
      }
      // Slight preference for carrying on the same way, to avoid jitter.
      cost += 1 - Math.cos(angleOf(s) - this.heading);
      if (cost < bestCost) {
        bestCost = cost;
        best = s;
      }
    }
    return best;
  }
}

function sectorOf(angle: number) {
  return ((Math.round((angle / (Math.PI * 2)) * SECTORS) % SECTORS) + SECTORS) % SECTORS;
}

function angleOf(sector: number) {
  return (sector / SECTORS) * Math.PI * 2;
}
