// audio/tires.ts — Tire screech/skid audio driven by slip ratio.

export interface TireAudioParams {
  wheelSlipAngle: number;
  wheelSlipRatio: number;
  wheelLoad: number;
  speedMps: number;
  surfaceTimbre: number;
  windSpeed: number;
}

export interface TireAudioHandle {
  noise: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  dispose(): void;
}

export function createTireAudio(ctx: AudioContext): TireAudioHandle {
  // Create filtered noise for tire screech
  const bufferSize = ctx.sampleRate * 2;
  const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const output = noiseBuffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    output[i] = Math.random() * 2 - 1;
  }

  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;
  noise.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = 3000;
  filter.Q.value = 2;

  const gain = ctx.createGain();
  gain.gain.value = 0;

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  noise.start();

  return {
    noise,
    filter,
    gain,
    dispose() {
      noise.stop();
      noise.disconnect();
      filter.disconnect();
      gain.disconnect();
    },
  };
}

export function updateTireAudio(
  handle: TireAudioHandle,
  params: TireAudioParams,
): void {
  const now = handle.gain.context.currentTime;
  const ramp = 0.1;

  // Slip angle + slip ratio determine screech volume
  const slipMag = Math.sqrt(params.wheelSlipAngle ** 2 + params.wheelSlipRatio ** 2);
  const targetGain = Math.min(slipMag * 0.8, 0.7);
  handle.gain.gain.linearRampToValueAtTime(targetGain, now + ramp);

  // Filter frequency shifts with speed
  const freq = 2000 + params.speedMps * 30 + params.surfaceTimbre * 500;
  handle.filter.frequency.linearRampToValueAtTime(freq, now + ramp);
}
