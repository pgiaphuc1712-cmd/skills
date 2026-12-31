// audio/manager.ts — Manages all game audio: engine, environment, UI.
// Creates AudioContext, loads audio profiles, routes to buses.

import { createEngineAudio, updateEngineAudio, type EngineAudioHandle, type CarAudioProfile } from "./engine";
import { createTireAudio, updateTireAudio, type TireAudioHandle } from "./tires";
import { createWorldAudio, updateWorldAudio, type WorldAudioHandle } from "./world";
import { createAudioBuses, applyAudioSettings, type AudioBuses, type AudioSettings } from "./music";
import type { VehicleState } from "../physics/vehicle";
import type { AppSettings } from "../core/state";

export interface AudioManager {
  ctx: AudioContext;
  buses: AudioBuses;
  engine: EngineAudioHandle | null;
  tire: TireAudioHandle;
  world: WorldAudioHandle;
  setCarProfile(profile: CarAudioProfile): Promise<void>;
  update(state: VehicleState, inTunnel: boolean): void;
  dispose(): void;
}

export async function createAudioManager(
  settings: AudioSettings,
): Promise<AudioManager> {
  const ctx = new AudioContext();
  const buses = createAudioBuses(ctx);
  applyAudioSettings(buses, settings);

  // Create tire and world audio immediately
  const tire = createTireAudio(ctx);
  const world = createWorldAudio(ctx);

  let engineHandle: EngineAudioHandle | null = null;

  // Resume on first interaction
  document.addEventListener("click", () => {
    if (ctx.state === "suspended") ctx.resume();
  }, { once: true });

  const manager: AudioManager = {
    ctx,
    buses,
    engine: null,
    tire,
    world,
    
    async setCarProfile(profile: CarAudioProfile) {
      if (engineHandle) engineHandle.dispose();
      engineHandle = await createEngineAudio(ctx, profile);
      manager.engine = engineHandle;
    },

    update(state: VehicleState, inTunnel: boolean) {
      if (engineHandle) {
        updateEngineAudio(engineHandle, {
          rpm: state.rpm,
          throttle: state.throttle ?? 0,
          gear: state.gear,
          wheelSpeed: state.speedMps,
          boostPsi: 0,
          nitrous: state.nitrous ?? 0,
          surfaceTimbre: 0,
        });
      }

      updateTireAudio(tire, {
        wheelSlipAngle: Math.abs(state.driftAngle),
        wheelSlipRatio: 0.1,
        wheelLoad: state.wheels[0].verticalLoad,
        speedMps: state.speedMps,
        surfaceTimbre: 0,
        windSpeed: state.speedMps,
      });

      updateWorldAudio(world, inTunnel, {
        type: "clear",
        intensity: 0,
      });
    },

    dispose() {
      if (engineHandle) engineHandle.dispose();
      tire.dispose();
      world.dispose();
      ctx.close();
    },
  };

  return manager;
}
