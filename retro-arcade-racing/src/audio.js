// Synthesized race audio (WebAudio) — no audio assets.
// Engine sound reverse-engineered from the "3d open world driving game"
// reference: three looped buffers of actual cylinder FIRING CYCLES (per-cyl
// amplitude + timing jitter so it never sounds like a pure tone), crossfaded
// by rpm and pitched via playbackRate, through a tanh shaper + throttle-open
// lowpass. Wind / tyre squeal / road rumble are filtered noise layers; impacts
// are a noise burst + sub thump. A master compressor glues everything.
// The Lumen EV gets a tonal motor whine instead of firing pulses.
import { clamp, clamp01 } from './util.js';

const TAU = Math.PI * 2;

export class RaceAudio {
  constructor() {
    this.ready = false;
    this.muted = false;
    this.cylinders = 8;
    this.charSeed = 1;
    this.shiftT = 0;
    this.layers = [];
  }

  // engine character per car: 'V8' / 'RACE V6' / 'SPRINT I6' / 'G12' / EV…
  setCharacter(engineStr, seed = 1) {
    const m = /(?:V|I|G)(\d+)/i.exec(engineStr || '');
    const cyl = /TWIN|EV|LIGHT/i.test(engineStr || '') && !m ? 0 : (m ? Math.min(12, +m[1]) : 8);
    const sd = 1 + (seed % 5);
    if (cyl === this.cylinders && sd === this.charSeed) return;
    this.cylinders = cyl;
    this.charSeed = sd;
    if (this.ready) this.buildEngine();
  }

