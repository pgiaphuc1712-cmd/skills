// physics/surface.ts — Surface friction table. Pure, no imports.
// Multipliers from RESEARCH.md §2.7 (starting points; marked tune).
import type { Weather } from "../core/state";

export type SurfaceKind = "asphalt" | "wetAsphalt" | "snow" | "gravel" | "ice";

export interface SurfaceProfile {
  kind: SurfaceKind;
  /** Grip multiplier vs dry asphalt (1.0). */
  muScale: number;
  /** Drift-ness: higher = later peak slip angle, easier to slide. */
  driftiness: number;
  /** Tire audio timbre index (mapped to filter bands in audio engine). */
  audioTimbre: number;
}

/** Base profiles at 0°C. Weather/state mods applied at lookup time. */
export const SURFACE_PROFILES: Record<SurfaceKind, SurfaceProfile> = {
  asphalt:     { kind: "asphalt",     muScale: 1.00, driftiness: 1.0, audioTimbre: 0.0 },
  wetAsphalt:  { kind: "wetAsphalt",  muScale: 0.62, driftiness: 1.4, audioTimbre: 0.2 },
  snow:        { kind: "snow",        muScale: 0.42, driftiness: 1.8, audioTimbre: 0.5 },
  gravel:      { kind: "gravel",      muScale: 0.52, driftiness: 1.6, audioTimbre: 0.7 },
  ice:         { kind: "ice",         muScale: 0.20, driftiness: 2.2, audioTimbre: 0.9 },
};

/** Weather modulates asphalt → wet → ice. Snow/gravel independent. */
export function surfaceFor(weather: Weather, temperatureC: number): SurfaceProfile {
  if (weather === "storm" && temperatureC <= -1) return SURFACE_PROFILES.ice;
  if (weather === "storm" || weather === "rain") return SURFACE_PROFILES.wetAsphalt;
  if (weather === "snow") return SURFACE_PROFILES.snow;
  if (weather === "fog") return SURFACE_PROFILES.wetAsphalt; // condensation film
  return SURFACE_PROFILES.asphalt;
}

/** Blend two surfaces smoothly (e.g., edge of a gravel patch). Returns a virtual profile. */
export function blendSurfaces(a: SurfaceProfile, b: SurfaceProfile, t: number): SurfaceProfile {
  return {
    kind: t < 0.5 ? a.kind : b.kind,
    muScale:     a.muScale     * (1 - t) + b.muScale     * t,
    driftiness:  a.driftiness  * (1 - t) + b.driftiness  * t,
    audioTimbre: a.audioTimbre * (1 - t) + b.audioTimbre * t,
  };
}
