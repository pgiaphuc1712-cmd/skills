// data/modes.ts — 7 race mode definitions.
// Real data: rules, scoring, win conditions.

import type { RaceMode } from "../core/state";

export interface ModeDefinition {
  mode: RaceMode;
  name: string;
  description: string;
  /** Number of laps (0 for point-to-point). */
  laps: number;
  /** Traffic enabled? */
  traffic: boolean;
  /** Scoring type. */
  scoring: "time" | "position" | "driftScore" | "proximity" | "none";
  /** Win condition description. */
  winCondition: string;
}

export const MODES: ModeDefinition[] = [
  {
    mode: "freeRoam",
    name: "Free Roam",
    description: "Open world exploration with traffic.",
    laps: 0,
    traffic: true,
    scoring: "none",
    winCondition: "Explore at will.",
  },
  {
    mode: "sprint",
    name: "Sprint",
    description: "Point-to-point race through traffic.",
    laps: 1,
    traffic: true,
    scoring: "position",
    winCondition: "First to finish.",
  },
  {
    mode: "circuit",
    name: "Circuit",
    description: "Multi-lap race on closed circuit.",
    laps: 3,
    traffic: false,
    scoring: "position",
    winCondition: "First after N laps.",
  },
  {
    mode: "drift",
    name: "Drift",
    description: "Score points in drift zones.",
    laps: 0,
    traffic: false,
    scoring: "driftScore",
    winCondition: "Highest drift score.",
  },
  {
    mode: "canyonDuel",
    name: "Canyon Duel",
    description: "1v1 proximity scoring duel.",
    laps: 1,
    traffic: false,
    scoring: "proximity",
    winCondition: "Win duel (gap + proximity).",
  },
  {
    mode: "highwayBattle",
    name: "Highway Battle",
    description: "High-speed battle with traffic and Nitrous.",
    laps: 1,
    traffic: true,
    scoring: "position",
    winCondition: "First to finish.",
  },
  {
    mode: "photo",
    name: "Photo Mode",
    description: "Path-traced stills with free camera.",
    laps: 0,
    traffic: false,
    scoring: "none",
    winCondition: "N/A (stills).",
  },
];

/**
 * Get mode definition by mode id.
 */
export function getModeDefinition(mode: RaceMode): ModeDefinition | undefined {
  return MODES.find(m => m.mode === mode);
}
