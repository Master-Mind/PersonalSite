import {
  BULLET_RADIUS,
  ENEMY,
  GUN,
  LAUNCH,
  MAX_ENEMIES,
  MISSILE,
  MORTAR,
  PICKUP,
  PICKUP_RADIUS,
  PLAYER,
  PLAYER_RADIUS,
  WEAPON,
  WEAPONS,
  type Blast,
  type WeaponId,
} from "./config";
import { WrapGrid } from "./grid";
import { SOUND } from "./sound";

// All game rules live here, on a flat plane: x is screen right, y is "into"
// the screen, and z (height) only matters for things in the air. Nothing in
// this file knows about Babylon.js.

const MAX_BULLETS = 4096;
const MAX_CORPSES = 6000;
const MAX_PARTICLES = 6000;
const GRAVITY = 620;
/** Height that shots leave the gun at. */
export const MUZZLE_Z = 10;

export interface View {
  /** Half the visible width and depth of ground, in world units. */
  halfW: number;
  halfD: number;
}

export interface Input {
  /** Movement direction, length 0 to 1. */
  moveX: number;
  moveY: number;
  /** Ground point the weapons aim at. */
  aimX: number;
  aimY: number;
  fire: boolean;
}

export interface Shell {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  age: number;
  flight: number;
  arc: number;
  x: number;
  y: number;
  z: number;
}

export interface Missile {
  x: number;
  y: number;
  z: number;
  vz: number;
  heading: number;
  age: number;
}

export interface Pickup {
  x: number;
  y: number;
  kind: WeaponId;
  age: number;
}

export interface Flash {
  x: number;
  y: number;
  size: number;
  age: number;
}

export const SMOKE = 0;
export const SPARK = 1;
/** The first of four, one per alien color. */
export const SPLAT = 2;

export const FLASH_TIME = 0.5;

/** Kind (0 to 2, slow to fast) and color (0 to 3) of the alien with this seed. */
export const alienKind = (seed: number) => Math.min(2, Math.floor(seed * 3));
export const alienColor = (seed: number) => Math.floor(seed * 96) % 4;

/** Small seeded generator, so benchmark runs start out the same way. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random number from a normal distribution with mean 0 and deviation 1. */
function normal(random: () => number) {
  const size = Math.sqrt(-2 * Math.log(1 - random()));
  return size * Math.cos(random() * Math.PI * 2);
}

/** Damage at distance d: flat inside `inner`, then tapering to zero at `outer`. */
export function blastDamage(blast: Blast, d: number) {
  if (d <= blast.inner) return blast.damage;
  if (d >= blast.outer) return 0;
  return (blast.damage * (blast.outer - d)) / (blast.outer - blast.inner);
}

export class World {
  readonly random: () => number;
  readonly grid: WrapGrid;
  readonly capacity: number;

  // Player
  px = 0;
  py = 0;
  hp = PLAYER.hp;
  invuln = 0;
  invincible = false;
  moving = false;
  aimX = 1;
  aimY = 0;

  // Weapons: level 0 means not found yet.
  readonly level: Record<WeaponId, number> = {
    gun: GUN.startLevel,
    mortar: MORTAR.startLevel,
    missile: MISSILE.startLevel,
  };
  private readonly cooldown: Record<WeaponId, number> = { gun: 0, mortar: 0, missile: 0 };

  // Enemies, one slot per enemy across these arrays. Dead ones are swept out
  // at the end of each step by moving the last enemy into their slot.
  count = 0;
  readonly ex: Float32Array;
  readonly ey: Float32Array;
  readonly ehp: Float32Array;
  /** 0 upright, 1 flat on the ground. Also how much the enemy is slowed. */
  readonly etilt: Float32Array;
  readonly eflash: Float32Array;
  /** Fixed random number per enemy, for speed and animation variety. */
  readonly eseed: Float32Array;
  private deaths = 0;

  // Bullets
  bullets = 0;
  readonly bx = new Float32Array(MAX_BULLETS);
  readonly by = new Float32Array(MAX_BULLETS);
  readonly bvx = new Float32Array(MAX_BULLETS);
  readonly bvy = new Float32Array(MAX_BULLETS);
  readonly blife = new Float32Array(MAX_BULLETS);

