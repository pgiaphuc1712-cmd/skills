// Procedural engine and vehicle audio built from Web Audio oscillators, filters and noise.
// Each powertrain type (na / turbo / super / ev) has its own harmonic and induction layers.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function makeNoise(ctx, seconds = 2) {
  const len = ctx.sampleRate * seconds;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i++) {           // pink-ish noise via filtered white noise
    const w = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.95 * b2 + w * 0.048;
    d[i] = (b0 + b1 + b2 + w * 0.2) * 0.55;
  }
  return buf;
}

function tanhCurve(k = 6) {
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
  return c;
}

export class AudioEngine {
  constructor() {
    this.ctx = null; this.started = false; this.muted = false;
    this.vol = { master: 0.8, engine: 0.9, tyre: 0.7, fx: 0.7, ambient: 0.5 };
    this.carType = 'na';
  }
  start() {
    if (this.started) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC({ latencyHint: 'interactive' });
    this.started = true;
    this.master = ctx.createGain(); this.master.gain.value = this.vol.master;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.noise = makeNoise(ctx, 3);
    this.buildAmbient();
    this.buildTyre();
    this.buildFx();
    this.buildEngine();
  }
  src(loop = true) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = loop;
    s.loopStart = Math.random() * 1.5; s.start(0, Math.random());
    return s;
  }
  g(v = 0, bus = this.master) { const n = this.ctx.createGain(); n.gain.value = v; n.connect(bus); return n; }
  buildAmbient() {
    const c = this.ctx;
    this.ambBus = this.g(this.vol.ambient * 0.9);
    // city hum (low transformer tone) + wind + rain
    this.hum = c.createOscillator(); this.hum.type = 'sine'; this.hum.frequency.value = 50;
    const hg = this.g(0.02, this.ambBus); this.hum.connect(hg); this.hum.start();
    this.windSrc = this.src(); this.windF = c.createBiquadFilter(); this.windF.type = 'lowpass'; this.windF.frequency.value = 600;
    this.windG = this.g(0.0); this.windSrc.connect(this.windF); this.windF.connect(this.windG); this.windG.connect(this.ambBus);
    this.rainSrc = this.src(); this.rainF = c.createBiquadFilter(); this.rainF.type = 'bandpass'; this.rainF.frequency.value = 3800; this.rainF.Q.value = 0.5;
    this.rainG = this.g(0.0); this.rainSrc.connect(this.rainF); this.rainF.connect(this.rainG); this.rainG.connect(this.ambBus);
    this.thunderBus = this.g(0.9, this.master);
  }
  buildTyre() {
    const c = this.ctx;
    this.tyreBus = this.g(this.vol.tyre);
    this.squealSrc = this.src(); this.squealF = c.createBiquadFilter(); this.squealF.type = 'bandpass'; this.squealF.frequency.value = 2100; this.squealF.Q.value = 7;
    this.squealG = this.g(0); this.squealSrc.connect(this.squealF); this.squealF.connect(this.squealG); this.squealG.connect(this.tyreBus);
    this.roarSrc = this.src(); this.roarF = c.createBiquadFilter(); this.roarF.type = 'lowpass'; this.roarF.frequency.value = 900;
    this.roarG = this.g(0); this.roarSrc.connect(this.roarF); this.roarF.connect(this.roarG); this.roarG.connect(this.tyreBus);
    this.wetHiF = c.createBiquadFilter(); this.wetHiF.type = 'highpass'; this.wetHiF.frequency.value = 1400;
    this.wetG = this.g(0); this.roarSrc.connect(this.wetHiF); this.wetHiF.connect(this.wetG); this.wetG.connect(this.tyreBus);
  }
  buildFx() {
    const c = this.ctx;
    this.fxBus = this.g(this.vol.fx);
    // nitrous: pressurised hiss + sweep
    this.nitroSrc = this.src(); this.nitroF = c.createBiquadFilter(); this.nitroF.type = 'bandpass'; this.nitroF.frequency.value = 900; this.nitroF.Q.value = 1.2;
    this.nitroG = this.g(0); this.nitroSrc.connect(this.nitroF); this.nitroF.connect(this.nitroG); this.nitroG.connect(this.fxBus);
    // turbo whine + blow-off valve
    this.turboSrc = this.src(); this.turboF = c.createBiquadFilter(); this.turboF.type = 'bandpass'; this.turboF.frequency.value = 3000; this.turboF.Q.value = 8;
    this.turboG = this.g(0); this.turboSrc.connect(this.turboF); this.turboF.connect(this.turboG); this.turboG.connect(this.fxBus);
    this.bovSrc = this.src(); this.bovF = c.createBiquadFilter(); this.bovF.type = 'bandpass'; this.bovF.frequency.value = 1800; this.bovF.Q.value = 2.5;
    this.bovG = this.g(0); this.bovSrc.connect(this.bovF); this.bovF.connect(this.bovG); this.bovG.connect(this.fxBus);
    // supercharger: belt-driven high whine (sine stack)
    this.scOsc = c.createOscillator(); this.scOsc.type = 'triangle'; this.scOsc.frequency.value = 800;
    this.scOsc2 = c.createOscillator(); this.scOsc2.type = 'sine'; this.scOsc2.frequency.value = 1600;
    this.scG = this.g(0); this.scOsc.connect(this.scG); this.scOsc2.connect(this.scG); this.scG.connect(this.fxBus);
    this.scOsc.start(); this.scOsc2.start();
    // gear / shift clunk, ev inverter whine
    this.evOsc = c.createOscillator(); this.evOsc.type = 'sine'; this.evOsc.frequency.value = 400;
    this.evOsc2 = c.createOscillator(); this.evOsc2.type = 'triangle'; this.evOsc2.frequency.value = 800;
    this.evG = this.g(0); this.evOsc.connect(this.evG); this.evOsc2.connect(this.evG); this.evG.connect(this.fxBus);
    this.evOsc.start(); this.evOsc2.start();
    this.thunderSrc = this.src(); this.thunderF = c.createBiquadFilter(); this.thunderF.type = 'lowpass'; this.thunderF.frequency.value = 140;
    this.thunderG = this.g(0, this.thunderBus); this.thunderSrc.connect(this.thunderF); this.thunderF.connect(this.thunderG);
  }
  buildEngine() {
    const c = this.ctx;
    this.engBus = this.g(this.vol.engine);
    this.engFilter = c.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 2000; this.engFilter.Q.value = 0.7;
    this.shaper = c.createWaveShaper(); this.shaper.curve = tanhCurve(4); this.shaper.oversample = '4x';
    this.engFilter.connect(this.shaper); this.shaper.connect(this.engBus);
    this.osc = []; this.oscG = [];
    const shape = [['sawtooth', 1.0, 1.0], ['sawtooth', 1.004, 0.7], ['square', 0.5, 0.35], ['triangle', 2.0, 0.25], ['sawtooth', 3.0, 0.12]];
    for (const [t, mult, amp] of shape) {
      const o = c.createOscillator(); o.type = t; o.frequency.value = 40;
      const g = this.g(0, this.engFilter); o.connect(g); o.start();
      this.osc.push({ o, mult }); this.oscG.push({ g, amp });
    }
    // exhaust rumble and intake bark
    this.exSrc = this.src(); this.exF = c.createBiquadFilter(); this.exF.type = 'bandpass'; this.exF.frequency.value = 180; this.exF.Q.value = 1.4;
    this.exG = this.g(0, this.engBus); this.exSrc.connect(this.exF); this.exF.connect(this.exG);
    this.inSrc = this.src(); this.inF = c.createBiquadFilter(); this.inF.type = 'bandpass'; this.inF.frequency.value = 900; this.inF.Q.value = 2.0;
    this.inG = this.g(0, this.engBus); this.inSrc.connect(this.inF); this.inF.connect(this.inG);
    // gear-ratio whine for transmission
    this.gearOsc = c.createOscillator(); this.gearOsc.type = 'sine'; this.gearOsc.frequency.value = 200;
    this.gearG = this.g(0, this.engBus); this.gearOsc.connect(this.gearG); this.gearOsc.start();
  }
  setCarType(type) { this.carType = type; }
  // Per-frame engine state: rpm, redline, cylinders, throttle 0..1, boost 0..1, load, type, speed (m/s)
  updateEngine(raw, dt) {
    if (!this.started) return;
    // sanitise inputs: a missing or NaN field must never reach an AudioParam (Web Audio throws on non-finite values)
    const f = (v, d = 0) => (Number.isFinite(v) ? v : d);
    const p = {
      type: raw.type || 'na', rpm: f(raw.rpm, 800), cyl: f(raw.cyl, 6), throttle: f(raw.throttle), boost: f(raw.boost),
      nitro: !!raw.nitro, speed: f(raw.speed), slip: f(raw.slip), wet: f(raw.wet), rain: f(raw.rain),
    };
    const c = this.ctx, t = c.currentTime, k = 0.06;
    const firing = p.type === 'ev' ? 0 : (p.rpm / 60) * (p.cyl / 2);
    const thr = clamp(p.throttle, 0, 1);
    const load = clamp(thr * 0.8 + p.boost * 0.4 + (p.nitro ? 0.5 : 0), 0, 1.3);
    if (p.type === 'ev') {
      // inverter whine tracks motor frequency; gear whine rises with speed, regen whine when lifting
      const f = (p.rpm / 60) * 4.2;
      this.evOsc.frequency.setTargetAtTime(f, t, 0.03);
      this.evOsc2.frequency.setTargetAtTime(f * 2.02, t, 0.03);
      this.evG.gain.setTargetAtTime(0.02 + 0.2 * thr + (thr < 0.05 ? 0.06 * clamp(p.speed / 40, 0, 1) : 0), t, 0.05);
      this.gearOsc.frequency.setTargetAtTime(f * 0.5, t, 0.05);
      this.gearG.gain.setTargetAtTime(0.02 + 0.08 * thr, t, 0.05);
      this.engFilter.frequency.setTargetAtTime(1200 + 4000 * thr, t, 0.05);
      this.osc.forEach((x, i) => { this.oscG[i].g.gain.setTargetAtTime(0.0, t, k); });
      this.exG.gain.setTargetAtTime(0.005, t, k);
      this.inG.gain.setTargetAtTime(0.02 * thr, t, k);
    } else {
      const base = Math.max(12, firing);
      this.osc.forEach((x, i) => {
        x.o.frequency.setTargetAtTime(base * x.mult, t, 0.015);
        this.oscG[i].g.gain.setTargetAtTime(this.oscG[i].amp * (0.25 + 0.75 * load) * 0.22, t, k);
      });
      this.engFilter.frequency.setTargetAtTime(700 + 3200 * load + p.rpm * 0.12, t, 0.03);
      const lowExhaust = clamp(1 - p.rpm / 9000, 0.3, 1);
      this.exF.frequency.setTargetAtTime(Math.max(80, base * 0.9), t, 0.03);
      this.exG.gain.setTargetAtTime(0.1 * (0.25 + 0.75 * load) * lowExhaust, t, k);
      this.inF.frequency.setTargetAtTime(600 + p.rpm * 0.35, t, 0.03);
      this.inG.gain.setTargetAtTime(0.03 + 0.1 * thr * clamp(p.rpm / 7000, 0.2, 1), t, k);
      this.gearOsc.frequency.setTargetAtTime(base * 2.6, t, 0.03);
      this.gearG.gain.setTargetAtTime(0.012 + 0.03 * thr, t, k);
      this.evG.gain.setTargetAtTime(0, t, k);
    }
    // turbo whine / BOV, supercharger whine
    const boost = clamp(p.boost, 0, 1);
    if (p.type === 'turbo') {
      this.turboF.frequency.setTargetAtTime(2400 + 4800 * boost, t, 0.05);
      this.turboG.gain.setTargetAtTime(0.02 + 0.2 * boost * thr, t, 0.08);
    } else this.turboG.gain.setTargetAtTime(0, t, 0.05);
    if (p.type === 'super') {
      const f = (p.rpm / 60) * 2.6 * (p.cyl / 4 > 0 ? 1 : 1);
      this.scOsc.frequency.setTargetAtTime(f, t, 0.03);
      this.scOsc2.frequency.setTargetAtTime(f * 2.01, t, 0.03);
      this.scG.gain.setTargetAtTime(0.012 + 0.08 * thr * boost, t, 0.05);
    } else this.scG.gain.setTargetAtTime(0, t, 0.05);
    // wind, rain
    const sp = clamp(p.speed / 70, 0, 1.4);
    this.windF.frequency.setTargetAtTime(300 + 1400 * sp, t, 0.2);
    this.windG.gain.setTargetAtTime(0.02 + 0.22 * sp * sp, t, 0.2);
    this.rainG.gain.setTargetAtTime(0.1 * p.rain, t, 0.5);
    this.hum.frequency.setTargetAtTime(50, t, 1);
    // tyres: squeal from slip, roar from speed; wet road hiss
    const slip = clamp(p.slip, 0, 1), roar = clamp(p.speed / 45, 0, 1.2);
    this.squealG.gain.setTargetAtTime(0.5 * slip * slip, t, 0.04);
    this.squealF.frequency.setTargetAtTime(1600 + 1200 * slip, t, 0.05);
    this.roarG.gain.setTargetAtTime(0.02 + 0.12 * roar * roar, t, 0.1);
    this.wetG.gain.setTargetAtTime(0.02 * roar * (p.wet || 0), t, 0.1);
    this.nitroG.gain.setTargetAtTime(p.nitro ? 0.22 : 0, t, 0.08);
    this.nitroF.frequency.setTargetAtTime(p.nitro ? 2200 : 800, t, 0.25);
  }
  bov() { if (!this.started) return; const t = this.ctx.currentTime; this.bovG.gain.cancelScheduledValues(t); this.bovG.gain.setValueAtTime(0.35, t); this.bovG.gain.exponentialRampToValueAtTime(0.0005, t + 0.45); }
  shift() {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    const n = this.src(false), f = this.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1200;
    const g = this.g(0, this.fxBus); n.connect(f); f.connect(g);
    g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    n.start(t, 0.1, 0.12);
  }
  thunder(delay, intensity = 1) {
    if (!this.started) return;
    const t = this.ctx.currentTime + delay;
    this.thunderG.gain.cancelScheduledValues(t);
    this.thunderG.gain.setValueAtTime(0.0, t);
    this.thunderG.gain.linearRampToValueAtTime(0.9 * intensity, t + 0.15);
    this.thunderG.gain.exponentialRampToValueAtTime(0.001, t + 3.5);
  }
  setVolume(key, v) {
    this.vol[key] = v;
    if (!this.started) return;
    const map = { master: this.master, engine: this.engBus, tyre: this.tyreBus, fx: this.fxBus, ambient: this.ambBus };
    if (map[key]) map[key].gain.setTargetAtTime(key === 'ambient' ? v * 0.9 : v, this.ctx.currentTime, 0.05);
  }
  setMuted(m) { this.muted = m; if (this.started) this.master.gain.setTargetAtTime(m ? 0 : this.vol.master, this.ctx.currentTime, 0.05); }
  stop() { if (this.started) this.ctx.suspend(); }
}
