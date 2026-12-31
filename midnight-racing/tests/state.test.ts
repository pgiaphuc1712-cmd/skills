// tests/state.test.ts — Unit tests for app state machine.
// Validates screen transitions, race start/end, settings updates, rebinds.

import { describe, it, expect } from "vitest";
import { createInitialState, reduceState, createInitialRaceState } from "../src/core/state";
import type { ScreenAction } from "../src/core/state";

describe("App state machine", () => {
  it("Initial state starts at intro screen", () => {
    const state = createInitialState();
    expect(state.screen).toBe("intro");
  });

  it("GOTO action changes screen", () => {
    const state = createInitialState();
    const next = reduceState(state, { type: "GOTO", screen: "title" });
    expect(next.screen).toBe("title");
  });

  it("START_RACE transitions to race screen with fresh race state", () => {
    const state = createInitialState();
    state.screen = "modeSelect";
    const next = reduceState(state, { type: "START_RACE", mode: "circuit" });
    expect(next.screen).toBe("race");
    expect(next.race.mode).toBe("circuit");
    expect(next.race.lap).toBe(0);
    expect(next.race.totalLaps).toBe(3);
  });

  it("PAUSE only works from race screen", () => {
    const state = createInitialState();
    state.screen = "title";
    const paused = reduceState(state, { type: "PAUSE" });
    expect(paused.screen).toBe("title"); // no change

    state.screen = "race";
    const paused2 = reduceState(state, { type: "PAUSE" });
    expect(paused2.screen).toBe("pause");
  });

  it("RESUME only works from pause screen", () => {
    const state = createInitialState();
    state.screen = "title";
    const resumed = reduceState(state, { type: "RESUME" });
    expect(resumed.screen).toBe("title"); // no change

    state.screen = "pause";
    const resumed2 = reduceState(state, { type: "RESUME" });
    expect(resumed2.screen).toBe("race");
  });

  it("END_RACE transitions to results with patch", () => {
    const state = createInitialState();
    state.screen = "race";
    state.race.elapsedMs = 120000;
    state.race.driftScore = 5000;
    const next = reduceState(state, { type: "END_RACE", results: { elapsedMs: 125000, driftScore: 5500 } });
    expect(next.screen).toBe("results");
    expect(next.race.elapsedMs).toBe(125000);
    expect(next.race.driftScore).toBe(5500);
  });

  it("SET_WEATHER sets target and resets transition", () => {
    const state = createInitialState();
    const next = reduceState(state, { type: "SET_WEATHER", weather: "rain" });
    expect(next.weather.target).toBe("rain");
    expect(next.weather.transition).toBe(0);
  });

  it("SET_PRESET:perpetual-midnight sets hour to 0", () => {
    const state = createInitialState();
    state.time.hourOfDay = 12;
    const next = reduceState(state, { type: "SET_PRESET", preset: "perpetual-midnight" });
    expect(next.time.hourOfDay).toBe(0);
    expect(next.time.preset).toBe("perpetual-midnight");
  });

  it("SET_SETTING_GRAPHICS updates graphics settings", () => {
    const state = createInitialState();
    const next = reduceState(state, { type: "SET_SETTING_GRAPHICS", patch: { meshlets: false, csmCascades: 2 } });
    expect(next.settings.graphics.meshlets).toBe(false);
    expect(next.settings.graphics.csmCascades).toBe(2);
    // Other settings unchanged
    expect(state.settings.graphics.gtao).toBe(true);
  });

  it("SET_SETTING_AUDIO updates audio settings", () => {
    const state = createInitialState();
    const next = reduceState(state, { type: "SET_SETTING_AUDIO", patch: { engine: 0.5 } });
    expect(next.settings.audio.engine).toBe(0.5);
    expect(next.settings.audio.master).toBe(0.8); // unchanged
  });

  it("REBIND_KEYBOARD updates keybinding", () => {
    const state = createInitialState();
    const next = reduceState(state, { type: "REBIND_KEYBOARD", action: "throttle", code: "ArrowUp" });
    expect(next.settings.controls.keyboard.throttle).toBe("ArrowUp");
    expect(next.settings.controls.keyboard.brake).toBe("KeyS"); // unchanged
  });

  it("REBIND_GAMEPAD updates gamepad binding", () => {
    const state = createInitialState();
    const next = reduceState(state, { type: "REBIND_GAMEPAD", action: "throttle", binding: "LeftTrigger" });
    expect(next.settings.controls.gamepad.throttle).toBe("LeftTrigger");
  });

  it("TOGGLE_SPEEDBREAKER toggles state and time dilation", () => {
    const state = createInitialState();
    expect(state.race.speedbreakerActive).toBe(false);
    expect(state.race.timeDilation).toBe(1);

    const next = reduceState(state, { type: "TOGGLE_SPEEDBREAKER" });
    expect(next.race.speedbreakerActive).toBe(true);
    expect(next.race.timeDilation).toBe(0.35);

    const back = reduceState(next, { type: "TOGGLE_SPEEDBREAKER" });
    expect(back.race.speedbreakerActive).toBe(false);
    expect(back.race.timeDilation).toBe(1);
  });

  it("UPDATE_RACE patches race state", () => {
    const state = createInitialState();
    state.screen = "race";
    const next = reduceState(state, { type: "UPDATE_RACE", patch: { nitrous: 0.5, driftScore: 1000 } });
    expect(next.race.nitrous).toBe(0.5);
    expect(next.race.driftScore).toBe(1000);
    expect(next.race.speedbreaker).toBe(1); // unchanged
  });
});

describe("Initial race state by mode", () => {
  it("freeRoam: 0 laps", () => {
    const race = createInitialRaceState("freeRoam");
    expect(race.totalLaps).toBe(0);
  });

  it("sprint: 1 lap", () => {
    const race = createInitialRaceState("sprint");
    expect(race.totalLaps).toBe(1);
  });

  it("circuit: 3 laps", () => {
    const race = createInitialRaceState("circuit");
    expect(race.totalLaps).toBe(3);
  });

  it("drift: 0 laps, scoring mode", () => {
    const race = createInitialRaceState("drift");
    expect(race.totalLaps).toBe(0);
    expect(race.mode).toBe("drift");
  });

  it("All modes start with full nitrous and speedbreaker", () => {
    for (const mode of ["freeRoam", "sprint", "circuit", "drift", "canyonDuel", "highwayBattle", "photo"] as const) {
      const race = createInitialRaceState(mode);
      expect(race.nitrous).toBe(1);
      expect(race.speedbreaker).toBe(1);
    }
  });
});
