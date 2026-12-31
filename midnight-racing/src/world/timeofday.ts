// world/timeofday.ts — 24h time-of-day system with presets and free slider.
// Pure: no three.js. Drives sun/moon/sky/lighting.

import type { TimeOfDayState } from "../core/state";

export interface TimeOfDayRender {
  /** Sun altitude (-90° to +90°). */
  sunAltitudeDeg: number;
  /** Sun azimuth (0° = east, 90° = south, 180° = west). */
  sunAzimuthDeg: number;
  /** Sun color (0..1 RGB). */
  sunColor: [number, number, number];
  /** Sun intensity (lux). */
  sunIntensity: number;
  /** Moon color. */
  moonColor: [number, number, number];
  /** Moon intensity. */
  moonIntensity: number;
  /** Sky tint (ambient). */
  ambientColor: [number, number, number];
  /** Fog color. */
  fogColor: [number, number, number];
  /** Fog density (0..1). */
  fogDensity: number;
}

/**
 * Compute render parameters from time-of-day state.
 * Perpetual midnight keeps hour=0 but with full night lighting.
 */
export function computeTimeOfDayRender(state: TimeOfDayState): TimeOfDayRender {
  const hour = state.hourOfDay;
  // Sun altitude: -90 at midnight, 0 at sunrise/sunset, +90 at noon (simplified)
  const sunAlt = -90 + 180 * Math.sin((hour / 24) * Math.PI * 2 - Math.PI / 2) * 0.5 + 90;
  const sunAz = (hour / 24) * 360;

  // Day/night factor (0 = night, 1 = day)
  const dayFactor = Math.max(0, Math.sin((hour / 24) * Math.PI * 2 - Math.PI / 2));

  // Sun color: warm at dawn/dusk, white at noon
  const sunColor: [number, number, number] = dayFactor > 0.1
    ? [1, 0.8 + dayFactor * 0.2, 0.6 + dayFactor * 0.4]
    : [0.5, 0.3, 0.2]; // dim red at horizon

  // Sun intensity: peaks at noon, zero at night
  const sunIntensity = dayFactor * 100000; // lux

  // Moon: visible at night
  const moonFactor = 1 - dayFactor;
  const moonColor: [number, number, number] = [0.8, 0.85, 1.0];
  const moonIntensity = moonFactor * 0.3; // relative to sun

  // Ambient: sky color by time
  const ambientColor: [number, number, number] = dayFactor > 0.3
    ? [0.4 + dayFactor * 0.3, 0.5 + dayFactor * 0.3, 0.7 + dayFactor * 0.2]
    : [0.05, 0.08, 0.15]; // deep blue at night

  // Fog: heavier at dawn/dusk
  const fogFactor = Math.max(0, 1 - Math.abs(dayFactor - 0.3) * 3);
  const fogColor: [number, number, number] = [0.6, 0.65, 0.7];
  const fogDensity = 0.01 + fogFactor * 0.02;

  return {
    sunAltitudeDeg: sunAlt,
    sunAzimuthDeg: sunAz,
    sunColor,
    sunIntensity,
    moonColor,
    moonIntensity,
    ambientColor,
    fogColor,
    fogDensity,
  };
}

/**
 * Advance time-of-day by dt seconds.
 */
export function stepTimeOfDay(prev: TimeOfDayState, dt: number): TimeOfDayState {
  if (prev.preset === "perpetual-midnight") {
    return { ...prev, hourOfDay: 0 };
  }
  if (prev.preset === "free") {
    return prev; // user-controlled via slider
  }
  // Auto-advance
  const hourPerSec = 24 / prev.dayLengthSec;
  const newHour = (prev.hourOfDay + dt * hourPerSec) % 24;
  return { ...prev, hourOfDay: newHour };
}
