import { tuning, type Tuning } from "./config";
import { GROUPS, type Field } from "./tuning-fields";
import defaults from "./tuning.json";

// Where tuning panel changes are kept:
//   npm run dev  written to tuning.json, by scripts/tuning-file.mjs
//   deployed     changed values only, as JSON in this browser's local storage

export const SAVES_TO_FILE = import.meta.env.DEV;

const STORAGE_KEY = "2-slop-2-gunner-tuning";
const DEV_URL = "/__tuning/2-slop-2-gunner";

type Values = Record<string, Record<string, number>>;
const live = tuning as unknown as Values;
/** The checked-in values. In dev, the file as it was when the page loaded. */
const original = defaults as unknown as Values;

/** Calls back with every setting's group, key and panel description. */
export function eachField(visit: (group: string, key: string, field: Field) => void) {
  for (const [group, { fields }] of Object.entries(GROUPS)) {
    for (const [key, field] of Object.entries(fields as Record<string, Field>)) {
      visit(group, key, field);
    }
  }
}

export const getValue = (group: string, key: string) => live[group][key];
export const getOriginal = (group: string, key: string) => original[group][key];

export function setValue(group: string, key: string, value: number) {
  const { min, max, step } = (GROUPS[group as keyof Tuning].fields as Record<string, Field>)[key];
  // Steps are decimal, so rounding removes floating point dust like 0.30000000000000004.
  const digits = Math.max(0, Math.ceil(-Math.log10(step)));
  live[group][key] = Number(Math.min(max, Math.max(min, value)).toFixed(digits));

  // An explosion's inner radius can't be larger than its outer one.
  const values = live[group];
  if (key === "inner") values.outer = Math.max(values.outer, values.inner);
  if (key === "outer") values.inner = Math.min(values.inner, values.outer);
}

export function isChanged(group: string, key: string) {
  return live[group][key] !== original[group][key];
}

export function anyChanged() {
  let changed = false;
  eachField((group, key) => (changed ||= isChanged(group, key)));
  return changed;
}

/** Like `anyChanged`, for runs that shouldn't count. Volumes don't affect those. */
export function rulesChanged() {
  let changed = false;
  eachField((group, key) => (changed ||= group !== "sounds" && isChanged(group, key)));
  return changed;
}

export function resetAll() {
  eachField((group, key) => (live[group][key] = original[group][key]));
}

/** Every setting, formatted exactly like tuning.json. */
export const toJson = () => JSON.stringify(tuning, null, 2) + "\n";

/** Applies this browser's saved changes on top of the checked-in values. */
export function loadSaved() {
  if (SAVES_TO_FILE) return;
  let saved: Partial<Values> | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    /* storage unavailable, or not JSON: carry on with the defaults */
  }
  // Start clean, since the page can be left and opened again without a reload.
  resetAll();
  if (typeof saved !== "object" || saved === null) return;
  eachField((group, key) => {
    const value = saved[group]?.[key];
    if (typeof value === "number" && Number.isFinite(value)) setValue(group, key, value);
  });
}

/** Saves the current values. Rejects with a readable message if that fails. */
export async function save() {
  if (SAVES_TO_FILE) {
    const response = await fetch(DEV_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: toJson(),
      keepalive: true,
    });
    if (!response.ok) throw new Error((await response.text()) || response.statusText);
    return;
  }
  const changes: Values = {};
  eachField((group, key) => {
    if (isChanged(group, key)) (changes[group] ??= {})[key] = live[group][key];
  });
  if (Object.keys(changes).length === 0) localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, JSON.stringify(changes));
}
