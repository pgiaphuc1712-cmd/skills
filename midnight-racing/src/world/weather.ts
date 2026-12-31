// world/weather.ts — Weather state machine with smooth transitions.
// Pure: no three.js. Drives audio/environment modulation.

import type { Weather, WeatherState } from "../core/state";

export interface WeatherTransition {
  /** Duration of transition (s). */
  duration: number;
  /** Intermediate weather (optional, for chaining). */
  intermediate: Weather | null;
}

/** Transition durations (tune). */
export const WEATHER_TRANSITIONS: Record<string, WeatherTransition> = {
  "clear->overcast": { duration: 60, intermediate: null },
  "overcast->rain":  { duration: 30, intermediate: null },
  "rain->storm":     { duration: 20, intermediate: null },
  "storm->rain":     { duration: 40, intermediate: null },
  "rain->clear":     { duration: 50, intermediate: "overcast" },
  "clear->snow":     { duration: 45, intermediate: "overcast" },
  "snow->clear":     { duration: 60, intermediate: "overcast" },
  "clear->fog":      { duration: 30, intermediate: null },
  "fog->clear":      { duration: 40, intermediate: null },
};

export function getTransitionKey(from: Weather, to: Weather): string {
  return `${from}->${to}`;
}

/**
 * Advance weather state toward target.
 * @param prev Current weather state.
 * @param dt Time step (s).
 */
export function stepWeather(prev: WeatherState, dt: number): WeatherState {
  if (prev.current === prev.target) {
    return { ...prev, transition: 1 };
  }
  const key = getTransitionKey(prev.current, prev.target);
  const trans = WEATHER_TRANSITIONS[key] ?? { duration: 30, intermediate: null };
  const transitionStep = dt / trans.duration;
  const transition = Math.min(1, prev.transition + transitionStep);

  if (transition >= 1) {
    // Reached target
    if (trans.intermediate && prev.current !== trans.intermediate) {
      // Chain through intermediate
      return { ...prev, current: trans.intermediate, target: prev.target, transition: 0, intensity: 0 };
    }
    return { ...prev, current: prev.target, transition: 1, intensity: weatherIntensity(prev.target) };
  }

  // Intermediate intensity ramp
  const intensity = prev.intensity + (weatherIntensity(prev.target) - prev.intensity) * transitionStep;
  return { ...prev, transition, intensity };
}

/** Target intensity for a weather state (0..1). */
export function weatherIntensity(w: Weather): number {
  switch (w) {
    case "clear":    return 0;
    case "overcast": return 0.2;
    case "fog":      return 0.6;
    case "rain":     return 0.8;
    case "storm":    return 1.0;
    case "snow":     return 0.7;
    default:         return 0;
  }
}

/** Audio modulation by weather (tire noise, rain, thunder). */
export function weatherAudioMod(w: Weather, intensity: number): { rainVolume: number; thunderProb: number; tireFilterFreq: number } {
  switch (w) {
    case "rain":
      return { rainVolume: 0.4 * intensity, thunderProb: 0, tireFilterFreq: 3000 - 500 * intensity };
    case "storm":
      return { rainVolume: 0.8 * intensity, thunderProb: 0.001 * intensity, tireFilterFreq: 2000 - 800 * intensity };
    case "snow":
      return { rainVolume: 0.1 * intensity, thunderProb: 0, tireFilterFreq: 2500 - 600 * intensity };
    default:
      return { rainVolume: 0, thunderProb: 0, tireFilterFreq: 4000 };
  }
}
