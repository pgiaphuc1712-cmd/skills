// core/state.ts — Single source of truth for app state. Pure, no DOM.
// Every screen/transition goes through this module; tests can drive it without a renderer.

export type Screen =
  | "intro"
  | "title"
  | "mainMenu"
  | "modeSelect"
  | "map"
  | "showroom"
  | "garage"
  | "wingman"
  | "settings"
  | "loading"
  | "pause"
  | "race"
  | "results"
  | "credits"
  | "photo";

export type RaceMode = "freeRoam" | "sprint" | "circuit" | "drift" | "canyonDuel" | "highwayBattle" | "photo";

export type Weather = "clear" | "overcast" | "rain" | "storm" | "fog" | "snow";

export interface AppProgression {
  currency: number;
  unlockedCars: string[];       // car slug ids
  ownedCars: string[];          // purchased
  activeCar: string;            // slug of current car
  crew: { scout: string | null; drafter: string | null; blocker: string | null };
  territoryProgress: number;    // 0..1
}

export interface AppSettings {
  graphics: { preset: "low" | "medium" | "high" | "ultra"; meshlets: boolean; csmCascades: number; gtao: boolean; volumetrics: boolean; taa: boolean; bloom: boolean; pathTraceMode: boolean; };
  audio:    { master: number; engine: number; tiresFX: number; environment: number; music: number; ui: number; };
  controls: { keyboard: Record<string, string>; gamepad: Record<string, string>; };
}

export interface RaceState {
  mode: RaceMode;
  lap: number;
  totalLaps: number;
  elapsedMs: number;
  bestLapMs: number;
  driftScore: number;
  canyonGapM: number;
  proximityScore: number;
  nitrous: number;              // 0..1
  speedbreaker: number;         // 0..1
  speedbreakerActive: boolean;
  timeDilation: number;         // 1.0 normal, 0.35 in speedbreaker
}

export interface WeatherState {
  current: Weather;
  target: Weather;
  transition: number;           // 0..1 (1 = current == target)
  intensity: number;            // 0..1 (rain amount, fog density multiplier)
}

export interface TimeOfDayState {
  hourOfDay: number;            // 0..24
  dayLengthSec: number;         // real seconds per in-game day
  preset: "perpetual-midnight" | "dusk" | "dawn" | "noon" | "free";
}

export interface AppState {
  screen: Screen;
  race: RaceState;
  progression: AppProgression;
  settings: AppSettings;
  weather: WeatherState;
  time: TimeOfDayState;
}

export const DEFAULT_SETTINGS: AppSettings = {
  graphics: {
    preset: "ultra",
    meshlets: true,
    csmCascades: 4,
    gtao: true,
    volumetrics: true,
    taa: true,
    bloom: true,
    pathTraceMode: false,       // only in Photo/Garage
  },
  audio: { master: 0.8, engine: 0.9, tiresFX: 0.7, environment: 0.8, music: 0.5, ui: 0.6 },
  controls: {
    keyboard: { throttle: "KeyW", brake: "KeyS", steerLeft: "KeyA", steerRight: "KeyD",
                nitrous: "Space", handbrake: "ShiftLeft", speedbreaker: "KeyQ",
                cameraNext: "KeyC", pause: "Escape", horn: "KeyH" },
    gamepad:  { throttle: "RightTrigger", brake: "LeftTrigger", steer: "LeftStickX",
                nitrous: "ButtonY", handbrake: "ButtonX", speedbreaker: "ButtonB",
                cameraNext: "ButtonRightShoulder", pause: "ButtonStart", horn: "ButtonLeftStick" },
  },
};

export const DEFAULT_PROGRESSION: AppProgression = {
  currency: 0,
  unlockedCars: ["vesper-k04"], // starter
  ownedCars: ["vesper-k04"],
  activeCar: "vesper-k04",
  crew: { scout: null, drafter: null, blocker: null },
  territoryProgress: 0,
};

export function createInitialRaceState(mode: RaceMode): RaceState {
  const lapsByMode: Record<RaceMode, number> = {
    freeRoam: 0, sprint: 1, circuit: 3, drift: 0, canyonDuel: 1, highwayBattle: 1, photo: 0,
  };
  return {
    mode,
    lap: 0,
    totalLaps: lapsByMode[mode],
    elapsedMs: 0,
    bestLapMs: 0,
    driftScore: 0,
    canyonGapM: 0,
    proximityScore: 0,
    nitrous: 1,
    speedbreaker: 1,
    speedbreakerActive: false,
    timeDilation: 1,
  };
}

