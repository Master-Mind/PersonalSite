// The last benchmark of each version in this browser, for the comparison table.

export type Version = "js" | "rust";

export interface BenchmarkReport {
  /** Most enemies at once, and most of them on screen. */
  total: number;
  onScreen: number;
  /** Milliseconds per frame at the end: game rules, then everything else. */
  rulesMs: number;
  drawingMs: number;
  /** Size of the picture in pixels. */
  width: number;
  height: number;
  /** The settings were changed in the tuning panel. */
  tuned: boolean;
}

export type Results = Partial<Record<Version, BenchmarkReport>>;

// Goes up when the game's drawing changes, because old times don't compare.
const STORAGE_KEY = "2-slop-2-gunner-results-2";

export function loadResults(): Results {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    const results: Results = {};
    for (const version of ["js", "rust"] as const) {
      if (typeof saved?.[version]?.total === "number") results[version] = saved[version];
    }
    return results;
  } catch {
    return {};
  }
}

export function saveResults(results: Results) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(results));
  } catch {
    /* storage unavailable */
  }
}
