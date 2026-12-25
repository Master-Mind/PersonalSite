// Plays the sounds of both versions. The Rust one runs in an iframe and tells
// the page what to play, so there is only one player and one switch.

/** What `World.heard` counts. The weapons come first, in the order of WEAPONS. */
export const SOUND = { gun: 0, mortar: 1, missile: 2, explosion: 3, hurt: 4, death: 5, pickup: 6 };

const STORAGE_KEY = "2-slop-2-gunner-sound";
const FOLDER = "/assets/2-slop-2-gunner/sounds/";

/**
 * File, volume (evens out how loud the recordings are) and the shortest time
 * between two plays in seconds. Hundreds of deaths at once should sound like a
 * few, not like noise.
 */
const SOUNDS: { file: string; volume: number; gap: number }[] = [];
SOUNDS[SOUND.gun] = { file: "gun.ogg", volume: 0.1, gap: 0.07 };
SOUNDS[SOUND.mortar] = { file: "mortar.ogg", volume: 0.4, gap: 0.08 };
SOUNDS[SOUND.missile] = { file: "missile.wav", volume: 0.2, gap: 0.08 };
SOUNDS[SOUND.explosion] = { file: "explosion.ogg", volume: 0.3, gap: 0.08 };
SOUNDS[SOUND.hurt] = { file: "hurt.ogg", volume: 0.2, gap: 0.08 };
SOUNDS[SOUND.death] = { file: "death.ogg", volume: 0.2, gap: 0.09 };
SOUNDS[SOUND.pickup] = { file: "pickup.ogg", volume: 0.8, gap: 0 };

let on = true;
let context: AudioContext | undefined;
let output: AudioNode;
const buffers: (AudioBuffer | undefined)[] = [];
const last = SOUNDS.map(() => -1);

export function loadSoundSetting() {
  try {
    on = localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    /* storage unavailable */
  }
  return on;
}

export function setSound(next: boolean) {
  on = next;
  if (on) wake();
  else void context?.suspend();
  try {
    localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
  } catch {
    /* storage unavailable */
  }
}

/** Browsers only allow sound after a click, tap or key press. */
export function wakeOnInput(target: EventTarget, signal: AbortSignal) {
  for (const event of ["pointerup", "click", "keydown"]) target.addEventListener(event, wake, { signal });
}

function wake() {
  if (!on || context?.state === "running") return;
  if (!context) {
    context = new AudioContext();
    // Keeps many sounds at once from distorting.
    output = context.createDynamicsCompressor();
    output.connect(context.destination);
    SOUNDS.forEach(async ({ file }, i) => {
      try {
        const response = await fetch(FOLDER + file);
        buffers[i] = await context!.decodeAudioData(await response.arrayBuffer());
      } catch (error) {
        console.warn(`No sound from ${file}`, error);
      }
    });
  }
  void context.resume();
}

/** Plays every sound that was due at least once, given in the order of SOUND. */
export function playSounds(counts: ArrayLike<number>) {
  if (!on || context?.state !== "running") return;
  const now = context.currentTime;
  SOUNDS.forEach(({ volume, gap }, i) => {
    const buffer = buffers[i];
    if (!counts[i] || !buffer || (last[i] >= 0 && now - last[i] < gap)) return;
    last[i] = now;
    const source = context!.createBufferSource();
    source.buffer = buffer;
    // Small changes in pitch make repeats less obvious.
    source.playbackRate.value = 0.92 + Math.random() * 0.16;
    const gain = context!.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(output);
    source.start();
  });
}