  // Killed enemies, thrown into the air. They are only decoration once airborne.
  corpses = 0;
  private corpseSlot = 0;
  readonly cx = new Float32Array(MAX_CORPSES);
  readonly cy = new Float32Array(MAX_CORPSES);
  readonly cz = new Float32Array(MAX_CORPSES);
  readonly cvx = new Float32Array(MAX_CORPSES);
  readonly cvy = new Float32Array(MAX_CORPSES);
  readonly cvz = new Float32Array(MAX_CORPSES);
  readonly cspin = new Float32Array(MAX_CORPSES);
  readonly cseed = new Float32Array(MAX_CORPSES);
  readonly cage = new Float32Array(MAX_CORPSES);

  // Particles
  particles = 0;
  private particleSlot = 0;
  readonly qx = new Float32Array(MAX_PARTICLES);
  readonly qy = new Float32Array(MAX_PARTICLES);
  readonly qz = new Float32Array(MAX_PARTICLES);
  readonly qvx = new Float32Array(MAX_PARTICLES);
  readonly qvy = new Float32Array(MAX_PARTICLES);
  readonly qvz = new Float32Array(MAX_PARTICLES);
  readonly qlife = new Float32Array(MAX_PARTICLES);
  readonly qmax = new Float32Array(MAX_PARTICLES);
  readonly qsize = new Float32Array(MAX_PARTICLES);
  readonly qkind = new Uint8Array(MAX_PARTICLES);

  shells: Shell[] = [];
  missiles: Missile[] = [];
  pickups: Pickup[] = [];
  flashes: Flash[] = [];
  private pickupTimer = PICKUP.first;
  private pickupsSpawned = 0;

  time = 0;
  kills = 0;
  shake = 0;
  /** How often each sound was due. Whoever plays them resets it. */
  readonly heard = new Uint32Array(7);

  constructor(seed = 1, capacity = MAX_ENEMIES) {
    this.random = mulberry32(seed);
    this.capacity = capacity;
    this.grid = new WrapGrid(capacity);
    this.ex = new Float32Array(capacity);
    this.ey = new Float32Array(capacity);
    this.ehp = new Float32Array(capacity);
    this.etilt = new Float32Array(capacity);
    this.eflash = new Float32Array(capacity);
    this.eseed = new Float32Array(capacity);
  }

  step(dt: number, input: Input, view: View) {
    this.time += dt;
    this.aimX = input.aimX;
    this.aimY = input.aimY;
    this.movePlayer(dt, input);
    this.moveEnemies(dt);
    this.grid.rebuild(this.ex, this.ey, this.count, ENEMY.spacing);
    this.grid.separate(this.ex, this.ey, this.count, ENEMY.spacing, 0.4);
    this.fireWeapons(dt, input.fire);
    this.moveBullets(dt);
    this.moveShells(dt);
    this.moveMissiles(dt);
    this.updatePickups(dt, view);
    this.moveCorpses(dt);
    this.moveParticles(dt);
    this.sweepDead();
    this.shake = Math.max(0, this.shake - dt * 2.5);
  }

  // ---- Player ------------------------------------------------------------

  private movePlayer(dt: number, input: Input) {
    let { moveX, moveY } = input;
    const length = Math.hypot(moveX, moveY);
    if (length > 1) {
      moveX /= length;
      moveY /= length;
    }
    this.moving = length > 0.05;
    this.px += moveX * PLAYER.speed * dt;
    this.py += moveY * PLAYER.speed * dt;
    this.invuln = Math.max(0, this.invuln - dt);
  }

  private hurtPlayer() {
    if (this.invuln > 0) return;
    this.invuln = PLAYER.invuln;
    if (this.invincible) return;
    this.hp = Math.max(0, this.hp - ENEMY.touchDamage);
    this.shake = Math.max(this.shake, 0.5);
  }

  // ---- Enemies -----------------------------------------------------------

  /** Adds one enemy. Returns false when the arrays are full. */
  spawnEnemy(x: number, y: number) {
    if (this.count >= this.capacity) return false;
    const i = this.count++;
    this.ex[i] = x;
    this.ey[i] = y;
    this.etilt[i] = 0;
    this.eflash[i] = 0;
    this.eseed[i] = this.random();
    // At least a tenth of the average, since the curve has no lower end.
    const variation = 1 + (ENEMY.hpSpread / 100) * normal(this.random);
    this.ehp[i] = ENEMY.hp * Math.max(0.1, variation);
    return true;
  }

