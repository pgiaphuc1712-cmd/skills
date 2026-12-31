// core/save.ts — Progression persistence via localStorage.
// Pure: no three.js, no DOM (uses global localStorage).

import type { AppProgression } from "./state";
import { DEFAULT_PROGRESSION } from "./state";

const SAVE_KEY = "midnight-racing-progression";

/**
 * Load progression from localStorage.
 */
export function loadProgression(): AppProgression {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return { ...DEFAULT_PROGRESSION };
    const parsed = JSON.parse(raw) as Partial<AppProgression>;
    return {
      currency: parsed.currency ?? 0,
      unlockedCars: parsed.unlockedCars ?? ["vesper-k04"],
      ownedCars: parsed.ownedCars ?? ["vesper-k04"],
      activeCar: parsed.activeCar ?? "vesper-k04",
      crew: parsed.crew ?? { scout: null, drafter: null, blocker: null },
      territoryProgress: parsed.territoryProgress ?? 0,
    };
  } catch {
    return { ...DEFAULT_PROGRESSION };
  }
}

/**
 * Save progression to localStorage.
 */
export function saveProgression(prog: AppProgression): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(prog));
  } catch (e) {
    console.error("Failed to save progression:", e);
  }
}

/**
 * Clear saved progression (for testing/debug).
 */
export function clearProgression(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch (e) {
    console.error("Failed to clear progression:", e);
  }
}
