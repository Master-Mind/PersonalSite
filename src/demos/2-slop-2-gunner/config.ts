import defaults from "./tuning.json";

// Settings live in tuning.json. Distances are in world units; one unit is one
// CSS pixel on screen (see `resize` in render.ts), so an enemy is about 20
// pixels wide. The tuning panel edits these objects in place, so read them
// where they are used rather than copying values out at startup.

export type Tuning = typeof defaults;

export const tuning: Tuning = structuredClone(defaults);

export const WAVE = tuning.waves;
export const ENEMY = tuning.enemy;
export const LAUNCH = tuning.launch;
export const PLAYER = tuning.player;
export const PICKUP = tuning.pickups;
export const GUN = tuning.gun;
export const MORTAR = tuning.mortar;
export const MISSILE = tuning.missile;
export const FRAME_RATE = tuning.frameRate;
/** Volumes in percent. */
export const VOLUME = tuning.sounds;

export type WeaponId = "gun" | "mortar" | "missile";
export const WEAPONS: WeaponId[] = ["gun", "mortar", "missile"];
export const WEAPON = { gun: GUN, mortar: MORTAR, missile: MISSILE };

export const WEAPON_NAMES: Record<WeaponId, string> = {
  gun: "Machine gun",
  mortar: "Mortar",
  missile: "Missile",
};

/** The part of a weapon that describes its explosion. */
export interface Blast {
  /** Full damage inside this radius. */
  inner: number;
  /** Damage tapers to zero at this radius. */
  outer: number;
  damage: number;
}

export function waveSize(wave: number) {
  return Math.min(MAX_ENEMIES, Math.round(WAVE.first * WAVE.growth ** (wave - 1)));
}

// Fixed values, tied to the sprites or to memory rather than to game feel.

export const MAX_ENEMIES = 1 << 18;
export const PLAYER_RADIUS = 9;
export const PICKUP_RADIUS = 12;
export const BULLET_RADIUS = 3;

/** Seconds the frame rate has to stay too low before the game is over. */
export const FRAME_RATE_GRACE = 1.5;

export const BENCHMARK = {
  start: 500,
  /** Target count grows by this fraction every second. */
  growth: 0.12,
  minGrowth: 150,
  minFps: 30,
  /** Seconds ignored at the start while shaders compile. */
  warmup: 2,
};