  /** Random ground point just outside the view, up to `depth` further out. */
  edgePoint(view: View, depth: number): [number, number] {
    const r = this.random;
    // The extra room at the near edge hides the full height of a sprite.
    const margin = 2 + ENEMY.radius * 2;
    const w = view.halfW + margin + r() * depth;
    const far = view.halfD + margin + r() * depth;
    const near = view.halfD + 5 + ENEMY.radius * 5 + r() * depth;
    const t = r() * (4 * w + 2 * (far + near));
    if (t < 2 * w) return [this.px - w + t, this.py + far];
    if (t < 4 * w) return [this.px - w + (t - 2 * w), this.py - near];
    const side = t - 4 * w;
    const tall = far + near;
    if (side < tall) return [this.px - w, this.py - near + side];
    return [this.px + w, this.py - near + (side - tall)];
  }

  spawnAtEdge(view: View, amount: number) {
    // Big batches get a deeper strip so they don't all land on one line.
    const depth = Math.min(500, 20 + amount * 0.5);
    for (let k = 0; k < amount; k++) {
      const [x, y] = this.edgePoint(view, depth);
      if (!this.spawnEnemy(x, y)) return;
    }
  }

  private moveEnemies(dt: number) {
    const { ex, ey, etilt, eflash, eseed, px, py, count } = this;
    const touch = PLAYER_RADIUS + ENEMY.radius;
    // Stop a little inside touching distance, so contact keeps registering.
    const block = touch - 3;
    const recover = dt / ENEMY.recover;
    let touched = false;
    for (let i = 0; i < count; i++) {
      const dx = px - ex[i];
      const dy = py - ey[i];
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const tilt = etilt[i];
      const walk = ENEMY.speed * (0.8 + 0.4 * eseed[i]) * (1 - tilt) * dt;
      if (d < block) {
        // The player wades through instead of being covered up.
        const out = (d - block) / d;
        ex[i] += dx * out;
        ey[i] += dy * out;
      } else {
        const f = Math.min(walk, d - block) / d;
        ex[i] += dx * f;
        ey[i] += dy * f;
      }
      if (d < touch) touched = true;
      if (tilt > 0) etilt[i] = Math.max(0, tilt - recover);
      if (eflash[i] > 0) eflash[i] = Math.max(0, eflash[i] - dt * 8);
    }
    if (touched) this.hurtPlayer();
  }

  private sweepDead() {
    if (this.deaths === 0) return;
    const { ex, ey, ehp, etilt, eflash, eseed } = this;
    let i = 0;
    while (i < this.count) {
      if (ehp[i] > 0) {
        i++;
        continue;
      }
      const last = --this.count;
      ex[i] = ex[last];
      ey[i] = ey[last];
      ehp[i] = ehp[last];
      etilt[i] = etilt[last];
      eflash[i] = eflash[last];
      eseed[i] = eseed[last];
    }
    this.deaths = 0;
  }

  /** Counts a kill and throws the body in the direction (dx, dy). */
  private kill(enemy: number, dx: number, dy: number) {
    this.heard[SOUND.death]++;
    this.kills++;
    this.deaths++;

    const i = this.corpseSlot;
    this.corpseSlot = (i + 1) % MAX_CORPSES;
    this.corpses = Math.max(this.corpses, i + 1);
    const r = this.random;
    // How far health went below zero, as a share of the average health. The
    // limit keeps extreme settings from throwing bodies up for minutes.
    const overkill = -this.ehp[enemy] / ENEMY.hp;
    const scale = Math.min(30, Math.pow(overkill, LAUNCH.exponent));
    const height = LAUNCH.height * scale * (0.6 + r() * 0.8);
    const distance = LAUNCH.distance * scale * (0.6 + r() * 0.8);
    const angle = dx !== 0 || dy !== 0 ? Math.atan2(dy, dx) : r() * Math.PI * 2;
    const start = 6;
    const up = Math.sqrt(2 * GRAVITY * height);
    // Time in the air, so that it lands at the right distance.
    const airtime = (up + Math.sqrt(up * up + 2 * GRAVITY * start)) / GRAVITY;
    const out = distance / airtime;
    this.cx[i] = this.ex[enemy];
    this.cy[i] = this.ey[enemy];
    this.cz[i] = start;
    this.cseed[i] = this.eseed[enemy];
    this.cvx[i] = Math.cos(angle) * out;
    this.cvy[i] = Math.sin(angle) * out;
    this.cvz[i] = up;
    this.cspin[i] = (r() < 0.5 ? -1 : 1) * (9 + r() * 12);
    // Starts at a tiny age: 0 marks an empty slot.
    this.cage[i] = 1e-3;
  }

