// ai/wingman.ts — Crew Wingman state machines: Scout, Drafter, Blocker.
// Each has cooldown, effect duration, and state transitions. Pure: no three.js.

export type WingmanRole = "scout" | "drafter" | "blocker";

export type WingmanStateKind =
  | "idle"
  | "scanning" | "marking"            // Scout
  | "positioning" | "slipstreaming" | "releasing"  // Drafter
  | "wingmanPositioning" | "intercepting" | "recovering";  // Blocker

export interface WingmanState {
  role: WingmanRole;
  kind: WingmanStateKind;
  /** Time remaining in current state (s). */
  timeInState: number;
  /** Cooldown remaining (s). */
  cooldownRemaining: number;
  /** Effect strength (0..1). */
  effectStrength: number;
  /** For Scout: marked shortcut path id, if any. */
  shortcutId: string | null;
}

export interface WingmanConfig {
  role: WingmanRole;
  /** Total cooldown between activations (s). */
  cooldown: number;
  /** Duration of active effect (s). */
  duration: number;
  /** Positioning time before effect kicks in (s). */
  positionTime: number;
}

export const WINGMAN_CONFIGS: Record<WingmanRole, WingmanConfig> = {
  scout:   { role: "scout",   cooldown: 30, duration: 15, positionTime: 2 },
  drafter: { role: "drafter", cooldown: 20, duration: 8,  positionTime: 3 },
  blocker: { role: "blocker", cooldown: 45, duration: 10, positionTime: 2 },
};

export function createWingmanState(role: WingmanRole): WingmanState {
  return {
    role,
    kind: "idle",
    timeInState: 0,
    cooldownRemaining: 0,
    effectStrength: 0,
    shortcutId: null,
  };
}

export interface WingmanContext {
  /** Player speed (m/s). */
  playerSpeedMps: number;
  /** Rival behind player (m, negative = behind). */
  rivalBehindM: number | null;
  /** Is there a shortcut available nearby? */
  shortcutAvailable: boolean;
  /** Shortcut id if available. */
  shortcutId: string | null;
}

/**
 * Activate a wingman. Returns false if on cooldown.
 */
export function tryActivate(state: WingmanState): WingmanState {
  if (state.cooldownRemaining > 0) return state;
  const kind: WingmanStateKind =
    state.role === "scout"   ? "scanning" :
    state.role === "drafter" ? "positioning" :
                               "wingmanPositioning";
  return { ...state, kind, timeInState: 0, effectStrength: 0 };
}

/**
 * Advance wingman state machine.
 */
export function stepWingman(
  prev: WingmanState,
  config: WingmanConfig,
  ctx: WingmanContext,
  dt: number,
): WingmanState {
  // Cooldown ticks regardless
  let cooldownRemaining = Math.max(0, prev.cooldownRemaining - dt);
  let kind = prev.kind;
  let timeInState = prev.timeInState + dt;
  let effectStrength = prev.effectStrength;
  let shortcutId = prev.shortcutId;

  switch (kind) {
    case "idle":
      // Nothing
      break;

    // --- Scout ---
    case "scanning": {
      if (ctx.shortcutAvailable) {
        kind = "marking";
        timeInState = 0;
        shortcutId = ctx.shortcutId;
      } else if (timeInState > 3) {
        // No shortcut found, go to cooldown
        cooldownRemaining = config.cooldown;
        kind = "idle";
        timeInState = 0;
      }
      break;
    }
    case "marking": {
      effectStrength = Math.min(1, timeInState / 0.5); // fade in
      if (timeInState > config.duration) {
        effectStrength = 0;
        cooldownRemaining = config.cooldown;
        kind = "idle";
        shortcutId = null;
      }
      break;
    }

    // --- Drafter ---
    case "positioning": {
      effectStrength = timeInState / config.positionTime;
      if (timeInState > config.positionTime) {
        kind = "slipstreaming";
        timeInState = 0;
      }
      break;
    }
    case "slipstreaming": {
      effectStrength = 1;
      if (timeInState > config.duration) {
        kind = "releasing";
        timeInState = 0;
      }
      break;
    }
    case "releasing": {
      effectStrength = Math.max(0, 1 - timeInState / 0.5);
      if (timeInState > 0.5) {
        cooldownRemaining = config.cooldown;
        kind = "idle";
        effectStrength = 0;
      }
      break;
    }

    // --- Blocker ---
    case "wingmanPositioning": {
      if (ctx.rivalBehindM !== null && ctx.rivalBehindM < -10) {
        kind = "intercepting";
        timeInState = 0;
      } else if (timeInState > 5) {
        // No rival to block
        cooldownRemaining = config.cooldown;
        kind = "idle";
      }
      break;
    }
    case "intercepting": {
      effectStrength = Math.min(1, timeInState / 0.5);
      if (timeInState > config.duration) {
        kind = "recovering";
        timeInState = 0;
      }
      break;
    }
    case "recovering": {
      effectStrength = Math.max(0, 1 - timeInState / 1.0);
      if (timeInState > 1.0) {
        cooldownRemaining = config.cooldown;
        kind = "idle";
        effectStrength = 0;
      }
      break;
    }
  }

  return { ...prev, kind, timeInState, cooldownRemaining, effectStrength, shortcutId };
}

/**
 * Get the active effect of a wingman (for physics/audio/UI consumption).
 */
export interface WingmanEffect {
  /** Slipstream: drag reduction (0..0.15). */
  slipstreamDragReduction: number;
  /** Nitrous refill rate boost (per second). */
  nitrousRefillBoost: number;
  /** Rival behind: slowdown multiplier applied to rival (0.85-1.0). */
  rivalSlowdown: number;
  /** Shortcut path to highlight (id or null). */
  shortcutPath: string | null;
}

export function getWingmanEffect(state: WingmanState): WingmanEffect {
  const e = state.effectStrength;
  if (state.role === "scout" && state.kind === "marking") {
    return {
      slipstreamDragReduction: 0,
      nitrousRefillBoost: 0,
      rivalSlowdown: 1,
      shortcutPath: state.shortcutId,
    };
  }
  if (state.role === "drafter" && (state.kind === "slipstreaming" || state.kind === "releasing")) {
    return {
      slipstreamDragReduction: 0.15 * e,
      nitrousRefillBoost: 0.2 * e,
      rivalSlowdown: 1,
      shortcutPath: null,
    };
  }
  if (state.role === "blocker" && (state.kind === "intercepting" || state.kind === "recovering")) {
    return {
      slipstreamDragReduction: 0,
      nitrousRefillBoost: 0,
      rivalSlowdown: 1 - 0.15 * e, // rival behind slowed to 85%
      shortcutPath: null,
    };
  }
  return {
    slipstreamDragReduction: 0,
    nitrousRefillBoost: 0,
    rivalSlowdown: 1,
    shortcutPath: null,
  };
}
