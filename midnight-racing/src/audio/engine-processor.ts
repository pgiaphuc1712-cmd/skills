// audio/engine-processor.ts — AudioWorklet that synthesizes engine sound.
// Runs in audio thread, generates harmonics based on RPM and cylinder count.

// AudioWorklet global declarations (audio thread context)
declare class AudioWorkletProcessor {
  port: MessagePort;
}
declare const sampleRate: number;
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

class EngineProcessor extends AudioWorkletProcessor {
  private phase = 0;
  private cylinders = 4;
  private firingOrder: number[] = [];
  private idleRpm = 800;
  private redlineRpm = 7000;
  private exhaustHarshness = 0.5;
  private intakeProminence = 0.5;
  private mechanicalTick = 0.3;

  static get parameterDescriptors() {
    return [
      { name: "rpm", defaultValue: 800, minValue: 0, maxValue: 10000, automationRate: "a-rate" },
      { name: "throttle", defaultValue: 0, minValue: 0, maxValue: 1, automationRate: "a-rate" },
      { name: "gear", defaultValue: 0, minValue: 0, maxValue: 6, automationRate: "a-rate" },
      { name: "cylinders", defaultValue: 4, minValue: 1, maxValue: 12, automationRate: "k-rate" },
      { name: "idleRpm", defaultValue: 800, automationRate: "k-rate" },
      { name: "redlineRpm", defaultValue: 7000, automationRate: "k-rate" },
      { name: "exhaustHarshness", defaultValue: 0.5, automationRate: "k-rate" },
      { name: "intakeProminence", defaultValue: 0.5, automationRate: "k-rate" },
      { name: "mechanicalTick", defaultValue: 0.3, automationRate: "k-rate" },
    ];
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean {
    const output = outputs[0];
    if (!output || !output[0]) return true;

    const rpm = parameters.rpm?.[0] ?? 800;
    const throttle = parameters.throttle?.[0] ?? 0;
    const cyl = Math.round(parameters.cylinders?.[0] ?? 4);
    const harsh = parameters.exhaustHarshness?.[0] ?? 0.5;
    const intake = parameters.intakeProminence?.[0] ?? 0.5;
    const mech = parameters.mechanicalTick?.[0] ?? 0.3;

    if (cyl !== this.cylinders) {
      this.cylinders = cyl;
      const orderStr = parameters.firingOrder?.[0] ?? "0,180,360,540";
      this.firingOrder = orderStr.toString().split(",").map(Number);
    }
    this.idleRpm = parameters.idleRpm?.[0] ?? 800;
    this.redlineRpm = parameters.redlineRpm?.[0] ?? 7000;
    this.exhaustHarshness = harsh;
    this.intakeProminence = intake;
    this.mechanicalTick = mech;

    const sr = sampleRate;
    const dt = 1 / sr;

    // Firing frequency: 4-stroke, so fires every 2 revolutions per cylinder
    const fireFreq = (rpm / 60) * (cyl / 2);
    const phaseInc = fireFreq * dt;

    // Fundamental frequency (crankshaft)
    const fundFreq = rpm / 60;

    const L = output[0];
    const R = output[1];

    for (let i = 0; i < L.length; i++) {
      this.phase += phaseInc;
      if (this.phase >= 1) this.phase -= 1;

      // Exhaust: harmonic stack with firing pulse envelope
      let exhaust = 0;
      const pulsePhase = this.phase * cyl;
      const pulsePos = pulsePhase % 1;
      const pulseEnv = Math.exp(-pulsePos * 15) * (1 + harsh * 2);

      for (let h = 1; h <= 8; h++) {
        const freq = fundFreq * h * 2;
        const gain = (1 / h) * (1 - harsh * 0.3 * (h - 1));
        exhaust += Math.sin(2 * Math.PI * freq * (this.phase)) * gain;
      }
      exhaust *= pulseEnv * (0.3 + throttle * 0.7);

      // Intake: filtered noise + resonance
      const intakeNoise = (Math.random() * 2 - 1) * 0.3;
      const intakeRes = Math.sin(2 * Math.PI * fundFreq * 3 * this.phase) * 0.2;
      const intakeSig = (intakeNoise + intakeRes) * intake * throttle;

      // Mechanical: valvetrain tick + gear whine
      const tickEnv = Math.exp(-(pulsePos * 2) * 30);
      const tick = Math.sin(2 * Math.PI * fundFreq * 8 * this.phase) * tickEnv * mech;
      const gearWhine = Math.sin(2 * Math.PI * fundFreq * 20 * this.phase) * 0.05 * mech;
      const mechSig = tick + gearWhine;

      const sample = (exhaust * 0.5 + intakeSig * 0.3 + mechSig * 0.2) * 0.4;
      L[i] = sample;
      R[i] = sample;
    }

    return true;
  }
}

registerProcessor("engine-processor", EngineProcessor);
