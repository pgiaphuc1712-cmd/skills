// audio/engine.ts — Procedural engine sound synthesis via AudioWorklet.
// Generates harmonic stacks based on RPM, cylinders, firing order.

export interface CarAudioProfile {
  carSlug: string;
  cylinders: number;
  firingOrder: number[];
  aspiration: string;
  idleRpm: number;
  redlineRpm: number;
  peakTorqueRpm: number;
  exhaustHarshness: number;
  intakeProminence: number;
  mechanicalTick: number;
  turboWhine: number;
  superchargerWhine: number;
}

export interface EngineAudioParams {
  rpm: number;
  throttle: number;
  gear: number;
  wheelSpeed: number;
  boostPsi: number;
  nitrous: number;
  surfaceTimbre: number;
}

export interface EngineAudioHandle {
  node: AudioWorkletNode;
  gain: GainNode;
  params: {
    rpm: AudioParam;
    throttle: AudioParam;
    gear: AudioParam;
  };
  dispose(): void;
}

export async function createEngineAudio(
  ctx: AudioContext,
  profile: CarAudioProfile,
): Promise<EngineAudioHandle> {
  await ctx.audioWorklet.addModule(new URL("./engine-processor.ts", import.meta.url));

  const node = new AudioWorkletNode(ctx, "engine-processor", {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [2],
  });

  // Set static parameters
  node.parameters.get("cylinders")!.value = profile.cylinders;
  node.parameters.get("idleRpm")!.value = profile.idleRpm;
  node.parameters.get("redlineRpm")!.value = profile.redlineRpm;
  node.parameters.get("peakTorqueRpm")!.value = profile.peakTorqueRpm;
  node.parameters.get("exhaustHarshness")!.value = profile.exhaustHarshness;
  node.parameters.get("intakeProminence")!.value = profile.intakeProminence;
  node.parameters.get("mechanicalTick")!.value = profile.mechanicalTick;

  const gain = ctx.createGain();
  gain.gain.value = 0.3;
  node.connect(gain);
  gain.connect(ctx.destination);

  return {
    node,
    gain,
    params: {
      rpm: node.parameters.get("rpm")!,
      throttle: node.parameters.get("throttle")!,
      gear: node.parameters.get("gear")!,
    },
    dispose() {
      node.disconnect();
      gain.disconnect();
    },
  };
}

export function updateEngineAudio(
  handle: EngineAudioHandle,
  params: EngineAudioParams,
): void {
  const now = handle.node.context.currentTime;
  const ramp = 0.05;
  handle.params.rpm.linearRampToValueAtTime(params.rpm, now + ramp);
  handle.params.throttle.linearRampToValueAtTime(params.throttle, now + ramp);
  handle.params.gear.linearRampToValueAtTime(params.gear, now + ramp);
}

/**
 * Compute the fundamental firing frequency for an engine.
 * 4-stroke engine: fires every 2 revolutions per cylinder.
 * firingFreq = (RPM / 60) * (cylinders / 2)
 */
export function computeFiringFrequency(rpm: number, cylinders: number): number {
  return (rpm / 60) * (cylinders / 2);
}

/**
 * Determine if blow-off valve should trigger.
 * BOV triggers when throttle is lifted suddenly while under significant boost.
 */
export function shouldTriggerBOV(
  prevThrottle: number,
  currentThrottle: number,
  boostPsi: number,
): boolean {
  const throttleDrop = prevThrottle - currentThrottle;
  return throttleDrop > 0.4 && boostPsi > 5;
}
