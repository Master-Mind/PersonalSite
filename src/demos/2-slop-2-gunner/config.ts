// Tuning values. Distances are in world units; one unit is one CSS pixel on
// screen (see viewFor in render.ts), so an enemy is about 20 pixels wide.

export const MAX_ENEMIES = 1 << 18;

export const PLAYER = {
  radius: 9,
  speed: 190,
  hp: 100,
  /** Seconds of immunity after a hit. */
  invuln: 0.5,
};

export const ENEMY = {
  radius: 9,
  /** Enemies push apart to this distance: about half a sprite, so they overlap. */
  spacing: 11,
  speed: 52,
  hp: 20,
  touchDamage: 5,
  /** Seconds to recover fully from a 100% slow. */
  recover: 2.5,
};

export type WeaponId = "gun" | "mortar" | "missile";
export const WEAPONS: WeaponId[] = ["gun", "mortar", "missile"];

export const WEAPON_NAMES: Record<WeaponId, string> = {
  gun: "Machine gun",
  mortar: "Mortar",
  missile: "Missile",
};

/** Shots per second at level 1. */
export const BASE_RATE: Record<WeaponId, number> = { gun: 10, mortar: 1.2, missile: 1 };
/** Extra fire rate per level above 1, as a fraction of the base rate. */
export const RATE_PER_LEVEL = 0.35;

export const BULLET = { speed: 900, radius: 3, damage: 10, life: 1.1, spread: 0.07 };

export interface Blast {
  /** Full damage inside this radius. */
  inner: number;
  /** Damage tapers to zero at this radius. */
  outer: number;
  damage: number;
}

export const MORTAR = {
  blast: { inner: 40, outer: 95, damage: 60 } as Blast,
  /** Flight time is base + distance * perUnit. */
  flightBase: 0.55,
  flightPerUnit: 1 / 900,
  arcBase: 60,
  arcPerUnit: 0.3,
};

export const MISSILE = {
  blast: { inner: 30, outer: 75, damage: 60 } as Blast,
  speed: 330,
  cruise: 85,
  climbTime: 0.45,
  /** Starts diving this far from the cursor. */
  diveDistance: 150,
  /** Radians per second, plus turnGrowth for each second in flight. */
  turn: 4,
  turnGrowth: 5,
  life: 5,
};

export const PICKUP = {
  radius: 12,
  every: 5,
  max: 6,
  first: 2.5,
};

export const WAVE = {
  seconds: 20,
  /** Share of the wave spent spawning. */
  spawnShare: 0.6,
  /** Shortest wait before the next wave once the field is clear. */
  clearDelay: 2,
};

export function waveSize(wave: number) {
  return Math.round(100 * 1.4 ** (wave - 1));
}

export const BENCHMARK = {
  start: 500,
  /** Target count grows by this fraction every second. */
  growth: 0.12,
  minGrowth: 150,
  minFps: 30,
  /** Seconds ignored at the start while shaders compile. */
  warmup: 2,
};
