// Synthesized car audio (WebAudio) — no audio assets.
//  * ENGINE: looped firing-cycle buffers (per-cylinder amplitude + timing jitter)
//    in three rpm layers, crossfaded by rpm, tanh-shaped, throttle-lowpassed.
//    Cylinder count comes from the car's engine name (V8, I6, V12, G12…).
//  * TURBO: spool whistle that rises with boost, plus a blow-off "pssht" on lift.
//  * SUPERCHARGER: tonal belt-driven whine that tracks rpm.
//  * ELECTRIC: smooth motor whine + inverter hum, no firing pulses.
//  * NITROUS: pressurised whoosh on activation, hiss while the bottle is open.
//  * TYRES: squeal from slip, rumble over the rough shoulder, speed roll-off.
//  * WEATHER: rain hiss and distance-delayed thunder rumble.
import { clamp, clamp01 } from './util.js';

const TAU = Math.PI * 2;

export class CarAudio {
  constructor() {
    this.ready = false;
    this.muted = false;
    this.cylinders = 8;
    this.charSeed = 1;
    this.powertrain = 'na';
    this.shiftT = 0;
    this.layers = [];
  }

  // engineStr e.g. 'V8', 'RACE V6', 'SPRINT I6', 'G12', 'TWIN-LIGHT' (EV)
  setCharacter(engineStr, seed = 1, powertrain = 'na') {
    const m = /(?:V|I|G)(\d+)/i.exec(engineStr || '');
    const ev = powertrain === 'ev' || /TWIN|EV|LIGHT/i.test(engineStr || '') && !m;
    const cyl = ev ? 0 : (m ? Math.min(12, +m[1]) : 8);
    const sd = 1 + (seed % 5);
    const changed = cyl !== this.cylinders || sd !== this.charSeed;
    this.cylinders = cyl; this.charSeed = sd; this.powertrain = powertrain;
    if (this.ready && changed) this.buildEngine();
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

    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // engine graph: layers -> tanh shaper -> lowpass -> gain -> master
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 500; this.engFilter.Q.value = 0.8;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.4); }
    shaper.curve = curve;
    shaper.connect(this.engFilter).connect(this.engGain).connect(this.master);
    this.engIn = shaper;
    this.buildEngine();

    const loop = (type, freq, q, gain = 0) => {
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = gain;
      src.connect(f).connect(g).connect(this.master);
      src.start(0, Math.random() * 1.5);
      return [g, f];
    };
    [this.windGain, this.windFilter] = loop('bandpass', 500, 0.6);
    [this.scrGain, this.scrFilter] = loop('bandpass', 950, 8);
    [this.roadGain, this.roadFilter] = loop('lowpass', 210, 0.4);
    [this.turboGain, this.turboFilter] = loop('bandpass', 2600, 3.5);
    [this.nitroGain, this.nitroFilter] = loop('highpass', 3200, 0.7);
    [this.rainGain, this.rainFilter] = loop('highpass', 5200, 0.5);
    // supercharger whine: sawtooth through a bandpass, pitch follows rpm
    this.scOsc = ctx.createOscillator(); this.scOsc.type = 'sawtooth'; this.scOsc.frequency.value = 800;
    this.scFilter = ctx.createBiquadFilter(); this.scFilter.type = 'bandpass'; this.scFilter.frequency.value = 2400; this.scFilter.Q.value = 4;
    this.scGainNode = ctx.createGain(); this.scGainNode.gain.value = 0;
    this.scOsc.connect(this.scFilter).connect(this.scGainNode).connect(this.master);
    this.scOsc.start();
    // EV inverter hum: rising sine
    this.evOsc = ctx.createOscillator(); this.evOsc.type = 'sine'; this.evOsc.frequency.value = 900;
    this.evGainNode = ctx.createGain(); this.evGainNode.gain.value = 0;
    this.evOsc.connect(this.evGainNode).connect(this.master);
    this.evOsc.start();

    this.ready = true;
  }

  buildEngine() {
    const ctx = this.ctx;
    for (const l of this.layers) { try { l.src.stop(); } catch (e) { /* stopped */ } l.src.disconnect(); l.g.disconnect(); }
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

  // one loop of `cycles` full firing cycles at `rpm`
  cycleBuffer(rpm, seed, cyl) {
    const ctx = this.ctx, sr = ctx.sampleRate;
    const cycles = 10;
    let r = seed * 9871 + 7;
    const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    if (cyl === 0) {
      // EV: exact harmonics, loop-period quantised so the loop is click-free
      const len = Math.round(sr * 120 / rpm) * cycles;
      const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
      const f0 = Math.round((430 + seed * 36) * len / sr) * sr / len;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        d[i] = (Math.sin(TAU * f0 * t) * 0.5 + Math.sin(TAU * f0 * 2 * t) * 0.2 + Math.sin(TAU * f0 * 3 * t) * 0.08) * 0.62;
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

  // blow-off valve (turbo lift-off) — short hiss that decays
  blowOff() {
    if (!this.ready || this.powertrain !== 'turbo') return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3400; f.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5, 0.45);
  }

  // nitrous: pressurised whoosh + flame pop
  nitroStart() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.1;
    f.frequency.setValueAtTime(260, t);
    f.frequency.exponentialRampToValueAtTime(3200, t + 0.7);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.32, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5, 0.95);
    const pop = ctx.createBufferSource(); pop.buffer = this.noiseBuf;
    const pf = ctx.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 800;
    const pg = ctx.createGain();
    pg.gain.setValueAtTime(0.35, t);
    pg.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    pop.connect(pf).connect(pg).connect(this.master);
    pop.start(t, 0.2, 0.2);
  }

  // distance-delayed thunder: far strikes are duller and softer
  thunder(distM) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const delay = distM / 343;
    const t = ctx.currentTime + delay;
    const far = clamp01((distM - 800) / 3000);
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(1800 - far * 1200, t);
    f.frequency.exponentialRampToValueAtTime(70, t + 2.6 + far * 2.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9 * (1 - far * 0.6), t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 3 + far * 3);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5, 3 + far * 3);
  }

  // main per-frame update
  // rpm 0..1, speed 0..1 of top speed, slip 0..1, throttle 0..1, active bool,
  // offroad bool, boost 0..1 (turbo / supercharger load), nitro bool,
  // timeScale (speedbreaker slow-mo), rain 0..1
  update(o) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const S = (p, v, k = 0.05) => p.setTargetAtTime(v, t, k);
    const { rpm: rn = 0.2, speed = 0, slip = 0, throttle = 0, active = true, offroad = false, boost = 0, nitro = false, timeScale = 1, rain = 0 } = o;
    if (this.shiftT > 0) this.shiftT -= 1 / 60;
    const rpm = (900 + clamp01(rn) * 7900) * timeScale;
    const w = [
      Math.max(0, 1 - Math.max(0, rpm - 1400) / 2400),
      Math.max(0, 1 - Math.abs(rpm - 3800) / 2900),
      clamp01((rpm - 3800) / 3000),
    ];
    const ev = this.powertrain === 'ev';
    this.layers.forEach((l, i) => {
      S(l.src.playbackRate, clamp(rpm / l.base, 0.45, 3.4), 0.02);
      S(l.g.gain, Math.sqrt(w[i]) * (ev ? 0.45 : 0.7), 0.045);
    });
    const cut = this.shiftT > 0 ? 0.35 : 1;
    S(this.engFilter.frequency, 480 + rpm * 0.33 + throttle * 3300, 0.05);
    S(this.engGain.gain, active ? (ev ? 0.07 : 0.10 + throttle * 0.20 + (rpm / 9000) * 0.09) * cut : 0, active ? 0.05 : 0.12);

    // turbo whistle rises with boost; supercharger whine follows rpm
    S(this.turboGain.gain, this.powertrain === 'turbo' && active ? boost * boost * 0.10 : 0, 0.08);
    S(this.turboFilter.frequency, 1800 + boost * 4800, 0.08);
    const sc = this.powertrain === 'super' && active;
    S(this.scOsc.frequency, 500 + rpm * 0.7, 0.04);
    S(this.scGainNode.gain, sc ? 0.012 + throttle * 0.05 : 0, 0.06);
    S(this.evOsc.frequency, 700 + rpm * 0.9, 0.05);
    S(this.evGainNode.gain, ev && active ? 0.018 + throttle * 0.06 + speed * 0.02 : 0, 0.08);

    S(this.windGain.gain, active ? Math.min(0.32, speed * speed * 0.32) : 0, 0.1);
    S(this.windFilter.frequency, 350 + speed * 1050, 0.1);
    S(this.scrGain.gain, active ? clamp01(slip) * 0.30 : 0, 0.04);
    S(this.scrFilter.frequency, 850 + clamp01(slip) * 280 + speed * 220, 0.05);
    S(this.roadGain.gain, active ? speed * 0.22 * (offroad ? 1.9 : 1) : 0, 0.09);
    S(this.roadFilter.frequency, offroad ? 340 : 210, 0.12);
    S(this.nitroGain.gain, nitro ? 0.13 : 0, nitro ? 0.05 : 0.2);
    S(this.rainGain.gain, active ? rain * 0.10 : 0, 0.2);
    S(this.rainFilter.frequency, 4200 + rain * 1200, 0.2);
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

  // impact: noise burst (brightness scales with strength) + sub thump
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
}
