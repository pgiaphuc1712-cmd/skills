// ai/canyon.ts — Canyon Duel proximity scoring.
// Pure: no three.js. Scores based on gap, lateral distance, and closing speed.

export interface CanyonProximityState {
  /** Current proximity score (accumulated). */
  score: number;
  /** Current gap to rival (m). */
  gapM: number;
  /** Current lateral offset from rival (m). */
  lateralM: number;
  /** Current closing speed (m/s, + = approaching). */
  closingSpeed: number;
  /** Is player in "danger zone" (very close)? */
  dangerZone: boolean;
  /** Consecutive frames in close proximity (for bonus multiplier). */
  closeFrames: number;
  /** Nitrous refill rate (per second, from proximity). */
  nitrousRefillRate: number;
}

export interface CanyonProximityConfig {
  /** Weight for gap component (lower gap = higher score). */
  gapWeight: number;
  /** Weight for lateral component (lower lateral = higher score). */
  lateralWeight: number;
  /** Weight for closing speed component (higher closing = higher score). */
  closingWeight: number;
  /** Max distance for scoring (beyond this, no score). */
  maxScoreDistance: number;
  /** Danger zone threshold (m). */
  dangerThreshold: number;
  /** Base nitrous refill rate at max proximity (per second). */
  nitrousRate: number;
  /** Bonus multiplier for consecutive close frames. */
  consecutiveBonus: number;
}

export const DEFAULT_CANYON_CONFIG: CanyonProximityConfig = {
  gapWeight: 0.5,
  lateralWeight: 0.3,
  closingWeight: 0.2,
  maxScoreDistance: 40,
  dangerThreshold: 3,
  nitrousRate: 0.15,
  consecutiveBonus: 0.1,
};

export function createCanyonProximityState(): CanyonProximityState {
  return {
    score: 0,
    gapM: 50,
    lateralM: 5,
    closingSpeed: 0,
    dangerZone: false,
    closeFrames: 0,
    nitrousRefillRate: 0,
  };
}

/**
 * Update canyon proximity scoring.
 * @param prev Previous state.
 * @param playerPos Player position (x, y, z).
 * @param rivalPos Rival position (x, y, z).
 * @param playerVel Player velocity (vx, vy, vz).
 * @param rivalVel Rival velocity (vx, vy, vz).
 * @param config Proximity config.
 * @param dt Time step (s).
 */
export function stepCanyonProximity(
  prev: CanyonProximityState,
  playerPos: { x: number; y: number; z: number },
  rivalPos: { x: number; y: number; z: number },
  playerVel: { x: number; y: number; z: number },
  rivalVel: { x: number; y: number; z: number },
  config: CanyonProximityConfig,
  dt: number,
): CanyonProximityState {
  // Compute 3D gap
  const dx = rivalPos.x - playerPos.x;
  const dy = rivalPos.y - playerPos.y;
  const dz = rivalPos.z - playerPos.z;
  const gap = Math.sqrt(dx * dx + dy * dy + dz * dz);

  // Lateral offset (perpendicular to forward direction — simplified as horizontal distance)
  const lateral = Math.sqrt(dx * dx + dz * dz);

  // Closing speed (dot product of velocity difference with gap direction)
  const relVx = rivalVel.x - playerVel.x;
  const relVy = rivalVel.y - playerVel.y;
  const relVz = rivalVel.z - playerVel.z;
  const closingSpeed = gap > 0.01
    ? -(relVx * dx + relVy * dy + relVz * dz) / gap // negative = approaching
    : 0;

  // Score components (only if within max distance)
  let scoreDelta = 0;
  let nitrousRate = 0;

  if (gap < config.maxScoreDistance) {
    const gapScore = (1 - gap / config.maxScoreDistance) * config.gapWeight;
    const lateralScore = (1 - Math.min(1, lateral / config.maxScoreDistance)) * config.lateralWeight;
    const closingScore = Math.max(0, closingSpeed / 10) * config.closingWeight; // normalize

    const baseScore = (gapScore + lateralScore + closingScore) * 100 * dt;

    // Consecutive bonus
    const closeFrames = gap < config.dangerThreshold * 2
      ? prev.closeFrames + 1
      : 0;
    const bonusMult = 1 + closeFrames * config.consecutiveBonus;

    scoreDelta = baseScore * bonusMult;

    // Nitrous refill (only when close)
    const proximityFrac = 1 - gap / config.maxScoreDistance;
    nitrousRate = config.nitrousRate * proximityFrac;
  }

  const dangerZone = gap < config.dangerThreshold;
  const closeFrames = gap < config.dangerThreshold * 2
    ? prev.closeFrames + 1
    : Math.max(0, prev.closeFrames - 1);

  return {
    score: prev.score + scoreDelta,
    gapM: gap,
    lateralM: lateral,
    closingSpeed,
    dangerZone,
    closeFrames,
    nitrousRefillRate: nitrousRate,
  };
}

/**
 * Format proximity score for HUD.
 */
export function formatProximityScore(state: CanyonProximityState): {
  score: number;
  gap: string;
  status: "danger" | "close" | "far";
} {
  const status = state.dangerZone ? "danger" : state.gapM < 10 ? "close" : "far";
  return {
    score: Math.round(state.score),
    gap: `${state.gapM.toFixed(1)}m`,
    status,
  };
}
