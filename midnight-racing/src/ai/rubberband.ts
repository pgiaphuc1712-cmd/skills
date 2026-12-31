// ai/rubberband.ts — Hybrid catch-up: dead zone + skill band + power band.
// Carbon lesson: visible rubber-banding feels unfair; dead zone near player hides it.
// Pure: no three.js, no imports.

export interface RubberBandConfig {
  /** Dead zone radius (m). No effect within. */
  deadZoneM: number;
  /** Skill band: how much to scale rival skill (0.85-1.15 typical). */
  skillBandMin: number;
  skillBandMax: number;
  /** Power band: only if skill saturates. ±5% typical. */
  powerBandMin: number;
  powerBandMax: number;
  /** First-place penalty: leader gets negative band but never below this. */
  leaderFloor: number;
  /** Disable banding until first corner cleared (race start). */
  disableUntilFirstCorner: boolean;
}

export const DEFAULT_RB_CONFIG: RubberBandConfig = {
  deadZoneM: 40,
  skillBandMin: 0.85,
  skillBandMax: 1.15,
  powerBandMin: 0.95,
  powerBandMax: 1.05,
  leaderFloor: 0.90,
  disableUntilFirstCorner: true,
};

export interface RubberBandState {
  /** Current skill multiplier for this rival (0.85-1.15). */
  skillMult: number;
  /** Current power multiplier (0.95-1.05). */
  powerMult: number;
  /** Has first corner been cleared? */
  firstCornerCleared: boolean;
}

export function createRubberBandState(): RubberBandState {
  return { skillMult: 1, powerMult: 1, firstCornerCleared: false };
}

/**
 * Update rubber-band multipliers based on gap to player.
 * @param gapM Signed gap: + means rival is ahead, − means behind.
 * @param isFirstCornerCleared Whether race start phase is over.
 * @param config Rubber-band tuning.
 */
export function stepRubberBand(
  prev: RubberBandState,
  gapM: number,
  isFirstCornerCleared: boolean,
  config: RubberBandConfig,
): RubberBandState {
  // Disable until first corner
  if (config.disableUntilFirstCorner && !isFirstCornerCleared) {
    return { ...prev, firstCornerCleared: false, skillMult: 1, powerMult: 1 };
  }

  const absGap = Math.abs(gapM);

  // Dead zone: no effect
  if (absGap < config.deadZoneM) {
    return { ...prev, firstCornerCleared: true, skillMult: 1, powerMult: 1 };
  }

  // Beyond dead zone: linear skill band by gap
  const gapFrac = Math.min(1, (absGap - config.deadZoneM) / 100); // saturate at 100 m beyond dead zone
  // Rival ahead (gapM > 0): slow them down (skill → skillBandMin)
  // Rival behind (gapM < 0): speed them up (skill → skillBandMax)
  const skillTarget = gapM > 0
    ? 1 - gapFrac * (1 - config.skillBandMin)   // 1.0 → 0.85
    : 1 + gapFrac * (config.skillBandMax - 1);  // 1.0 → 1.15

  // First-place rule: if rival is leader (gap > 0), apply floor
  const skillMult = gapM > 0
    ? Math.max(config.leaderFloor, skillTarget)
    : skillTarget;

  // Power band: only if skill saturates
  let powerMult = 1;
  if (skillMult >= config.skillBandMax || skillMult <= config.skillBandMin) {
    powerMult = gapM > 0 ? config.powerBandMin : config.powerBandMax;
  }

  // Smooth transition
  const smoothSkill = prev.skillMult + (skillMult - prev.skillMult) * 0.1;
  const smoothPower = prev.powerMult + (powerMult - prev.powerMult) * 0.1;

  return {
    ...prev,
    firstCornerCleared: true,
    skillMult: smoothSkill,
    powerMult: smoothPower,
  };
}

/**
 * Apply rubber-band multipliers to driver params.
 * Returns adjusted targetTopSpeed and brakeDecel.
 */
export function applyRubberBand(
  targetTopSpeed: number,
  brakeDecel: number,
  rb: RubberBandState,
): { targetTopSpeed: number; brakeDecel: number } {
  return {
    targetTopSpeed: targetTopSpeed * rb.skillMult * rb.powerMult,
    brakeDecel: brakeDecel * rb.skillMult,
  };
}