export function createInitialState(): AppState {
  return {
    screen: "intro",
    race: createInitialRaceState("freeRoam"),
    progression: { ...DEFAULT_PROGRESSION },
    settings: {
      ...DEFAULT_SETTINGS,
      graphics: { ...DEFAULT_SETTINGS.graphics },
      audio:    { ...DEFAULT_SETTINGS.audio },
      controls: {
        ...DEFAULT_SETTINGS.controls,
        keyboard: { ...DEFAULT_SETTINGS.controls.keyboard },
        gamepad:  { ...DEFAULT_SETTINGS.controls.gamepad },
      },
    },
    weather: { current: "clear", target: "clear", transition: 1, intensity: 0 },
    time: { hourOfDay: 0, dayLengthSec: 240, preset: "perpetual-midnight" },
  };
}

export type ScreenAction =
  | { type: "GOTO"; screen: Screen }
  | { type: "START_RACE"; mode: RaceMode }
  | { type: "END_RACE"; results: Partial<RaceState> }
  | { type: "PAUSE" }
  | { type: "RESUME" }
  | { type: "SET_WEATHER"; weather: Weather }
  | { type: "SET_TIME_HOUR"; hour: number }
  | { type: "SET_PRESET"; preset: TimeOfDayState["preset"] }
  | { type: "UPDATE_RACE"; patch: Partial<RaceState> }
  | { type: "TOGGLE_SPEEDBREAKER" }
  | { type: "SET_SETTING_GRAPHICS"; patch: Partial<AppSettings["graphics"]> }
  | { type: "SET_SETTING_AUDIO"; patch: Partial<AppSettings["audio"]> }
  | { type: "REBIND_KEYBOARD"; action: string; code: string }
  | { type: "REBIND_GAMEPAD"; action: string; binding: string };

export function reduceState(state: AppState, action: ScreenAction): AppState {
  switch (action.type) {
    case "GOTO":
      return { ...state, screen: action.screen };
    case "START_RACE":
      return { ...state, screen: "race", race: createInitialRaceState(action.mode) };
    case "END_RACE":
      return { ...state, screen: "results", race: { ...state.race, ...action.results } };
    case "PAUSE":
      return state.screen === "race" ? { ...state, screen: "pause" } : state;
    case "RESUME":
      return state.screen === "pause" ? { ...state, screen: "race" } : state;
    case "SET_WEATHER":
      return { ...state, weather: { ...state.weather, target: action.weather, transition: 0 } };
    case "SET_TIME_HOUR":
      return { ...state, time: { ...state.time, hourOfDay: clamp(action.hour, 0, 24) } };
    case "SET_PRESET":
      if (action.preset === "perpetual-midnight")
        return { ...state, time: { ...state.time, preset: action.preset, hourOfDay: 0 } };
      if (action.preset === "dusk") return { ...state, time: { ...state.time, preset: action.preset, hourOfDay: 19 } };
      if (action.preset === "dawn") return { ...state, time: { ...state.time, preset: action.preset, hourOfDay: 6 } };
      if (action.preset === "noon") return { ...state, time: { ...state.time, preset: action.preset, hourOfDay: 12 } };
      return { ...state, time: { ...state.time, preset: "free" } };
    case "UPDATE_RACE":
      return { ...state, race: { ...state.race, ...action.patch } };
    case "TOGGLE_SPEEDBREAKER": {
      const on = !state.race.speedbreakerActive;
      return {
        ...state,
        race: { ...state.race, speedbreakerActive: on, timeDilation: on ? 0.35 : 1 },
      };
    }
    case "SET_SETTING_GRAPHICS":
      return { ...state, settings: { ...state.settings, graphics: { ...state.settings.graphics, ...action.patch } } };
    case "SET_SETTING_AUDIO":
      return { ...state, settings: { ...state.settings, audio: { ...state.settings.audio, ...action.patch } } };
    case "REBIND_KEYBOARD":
      return {
        ...state,
        settings: {
          ...state.settings,
          controls: { ...state.settings.controls, keyboard: { ...state.settings.controls.keyboard, [action.action]: action.code } },
        },
      };
    case "REBIND_GAMEPAD":
      return {
        ...state,
        settings: {
          ...state.settings,
          controls: { ...state.settings.controls, gamepad: { ...state.settings.controls.gamepad, [action.action]: action.binding } },
        },
      };
    default:
      return state;
  }
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}
