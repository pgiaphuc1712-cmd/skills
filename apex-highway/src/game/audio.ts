/** Everything is synthesised with WebAudio: engine, wind, tyres, rain, thunder and impacts. */
export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private osc: OscillatorNode[] = [];
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private wind!: GainNode;
  private rain!: GainNode;
  private skid!: GainNode;
  private noise!: AudioBuffer;
  muted = false;

  start() {
    if (this.ctx) return void this.ctx.resume();
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    this.master.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = "lowpass";
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) curve[i] = Math.tanh((i / 128 - 1) * 2.5);
    shaper.curve = curve;
    shaper.connect(this.engineFilter).connect(this.engineGain).connect(this.master);
    for (const [type, level] of [["sawtooth", 0.5], ["square", 0.3], ["sawtooth", 0.25]] as const) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      g.gain.value = level;
      o.connect(g).connect(shaper);
      o.start();
      this.osc.push(o);
    }
    this.wind = this.loop("bandpass", 500, 0.6);
    this.rain = this.loop("highpass", 2500, 0.5);
    this.skid = this.loop("bandpass", 1100, 6);
  }

  private loop(type: BiquadFilterType, freq: number, q: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise;
    src.loop = true;
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.master);
    src.start(0, Math.random());
    return g;
  }

  mute(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.value = m ? 0 : 0.6;
  }

  update(rpm: number, throttle: number, speed: number, rain: number, wind: number, skid: number, on: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 38 + rpm * 150;
    this.osc[0].frequency.setTargetAtTime(f, t, 0.03);
    this.osc[1].frequency.setTargetAtTime(f * 0.501, t, 0.03);
    this.osc[2].frequency.setTargetAtTime(f * 1.49, t, 0.03);
    this.engineFilter.frequency.setTargetAtTime(300 + rpm * 1600 + throttle * 900, t, 0.05);
    this.engineGain.gain.setTargetAtTime(on ? 0.09 + throttle * 0.08 : 0, t, 0.08);
    this.wind.gain.setTargetAtTime(on ? Math.min(0.5, (speed / 110) ** 2 * 0.45) + wind * 0.08 : 0, t, 0.1);
    this.rain.gain.setTargetAtTime(on ? rain * 0.18 : 0, t, 0.3);
    this.skid.gain.setTargetAtTime(on ? skid * 0.22 : 0, t, 0.05);
  }

  private burst(freq: number, dur: number, vol: number, delay = 0, type: BiquadFilterType = "lowpass") {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    src.buffer = this.noise;
    src.loop = true;
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.25), t + dur);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.1);
  }

  thunder(distance: number) {
    const delay = Math.min(2.5, distance / 343);
    this.burst(900, 1.2, 0.9, delay);
    this.burst(260, 4.5, 0.8, delay + 0.25);
  }
  crash(force: number) {
    this.burst(3000, 0.5, 0.5 + force * 0.5);
    this.burst(400, 0.8, 0.7 * force);
  }
  whoosh() {
    this.burst(1800, 0.45, 0.35, 0, "bandpass");
  }

  dispose() {
    this.ctx?.close();
    this.ctx = null;
  }
}
