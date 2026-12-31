// audio/world.ts — World ambient audio (wind, tunnel reverb, etc).

import type { WeatherState } from "../world/weather-system";

const SPEED_OF_SOUND = 343; // m/s

/**
 * Compute Doppler-shifted frequency.
 * Positive velocity = approaching, negative = receding.
 * f' = f * (speedOfSound / (speedOfSound - velocity))
 */
export function computeDopplerShift(velocity: number, baseFreq: number): number {
  return baseFreq * (SPEED_OF_SOUND / (SPEED_OF_SOUND - velocity));
}

export interface WorldAudioHandle {
  windNoise: AudioBufferSourceNode;
  windFilter: BiquadFilterNode;
  windGain: GainNode;
  reverbGain: GainNode;
  dispose(): void;
}

export function createWorldAudio(ctx: AudioContext): WorldAudioHandle {
  // Wind noise
  const bufferSize = ctx.sampleRate * 3;
  const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const output = noiseBuffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    output[i] = Math.random() * 2 - 1;
  }

  const windNoise = ctx.createBufferSource();
  windNoise.buffer = noiseBuffer;
  windNoise.loop = true;

  const windFilter = ctx.createBiquadFilter();
  windFilter.type = "lowpass";
  windFilter.frequency.value = 400;
  windFilter.Q.value = 0.5;

  const windGain = ctx.createGain();
  windGain.gain.value = 0;

  windNoise.connect(windFilter);
  windFilter.connect(windGain);
  windGain.connect(ctx.destination);
  windNoise.start();

  // Reverb bus for tunnel effects
  const reverbGain = ctx.createGain();
  reverbGain.gain.value = 0;
  reverbGain.connect(ctx.destination);

  return {
    windNoise,
    windFilter,
    windGain,
    reverbGain,
    dispose() {
      windNoise.stop();
      windNoise.disconnect();
      windFilter.disconnect();
      windGain.disconnect();
      reverbGain.disconnect();
    },
  };
}

export function updateWorldAudio(
  handle: WorldAudioHandle,
  inTunnel: boolean,
  weather: Pick<WeatherState, "type" | "intensity">,
): void {
  const now = handle.windGain.context.currentTime;
  const ramp = 0.2;

  // Tunnel reverb
  const targetReverb = inTunnel ? 0.5 : 0;
  handle.reverbGain.gain.linearRampToValueAtTime(targetReverb, now + ramp);

  // Weather-based wind
  let windVol = 0.05;
  let windFreq = 300;
  switch (weather.type) {
    case "storm":
      windVol = 0.3 * weather.intensity;
      windFreq = 600;
      break;
    case "rain":
      windVol = 0.15 * weather.intensity;
      windFreq = 450;
      break;
    case "snow":
      windVol = 0.08 * weather.intensity;
      windFreq = 350;
      break;
    default:
      windVol = 0.03;
      windFreq = 300;
  }

  handle.windGain.gain.linearRampToValueAtTime(windVol, now + ramp);
  handle.windFilter.frequency.linearRampToValueAtTime(windFreq, now + ramp);
}