  init() {
    if (this.ready) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.85;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 20; comp.ratio.value = 5;
    comp.attack.value = 0.004; comp.release.value = 0.16;
    this.master.connect(comp).connect(ctx.destination);

    // shared noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // engine graph: layers -> tanh shaper -> lowpass -> gain -> master
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 500;
    this.engFilter.Q.value = 0.8;
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.4); }
    shaper.curve = curve;
    shaper.connect(this.engFilter).connect(this.engGain).connect(this.master);
    this.engIn = shaper;
    this.buildEngine();

    const mkLoop = (type, freq, q) => {
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      src.start(0, Math.random() * 1.5);
      return [g, f];
    };
    [this.windGain, this.windFilter] = mkLoop('bandpass', 500, 0.6);
    [this.scrGain, this.scrFilter] = mkLoop('bandpass', 950, 8);
    [this.roadGain, this.roadFilter] = mkLoop('lowpass', 210, 0.4);

    this.ready = true;
  }

  // (re)build the three crossfaded engine layers for the current character
  buildEngine() {
    const ctx = this.ctx;
    for (const l of this.layers) { try { l.src.stop(); } catch (e) { /* already stopped */ } l.src.disconnect(); l.g.disconnect(); }
    this.layers = [];
    const bases = [1400, 3800, 7200];
    bases.forEach((base, i) => {
      const src = ctx.createBufferSource();
      src.buffer = this.cycleBuffer(base, this.charSeed + i * 2, this.cylinders);
      src.loop = true;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(g).connect(this.engIn);
      src.start();
      this.layers.push({ src, g, base });
    });
  }

  // A loop of `cycles` full firing cycles at `rpm`, one decaying burst per
  // cylinder with per-cylinder amplitude variation and timing jitter.
  cycleBuffer(rpm, seed, cyl) {
    const ctx = this.ctx, sr = ctx.sampleRate;
    const cycles = 10;
    let r = seed * 9871 + 7;
    const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    if (cyl === 0) {
      // EV: smooth tonal whine + exact harmonics (loop-period-quantised so the
      // loop is click-free), pitched by playbackRate like the combustion layers.
      const len = Math.round(sr * 120 / rpm) * cycles;
      const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
      const f0 = Math.round((430 + seed * 36) * len / sr) * sr / len;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        d[i] = (Math.sin(TAU * f0 * t) * 0.5 + Math.sin(TAU * f0 * 2 * t) * 0.2 +
                Math.sin(TAU * f0 * 3 * t) * 0.08) * 0.62;
      }
      return buf;
    }
    const per = Math.round(sr * 120 / rpm);
    const buf = ctx.createBuffer(1, per * cycles, sr), d = buf.getChannelData(0);
    const amp = Array.from({ length: cyl }, () => 0.82 + rnd() * 0.36);
    const jit = Array.from({ length: cyl }, () => (rnd() - 0.5) * 0.09);
    const f0 = 92 + seed * 15, f1 = 235 + seed * 62;
    const burst = Math.floor(sr * 0.028);
    for (let k = 0; k < cycles; k++) {
      for (let i = 0; i < cyl; i++) {
        const at = Math.floor(((i + jit[i]) / cyl + k) * per);
        const a = amp[i] * (0.93 + rnd() * 0.14);
        for (let j = 0; j < burst; j++) {
          const t = j / sr, e = Math.exp(-t * 150);
          const idx = (((at + j) % d.length) + d.length) % d.length;
          d[idx] += a * e * (Math.sin(TAU * f0 * t) * 0.9 + Math.sin(TAU * f1 * t + 0.6) * 0.5 +
                    (rnd() - 0.5) * 0.45 * Math.exp(-t * 260));
        }
      }
    }
    let m = 0;
    for (const x of d) m = Math.max(m, Math.abs(x));
    if (m > 0) for (let i = 0; i < d.length; i++) d[i] = (d[i] / m) * 0.75;
    return buf;
  }

  setMuted(m) {
    this.muted = m;
    if (this.ready) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }

  // gear change: brief torque cut (audible dip) + a faint intake blip
  shift() {
    if (!this.ready) return;
    this.shiftT = 0.11;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5, 0.12);
  }

  // rpmNorm 0..1 (900..8800 rpm), speedNorm 0..1 of top speed, slip 0..1,
  // throttle 0..1, active bool, offroad bool
  update(rpmNorm, speedNorm, slip, throttle, active, offroad = false) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const S = (p, v, k = 0.05) => p.setTargetAtTime(v, t, k);
    if (this.shiftT > 0) this.shiftT -= 1 / 60;
    const rpm = 900 + clamp01(rpmNorm) * 7900;
    // triangular crossfade weights across the three rpm layers
    const w = [
      Math.max(0, 1 - Math.max(0, rpm - 1400) / 2400),
      Math.max(0, 1 - Math.abs(rpm - 3800) / 2900),
      clamp01((rpm - 3800) / 3000),
    ];
    this.layers.forEach((l, i) => {
      S(l.src.playbackRate, clamp(rpm / l.base, 0.45, 3.4), 0.02);
      S(l.g.gain, Math.sqrt(w[i]) * 0.7, 0.045);
    });
    const cut = this.shiftT > 0 ? 0.35 : 1;
    S(this.engFilter.frequency, 480 + rpm * 0.33 + throttle * 3300, 0.05);
    S(this.engGain.gain, active ? (0.10 + throttle * 0.20 + (rpm / 9000) * 0.09) * cut : 0, active ? 0.05 : 0.12);
    S(this.windGain.gain, active ? Math.min(0.32, speedNorm * speedNorm * 0.32) : 0, 0.1);
    S(this.windFilter.frequency, 350 + speedNorm * 1050, 0.1);
    S(this.scrGain.gain, active ? clamp01(slip) * 0.30 : 0, 0.04);
    S(this.scrFilter.frequency, 850 + clamp01(slip) * 280 + speedNorm * 220, 0.05);
    S(this.roadGain.gain, active ? speedNorm * 0.22 * (offroad ? 1.9 : 1) : 0, 0.09);
    S(this.roadFilter.frequency, offroad ? 340 : 210, 0.12);
  }

  beep(freq = 880, dur = 0.13, vol = 0.22, type = 'square') {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  // impact: filtered noise burst (brightness scales with strength) + sub thump
  thud(k = 0.5) {
    if (!this.ready) return;
    k = clamp01(k);
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(900 + k * 4200, t);
    f.frequency.exponentialRampToValueAtTime(140, t + 0.32);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22 + k * 0.8, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22 + k * 0.4);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5, 0.8);
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(36, t + 0.2);
    og.gain.setValueAtTime(0.3 + k * 0.55, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    o.connect(og).connect(this.master);
    o.start(t); o.stop(t + 0.3);
  }

  boostWhoosh() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.4;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(2600, t + 0.35);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.28, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    src.connect(f).connect(g).connect(this.master);
    src.start(t); src.stop(t + 0.55);
  }

  fanfare() {
    if (!this.ready) return;
    const notes = [523, 659, 784, 1046];
    notes.forEach((f, i) => setTimeout(() => this.beep(f, 0.22, 0.2, 'triangle'), i * 130));
  }
}
