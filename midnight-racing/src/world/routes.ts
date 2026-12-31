// world/routes.ts — Event route definitions for 7 modes.
// Pure: no three.js. Drives AI spawning, scoring, and HUD.

import type { RaceMode } from "../core/state";
import type { Vec2 } from "../ai/spline";

export interface RouteDefinition {
  id: string;
  mode: RaceMode;
  /** Biome where this route lives. */
  biome: "urban" | "highway" | "canyon";
  /** Control points for the route spline (world coords). */
  controlPoints: Vec2[];
  /** Total laps (0 for point-to-point). */
  laps: number;
  /** Route length (m, precomputed from spline). */
  lengthM: number;
  /** Difficulty (1-5). */
  difficulty: number;
  /** Traffic density (0..1). */
  trafficDensity: number;
  /** Canyon duel: proximity scoring weights. */
  canyonWeights?: { gap: number; lateral: number; closing: number };
  /** Drift zones (start/end arc lengths, if mode === "drift"). */
  driftZones?: { startS: number; endS: number }[];
  /** Reward (currency). */
  reward: number;
}

/** Sample routes (placeholder data; real routes loaded from JSON). */
export const SAMPLE_ROUTES: RouteDefinition[] = [
  {
    id: "urban-sprint-1",
    mode: "sprint",
    biome: "urban",
    controlPoints: [
      { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 50 }, { x: 300, y: 50 },
    ],
    laps: 1,
    lengthM: 320,
    difficulty: 1,
    trafficDensity: 0.3,
    reward: 500,
  },
  {
    id: "urban-circuit-1",
    mode: "circuit",
    biome: "urban",
    controlPoints: [
      { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 },
    ],
    laps: 3,
    lengthM: 400,
    difficulty: 2,
    trafficDensity: 0.5,
    reward: 800,
  },
  {
    id: "highway-battle-1",
    mode: "highwayBattle",
    biome: "highway",
    controlPoints: [
      { x: 0, y: 0 }, { x: 500, y: 0 }, { x: 1000, y: 100 }, { x: 1500, y: 100 },
    ],
    laps: 1,
    lengthM: 1550,
    difficulty: 3,
    trafficDensity: 0.7,
    reward: 1200,
  },
  {
    id: "canyon-duel-1",
    mode: "canyonDuel",
    biome: "canyon",
    controlPoints: [
      { x: 0, y: 0 }, { x: 100, y: 50 }, { x: 200, y: 100 }, { x: 300, y: 150 },
    ],
    laps: 1,
    lengthM: 350,
    difficulty: 4,
    trafficDensity: 0,
    canyonWeights: { gap: 0.5, lateral: 0.3, closing: 0.2 },
    reward: 1500,
  },
  {
    id: "drift-zone-1",
    mode: "drift",
    biome: "canyon",
    controlPoints: [
      { x: 0, y: 0 }, { x: 50, y: 50 }, { x: 100, y: 0 }, { x: 150, y: 50 }, { x: 200, y: 0 },
    ],
    laps: 0,
    lengthM: 250,
    difficulty: 2,
    trafficDensity: 0,
    driftZones: [
      { startS: 50, endS: 100 },
      { startS: 150, endS: 200 },
    ],
    reward: 600,
  },
];

/**
 * Get routes for a specific mode.
 */
export function getRoutesByMode(mode: RaceMode): RouteDefinition[] {
  return SAMPLE_ROUTES.filter(r => r.mode === mode);
}

/**
 * Get a route by id.
 */
export function getRouteById(id: string): RouteDefinition | undefined {
  return SAMPLE_ROUTES.find(r => r.id === id);
}
