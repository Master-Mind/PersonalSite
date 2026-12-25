import type { Tuning } from "./config";

// How each setting in tuning.json appears in the tuning panel. If one is added
// there but not here, the editor's type checking marks it (the site build
// doesn't check types) and the panel leaves it out.

export interface Field {
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

type Groups = {
  [G in keyof Tuning]: { title: string; fields: Record<keyof Tuning[G], Field> };
};

const field = (label: string, min: number, max: number, step: number, unit?: string): Field => ({
  label,
  min,
  max,
  step,
  unit,
});

const startLevel = field("Starting level (0 = must be found)", 0, 20, 1);
const rate = (max: number) => field("Fire rate at level 1", 0.1, max, 0.1, "shots/s");
const inner = field("Full damage radius", 0, 300, 1);
const volume = (label: string) => field(label, 0, 300, 5, "%");
const outer = field("Outer damage radius", 5, 300, 1);

export const GROUPS: Groups = {
  waves: {
    title: "Waves",
    fields: {
      first: field("Enemies in wave 1", 1, 5000, 1),
      growth: field("Growth per wave", 1, 3, 0.01, "×"),
      seconds: field("Time between waves", 3, 120, 1, "s"),
      spawnShare: field("Share of that time spent spawning", 0.05, 1, 0.05),
      clearDelay: field("Wait after clearing the field", 0, 30, 0.5, "s"),
    },
  },
  enemy: {
    title: "Enemies",
    fields: {
      speed: field("Speed", 0, 400, 1),
      hp: field("Average health (new enemies)", 1, 1000, 1),
      hpSpread: field("Health variation (standard deviation)", 0, 100, 1, "%"),
      touchDamage: field("Touch damage", 0, 100, 1),
      radius: field("Size (radius)", 3, 40, 1),
      spacing: field("Crowd spacing", 3, 60, 1),
      recover: field("Recovery from a full slow", 0.1, 20, 0.1, "s"),
    },
  },
  launch: {
    title: "Killed enemies",
    // Overkill is the damage beyond what it took. At 100% it equals the average
    // health of an enemy.
    fields: {
      height: field("Height at 100% overkill", 0, 500, 5),
      distance: field("Distance at 100% overkill", 0, 1000, 5),
      exponent: field("Overkill exponent (0 = always the same)", 0, 3, 0.05),
    },
  },
  player: {
    title: "Player",
    fields: {
      speed: field("Speed", 20, 600, 5),
      hp: field("Health (next run)", 1, 2000, 1),
      invuln: field("Immunity after a hit", 0, 5, 0.05, "s"),
    },
  },
  pickups: {
    title: "Pickups",
    fields: {
      first: field("First one appears after", 0, 60, 0.5, "s"),
      every: field("Then one every", 0.5, 60, 0.5, "s"),
      max: field("Most on the map at once", 0, 50, 1),
      rateBonus: field("Extra fire rate per level", 0, 3, 0.05, "× base"),
    },
  },
  gun: {
    title: "Machine gun",
    fields: {
      startLevel,
      rate: rate(60),
      damage: field("Damage", 1, 500, 1),
      speed: field("Bullet speed", 100, 3000, 10),
      life: field("Bullet lifetime", 0.1, 5, 0.1, "s"),
      spread: field("Spread", 0, 1.5, 0.01, "rad"),
    },
  },
  mortar: {
    title: "Mortar",
    fields: {
      startLevel,
      rate: rate(20),
      damage: field("Damage", 1, 1000, 1),
      inner,
      outer,
      speed: field("Shell speed", 100, 3000, 10),
      launchTime: field("Extra time in the air", 0, 3, 0.05, "s"),
      arcBase: field("Arc height", 0, 400, 5),
      arcPerUnit: field("Extra height with distance", 0, 2, 0.05),
    },
  },
  missile: {
    title: "Missile",
    fields: {
      startLevel,
      rate: rate(20),
      damage: field("Damage", 1, 1000, 1),
      inner,
      outer,
      speed: field("Speed", 50, 1500, 10),
      turn: field("Turn rate", 0.5, 20, 0.5, "rad/s"),
      turnGrowth: field("Turn rate gained in flight", 0, 20, 0.5, "rad/s²"),
      cruise: field("Cruising height", 0, 300, 5),
      climbTime: field("Climb time", 0.05, 3, 0.05, "s"),
      diveDistance: field("Dives this far from the cursor", 10, 600, 10),
      life: field("Longest flight", 1, 20, 0.5, "s"),
    },
  },
  frameRate: {
    title: "Frame rate",
    fields: {
      warn: field("Warn below", 0, 120, 1, "FPS"),
      fail: field("Game over below (0 = never)", 0, 120, 1, "FPS"),
    },
  },
  sounds: {
    title: "Sound volumes",
    fields: {
      all: volume("All sounds"),
      gun: volume("Machine gun"),
      mortar: volume("Mortar launch"),
      missile: volume("Missile launch"),
      explosion: volume("Explosion"),
      hurt: volume("Enemy hit"),
      death: volume("Enemy death"),
      pickup: volume("Pickup"),
    },
  },
};