  // ---- Weapons -----------------------------------------------------------

  fireRate(weapon: WeaponId) {
    const level = this.level[weapon];
    return level === 0 ? 0 : WEAPON[weapon].rate * (1 + PICKUP.rateBonus * (level - 1));
  }

  private fireWeapons(dt: number, firing: boolean) {
    for (const weapon of WEAPONS) {
      const rate = this.fireRate(weapon);
      this.cooldown[weapon] -= dt;
      if (!firing || rate === 0) {
        this.cooldown[weapon] = Math.max(0, this.cooldown[weapon]);
        continue;
      }
      while (this.cooldown[weapon] <= 0) {
        if (weapon === "gun") this.shootBullet();
        else if (weapon === "mortar") this.launchShell();
        else this.launchMissile();
        this.heard[SOUND[weapon]]++;
        this.cooldown[weapon] += 1 / rate;
      }
    }
  }

  private shootBullet() {
    if (this.bullets >= MAX_BULLETS) return;
    const angle =
      Math.atan2(this.aimY - this.py, this.aimX - this.px) +
      (this.random() - 0.5) * GUN.spread;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const i = this.bullets++;
    this.bx[i] = this.px + c * 6;
    this.by[i] = this.py + s * 6;
    this.bvx[i] = c * GUN.speed;
    this.bvy[i] = s * GUN.speed;
    this.blife[i] = GUN.life;
  }

  private launchShell() {
    const d = Math.hypot(this.aimX - this.px, this.aimY - this.py);
    this.shells.push({
      x0: this.px,
      y0: this.py,
      x1: this.aimX,
      y1: this.aimY,
      age: 0,
      flight: MORTAR.launchTime + d / MORTAR.speed,
      arc: MORTAR.arcBase + d * MORTAR.arcPerUnit,
      x: this.px,
      y: this.py,
      z: MUZZLE_Z,
    });
  }

  private launchMissile() {
    this.missiles.push({
      x: this.px,
      y: this.py,
      z: MUZZLE_Z,
      vz: 0,
      // Leaves off to one side so the curve toward the cursor shows.
      heading:
        Math.atan2(this.aimY - this.py, this.aimX - this.px) + (this.random() - 0.5) * 1.6,
      age: 0,
    });
  }

  private moveBullets(dt: number) {
    const { bx, by, bvx, bvy, blife, ehp, eflash } = this;
    for (let i = this.bullets - 1; i >= 0; i--) {
      const nx = bx[i] + bvx[i] * dt;
      const ny = by[i] + bvy[i] * dt;
      const hit = this.firstHit(bx[i], by[i], nx, ny, ENEMY.radius + BULLET_RADIUS);
      blife[i] -= dt;
      if (hit !== -1) {
        ehp[hit] -= GUN.damage;
        eflash[hit] = 1;
        if (ehp[hit] <= 0) this.kill(hit, bvx[i], bvy[i]);
        else this.heard[SOUND.hurt]++;
      }
      if (hit !== -1 || blife[i] <= 0) {
        const last = --this.bullets;
        bx[i] = bx[last];
        by[i] = by[last];
        bvx[i] = bvx[last];
        bvy[i] = bvy[last];
        blife[i] = blife[last];
      } else {
        bx[i] = nx;
        by[i] = ny;
      }
    }
  }

