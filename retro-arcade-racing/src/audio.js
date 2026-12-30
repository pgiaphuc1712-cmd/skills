// Synthesized race audio (WebAudio): engine (detuned saws through a lowpass),
// wind, tyre screech and UI bleeps. No audio assets.
import { clamp } from './util.js';

export class RaceAudio {
  constructor() {
    this.ready = false;
    this.muted = false;
  }

  init() {
    if (this.ready) return;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.85;
    this.master.connect(ctx.destination);

    // engine: two detuned saws + sub square -> lowpass
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 420;
    this.engFilter.Q.value = 2.2;
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0.0;
    this.engFilter.connect(this.engGain).connect(this.master);
    this.osc1 = ctx.createOscillator(); this.osc1.type = 'sawtooth'; this.osc1.frequency.value = 55;
    this.osc2 = ctx.createOscillator(); this.osc2.type = 'sawtooth'; this.osc2.frequency.value = 55; this.osc2.detune.value = 11;
    this.oscSub = ctx.createOscillator(); this.oscSub.type = 'square'; this.oscSub.frequency.value = 27;
    const g1 = ctx.createGain(); g1.gain.value = 0.5;
    const g2 = ctx.createGain(); g2.gain.value = 0.32;
    const gs = ctx.createGain(); gs.gain.value = 0.5;
    this.osc1.connect(g1).connect(this.engFilter);
    this.osc2.connect(g2).connect(this.engFilter);
    this.oscSub.connect(gs).connect(this.engFilter);
    this.osc1.start(); this.osc2.start(); this.oscSub.start();

    // shared noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    const mkNoise = () => {
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      return src;
    };
    // wind
    this.windSrc = mkNoise();
    this.windFilter = ctx.createBiquadFilter(); this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 500; this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    this.windSrc.connect(this.windFilter).connect(this.windGain).connect(this.master);
    this.windSrc.start();
    // screech
    this.scrSrc = mkNoise();
    this.scrFilter = ctx.createBiquadFilter(); this.scrFilter.type = 'bandpass';
    this.scrFilter.frequency.value = 1150; this.scrFilter.Q.value = 7;
    this.scrGain = ctx.createGain(); this.scrGain.gain.value = 0;
    this.scrSrc.connect(this.scrFilter).connect(this.scrGain).connect(this.master);
    this.scrSrc.start();

    this.ready = true;
  }

  setMuted(m) {
    this.muted = m;
    if (this.ready) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }

  // rpmNorm 0..1 within current gear, speedNorm 0..1 of top speed, slip 0..1
  update(rpmNorm, speedNorm, slip, throttle, active) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const f = 52 + rpmNorm * 215;
    this.osc1.frequency.setTargetAtTime(f, t, 0.05);
    this.osc2.frequency.setTargetAtTime(f * 1.007, t, 0.05);
    this.oscSub.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.engFilter.frequency.setTargetAtTime(320 + rpmNorm * 1900 + throttle * 700, t, 0.06);
    this.engGain.gain.setTargetAtTime(active ? 0.10 + throttle * 0.13 + rpmNorm * 0.03 : 0.035, t, 0.08);
    this.windFilter.frequency.setTargetAtTime(380 + speedNorm * 1050, t, 0.1);
    this.windGain.gain.setTargetAtTime(active ? speedNorm * speedNorm * 0.20 : 0, t, 0.1);
    this.scrGain.gain.setTargetAtTime(active ? clamp(slip, 0, 1) * 0.16 : 0, t, 0.04);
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

  thud() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.24);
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