  /**
   * First living enemy touched while moving from one point to another. Checking
   * the whole path stops fast shots from skipping over enemies between frames.
   */
  firstHit(x0: number, y0: number, x1: number, y1: number, r: number) {
    const { ex, ey, ehp, grid } = this;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const a = dx * dx + dy * dy || 1e-9;
    // Enemies can be nudged slightly out of the cell they were filed under.
    const pad = r + ENEMY.spacing / 2;
    const cx0 = Math.floor((Math.min(x0, x1) - pad) / grid.size);
    const cx1 = Math.floor((Math.max(x0, x1) + pad) / grid.size);
    const cy0 = Math.floor((Math.min(y0, y1) - pad) / grid.size);
    const cy1 = Math.floor((Math.max(y0, y1) + pad) / grid.size);
    let best = -1;
    let bestT = Infinity;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let j = grid.head[grid.cell(cx, cy)]; j !== -1; j = grid.next[j]) {
          if (ehp[j] <= 0) continue;
          const fx = x0 - ex[j];
          const fy = y0 - ey[j];
          const c = fx * fx + fy * fy - r * r;
          let t = 0;
          if (c > 0) {
            const b = fx * dx + fy * dy;
            if (b >= 0) continue;
            const disc = b * b - a * c;
            if (disc < 0) continue;
            t = (-b - Math.sqrt(disc)) / a;
            if (t > 1) continue;
          }
          if (t < bestT) {
            bestT = t;
            best = j;
          }
        }
      }
    }
    return best;
  }

  private moveShells(dt: number) {
    this.shells = this.shells.filter(s => {
      s.age += dt;
      const t = Math.min(1, s.age / s.flight);
      s.x = s.x0 + (s.x1 - s.x0) * t;
      s.y = s.y0 + (s.y1 - s.y0) * t;
      s.z = MUZZLE_Z * (1 - t) + 4 * s.arc * t * (1 - t);
      if (t < 1) return true;
      this.explode(s.x, s.y, MORTAR);
      return false;
    });
  }

  private moveMissiles(dt: number) {
    this.missiles = this.missiles.filter(m => {
      m.age += dt;
      // Steer toward wherever the cursor is now, turning harder with age so a
      // missile can't circle the cursor forever.
      const dx = this.aimX - m.x;
      const dy = this.aimY - m.y;
      const d = Math.hypot(dx, dy);
      let turn = Math.atan2(dy, dx) - m.heading;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      const limit = (MISSILE.turn + MISSILE.turnGrowth * m.age) * dt;
      m.heading += Math.max(-limit, Math.min(limit, turn));
      const stride = Math.min(MISSILE.speed * dt, d);
      const x0 = m.x;
      const y0 = m.y;
      m.x += Math.cos(m.heading) * stride;
      m.y += Math.sin(m.heading) * stride;

      const climb = Math.sin((Math.min(1, m.age / MISSILE.climbTime) * Math.PI) / 2);
      const expiry = Math.min(1, Math.max(0, (MISSILE.life - m.age) / 0.4));
      const height = MISSILE.cruise * Math.min(climb, d / MISSILE.diveDistance, expiry);
      const z = m.age < MISSILE.climbTime ? Math.max(MUZZLE_Z, height) : height;
      m.vz = dt > 0 ? (z - m.z) / dt : 0;
      m.z = z;

      if (this.random() < dt * 40) this.addParticle(SMOKE, m.x, m.y, m.z, 0, 0, 8, 0.4, 9);

      const low = m.age > MISSILE.climbTime && m.z < 16;
      const landed = d <= stride + 1 && m.age > 0.2;
      const hit = low && this.firstHit(x0, y0, m.x, m.y, ENEMY.radius + 4) !== -1;
      if (!landed && !hit && m.age < MISSILE.life) return true;
      this.explode(m.x, m.y, MISSILE);
      return false;
    });
  }

  // ---- Explosions --------------------------------------------------------

  explode(x: number, y: number, blast: Blast) {
    const { ex, ey, ehp, etilt, eflash, grid } = this;
    const pad = blast.outer + ENEMY.spacing / 2;
    const cx0 = Math.floor((x - pad) / grid.size);
    const cx1 = Math.floor((x + pad) / grid.size);
    const cy0 = Math.floor((y - pad) / grid.size);
    const cy1 = Math.floor((y + pad) / grid.size);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let i = grid.head[grid.cell(cx, cy)]; i !== -1; i = grid.next[i]) {
          if (ehp[i] <= 0) continue;
          const dx = ex[i] - x;
          const dy = ey[i] - y;
          const d = Math.sqrt(dx * dx + dy * dy);
          const damage = blastDamage(blast, d);
          if (damage <= 0) continue;
          // Share of current health lost: this is both the slow and the tilt.
          const share = damage / ehp[i];
          ehp[i] -= damage;
          if (ehp[i] <= 0) {
            this.kill(i, dx, dy);
          } else {
            etilt[i] = Math.max(etilt[i], share);
            eflash[i] = 1;
          }
        }
      }
    }

    this.heard[SOUND.explosion]++;
    this.flashes.push({ x, y, size: blast.inner * 3, age: 0 });
    const puffs = 14;
    for (let k = 0; k < puffs; k++) {
      const angle = (k / puffs) * Math.PI * 2 + this.random() * 0.4;
      const speed = blast.outer * (1.2 + this.random() * 0.9);
      this.addParticle(
        SMOKE,
        x + Math.cos(angle) * 10,
        y + Math.sin(angle) * 10,
        8,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        20 + this.random() * 50,
        0.45 + this.random() * 0.3,
        18 + this.random() * 14,
      );
    }
    this.sparks(x, y, 10, 220);
    this.shake = Math.min(1, this.shake + 0.22);
  }

  private moveCorpses(dt: number) {
    const { cx, cy, cz, cvx, cvy, cvz, cage } = this;
    for (let i = 0; i < this.corpses; i++) {
      if (cage[i] === 0) continue;
      cage[i] += dt;
      cvz[i] -= GRAVITY * dt;
      cx[i] += cvx[i] * dt;
      cy[i] += cvy[i] * dt;
      cz[i] += cvz[i] * dt;
      if (cz[i] <= 0) {
        cage[i] = 0;
        this.splat(cx[i], cy[i], 6, this.cseed[i], 26);
      }
    }
  }

  // ---- Particles ---------------------------------------------------------

  private addParticle(
    kind: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
  ) {
    const i = this.particleSlot;
    this.particleSlot = (i + 1) % MAX_PARTICLES;
    this.particles = Math.max(this.particles, i + 1);
    this.qkind[i] = kind;
    this.qx[i] = x;
    this.qy[i] = y;
    this.qz[i] = z;
    this.qvx[i] = vx;
    this.qvy[i] = vy;
    this.qvz[i] = vz;
    this.qlife[i] = life;
    this.qmax[i] = life;
    this.qsize[i] = size;
  }

  /** Bits of alien flying apart, in the color of the one with this seed. */
  private splat(x: number, y: number, z: number, seed: number, size: number) {
    this.addParticle(SPLAT + alienColor(seed), x, y, z, 0, 0, 0, 0.35, size);
  }

  /** Sparks flying in all directions. */
  private sparks(x: number, y: number, amount: number, speed: number) {
    const r = this.random;
    for (let k = 0; k < amount; k++) {
      const angle = r() * Math.PI * 2;
      const s = speed * (0.4 + r() * 0.6);
      this.addParticle(
        SPARK,
        x,
        y,
        10,
        Math.cos(angle) * s,
        Math.sin(angle) * s,
        60 + r() * 120,
        0.3 + r() * 0.25,
        5,
      );
    }
  }

  private moveParticles(dt: number) {
    const { qx, qy, qz, qvx, qvy, qvz, qlife, qkind } = this;
    const drag = Math.exp(-5 * dt);
    for (let i = 0; i < this.particles; i++) {
      if (qlife[i] <= 0) continue;
      qlife[i] = Math.max(0, qlife[i] - dt);
      qx[i] += qvx[i] * dt;
      qy[i] += qvy[i] * dt;
      qz[i] = Math.max(2, qz[i] + qvz[i] * dt);
      if (qkind[i] === SMOKE) {
        qvx[i] *= drag;
        qvy[i] *= drag;
      } else if (qkind[i] === SPARK) {
        qvz[i] -= GRAVITY * dt;
      }
    }
    if (this.flashes.length > 0) {
      for (const f of this.flashes) f.age += dt;
      this.flashes = this.flashes.filter(f => f.age < FLASH_TIME);
    }
  }

  // ---- Pickups -----------------------------------------------------------

  private updatePickups(dt: number, view: View) {
    this.pickupTimer -= dt;
    if (this.pickupTimer <= 0) {
      this.pickupTimer = PICKUP.every;
      if (this.pickups.length < PICKUP.max) {
        const [x, y] = this.edgePoint(view, 60);
        // The first two unlock the explosives, then it's random.
        const n = this.pickupsSpawned++;
        const kind =
          n === 0 ? "mortar" : n === 1 ? "missile" : WEAPONS[Math.floor(this.random() * 3)];
        this.pickups.push({ x, y, kind, age: 0 });
      }
    }

    const reach = PLAYER_RADIUS + PICKUP_RADIUS;
    const farX = view.halfW * 2.5;
    const farY = view.halfD * 2.5;
    this.pickups = this.pickups.filter(p => {
      p.age += dt;
      const dx = p.x - this.px;
      const dy = p.y - this.py;
      if (dx * dx + dy * dy < reach * reach) {
        this.level[p.kind]++;
        this.heard[SOUND.pickup]++;
        this.sparks(p.x, p.y, 12, 120);
        return false;
      }
      // Drop ones left far behind so new ones can appear nearby.
      return Math.abs(dx) < farX && Math.abs(dy) < farY;
    });
  }
}
