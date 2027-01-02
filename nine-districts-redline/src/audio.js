// Everything you hear is synthesised at runtime: engine, wind, tyres, impacts,
// UI, and a layered synthwave score that adds a stem per district.

const MINOR = [0, 2, 3, 5, 7, 8, 10]; // natural minor
const PROGRESSION = [
  [45, 0], // A2
  [41, 0], // F2
  [48, 0], // C3
  [43, 0], // G2
];

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

function safeParam(param, method, value, ...rest) {
  if (!param || !Number.isFinite(value)) return;
  const args = rest.map((v) => (Number.isFinite(v) ? Math.max(0.0001, v) : 0.0001));
  param[method](value, ...args);
}

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.musicOn = false;
    this.district = 0;
    this.masterVolume = 0.8;
    this.musicVolume = 0.55;
    this.sfxVolume = 0.9;
    this.muted = false;
    this.step = 0;
    this.nextNoteTime = 0;
    this._boostNodes = null;
    this._driftGain = null;
    this._engine = null;
    this.paused = false;
  }

  init() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    const ctx = this.ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.masterVolume;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16;
    this.comp.knee.value = 22;
    this.comp.ratio.value = 3.5;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.22;
    this.master.connect(this.comp);
    this.comp.connect(ctx.destination);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicVolume;
    this.musicBus.connect(this.master);
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.sfxVolume;
    this.sfxBus.connect(this.master);

    // shared noise buffer
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // music stems
    this.stems = [];
    for (let i = 0; i < 9; i++) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.musicBus);
      this.stems.push(g);
    }
    // delay send used by arps and lead
    this.delay = ctx.createDelay(1.2);
    this.delay.delayTime.value = 0.234;
    this.feedback = ctx.createGain();
    this.feedback.gain.value = 0.34;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 2400;
    this.delay.connect(delayFilter);
    delayFilter.connect(this.feedback);
    this.feedback.connect(this.delay);
    delayFilter.connect(this.musicBus);

    this._buildEngine();
    this._buildWind();
    this._buildDrift();
    this.ready = true;
    this.setDistrict(this.district);
  }

  _buildEngine() {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0.0;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    filter.Q.value = 6;

    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1024) * 2 - 1;
      curve[i] = Math.tanh(x * 2.4);
    }
    shaper.curve = curve;

    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 60;
    const o2 = ctx.createOscillator();
    o2.type = 'sawtooth';
    o2.frequency.value = 61.5;
    const o3 = ctx.createOscillator();
    o3.type = 'square';
    o3.frequency.value = 30;
    const g1 = ctx.createGain();
    g1.gain.value = 0.32;
    const g2 = ctx.createGain();
    g2.gain.value = 0.26;
    const g3 = ctx.createGain();
    g3.gain.value = 0.22;

    o1.connect(g1);
    o2.connect(g2);
    o3.connect(g3);
    g1.connect(filter);
    g2.connect(filter);
    g3.connect(filter);
    filter.connect(shaper);
    shaper.connect(out);
    out.connect(this.sfxBus);
    o1.start();
    o2.start();
    o3.start();

    // intake hiss
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    noise.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 1100;
    nf.Q.value = 0.9;
    const ng = ctx.createGain();
    ng.gain.value = 0.0;
    noise.connect(nf);
    nf.connect(ng);
    ng.connect(this.sfxBus);
    noise.start();

    this._engine = { out, filter, o1, o2, o3, ng, nf };
  }

  _buildWind() {
    const ctx = this.ctx;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    noise.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 620;
    f.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.value = 0;
    noise.connect(f);
    f.connect(g);
    g.connect(this.sfxBus);
    noise.start();
    this._wind = { g, f };
  }

  _buildDrift() {
    const ctx = this.ctx;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    noise.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2100;
    f.Q.value = 5.5;
    const g = ctx.createGain();
    g.gain.value = 0;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 9;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 240;
    lfo.connect(lfoGain);
    lfoGain.connect(f.frequency);
    lfo.start();
    noise.connect(f);
    f.connect(g);
    g.connect(this.sfxBus);
    noise.start();
    this._drift = { g, f, lfo };
  }

  engine(rpm, throttle, drifting, speed) {
    if (!this.ready || this.muted) return;
    const t = this.ctx.currentTime;
    const base = 46 + rpm * 210;
    safeParam(this._engine.o1.frequency, 'setTargetAtTime', base, t, 0.06);
    safeParam(this._engine.o2.frequency, 'setTargetAtTime', base * 1.012, t, 0.06);
    safeParam(this._engine.o3.frequency, 'setTargetAtTime', base * 0.5, t, 0.08);
    safeParam(this._engine.filter.frequency, 'setTargetAtTime', 480 + rpm * 2600, t, 0.08);
    const target = 0.05 + throttle * 0.075 + Math.min(0.05, speed * 0.0006);
    safeParam(this._engine.out.gain, 'setTargetAtTime', this.paused ? 0 : target, t, 0.1);
    safeParam(this._engine.ng.gain, 'setTargetAtTime', this.paused ? 0 : 0.008 + rpm * 0.02, t, 0.1);
    safeParam(this._wind.g.gain, 'setTargetAtTime', this.paused ? 0 : Math.min(0.09, speed * 0.0009), t, 0.25);
    safeParam(this._wind.f.frequency, 'setTargetAtTime', 400 + speed * 12, t, 0.25);
    void drifting;
  }

  drift(active, amount) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    safeParam(this._drift.g.gain, 'setTargetAtTime', this.paused || !active ? 0 : 0.06 + amount * 0.11, t, 0.05);
    safeParam(this._drift.f.frequency, 'setTargetAtTime', 1500 + amount * 1600, t, 0.1);
    safeParam(this._drift.lfo.frequency, 'setTargetAtTime', 6 + amount * 12, t, 0.1);
  }

  boost(active) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    if (active && !this._boostNodes) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 900;
      f.Q.value = 1.2;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      safeParam(g.gain, 'setTargetAtTime', 0.14, t, 0.06);
      src.connect(f);
      f.connect(g);
      g.connect(this.sfxBus);
      src.start();
      safeParam(f.frequency, 'setTargetAtTime', 2600, t, 0.4);
      this._boostNodes = { src, g, f };
    } else if (!active && this._boostNodes) {
      const { src, g } = this._boostNodes;
      safeParam(g.gain, 'setTargetAtTime', 0, t, 0.08);
      src.stop(t + 0.4);
      this._boostNodes = null;
    }
  }

  crash(intensity = 1) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1800;
    const g = ctx.createGain();
    safeParam(g.gain, 'setValueAtTime', 0.5 * intensity, t);
    safeParam(g.gain, 'exponentialRampToValueAtTime', 0.001, t + 0.45);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfxBus);
    src.start(t);
    src.stop(t + 0.5);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    safeParam(osc.frequency, 'setValueAtTime', 120, t);
    safeParam(osc.frequency, 'exponentialRampToValueAtTime', 38, t + 0.3);
    const og = ctx.createGain();
    safeParam(og.gain, 'setValueAtTime', 0.4 * intensity, t);
    safeParam(og.gain, 'exponentialRampToValueAtTime', 0.001, t + 0.4);
    osc.connect(og);
    og.connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.42);
  }

  land(intensity = 1) {
    this.crash(intensity * 0.45);
  }

  _bell(freq, time, dur = 0.5, gain = 0.12, type = 'sine') {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    safeParam(g.gain, 'setValueAtTime', 0, time);
    safeParam(g.gain, 'linearRampToValueAtTime', gain, time + 0.01);
    safeParam(g.gain, 'exponentialRampToValueAtTime', 0.0001, time + dur);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(time);
    osc.stop(time + dur + 0.05);
  }

  sealBreak() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const notes = [72, 76, 79, 84, 88];
    notes.forEach((n, i) => this._bell(midi(n), t + i * 0.045, 0.7, 0.11, 'triangle'));
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 3200;
    const g = this.ctx.createGain();
    safeParam(g.gain, 'setValueAtTime', 0.22, t);
    safeParam(g.gain, 'exponentialRampToValueAtTime', 0.001, t + 0.6);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfxBus);
    src.start(t);
    src.stop(t + 0.65);
  }

  sealFail() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    safeParam(osc.frequency, 'setValueAtTime', 220, t);
    safeParam(osc.frequency, 'exponentialRampToValueAtTime', 70, t + 0.5);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    const g = this.ctx.createGain();
    safeParam(g.gain, 'setValueAtTime', 0.22, t);
    safeParam(g.gain, 'exponentialRampToValueAtTime', 0.001, t + 0.55);
    osc.connect(f);
    f.connect(g);
    g.connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.6);
  }

  beep(freq = 660, dur = 0.1, kind = '') {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this._bell(freq, t, dur, kind === 'go' ? 0.18 : 0.09, kind === 'go' ? 'square' : 'sine');
    if (kind === 'go') this._bell(freq * 1.5, t + 0.02, 0.32, 0.1, 'triangle');
  }

  districtStinger(index) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const base = 57 + (index % 4) * 2;
    [0, 3, 7, 12].forEach((iv, i) => this._bell(midi(base + iv), t + i * 0.06, 0.5, 0.07, 'triangle'));
  }

  finishFanfare() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const seq = [69, 72, 76, 81, 84, 88];
    seq.forEach((n, i) => {
      this._bell(midi(n), t + i * 0.12, 1.1, 0.11, 'triangle');
      this._bell(midi(n + 12), t + i * 0.12, 0.7, 0.05, 'sine');
    });
  }

  stormFail() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    [57, 55, 53, 50].forEach((n, i) => this._bell(midi(n), t + i * 0.22, 1.0, 0.1, 'sawtooth'));
  }

  // ------------------------------------------------------------ music
  startMusic() {
    if (!this.ready || this.musicOn) return;
    this.musicOn = true;
    this.step = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.1;
    this.setDistrict(this.district);
  }

  stopMusic() {
    this.musicOn = false;
    this.stems.forEach((s) => safeParam(s.gain, 'setTargetAtTime', 0, this.ctx.currentTime, 0.2));
  }

  setDistrict(index) {
    this.district = index;
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    // stem 0 bass, 1 pad, 2 hat, 3 kick, 4 arp, 5 snare, 6 lead, 7 shimmer, 8 riser
    const active = [
      [0, 1],
      [0, 1, 2],
      [0, 1, 2, 3],
      [0, 1, 2, 3, 4],
      [0, 1, 2, 3, 4, 5],
      [0, 1, 2, 3, 4, 5, 6],
      [0, 1, 2, 3, 4, 5, 6, 7],
      [0, 1, 2, 3, 4, 5, 6, 7],
      [0, 1, 2, 3, 4, 5, 6, 7, 8],
    ][Math.min(index, 8)];
    this.stems.forEach((s, i) => {
      const target = !this.musicOn ? 0 : active.includes(i) ? this._stemLevel(i) : 0;
      safeParam(s.gain, 'setTargetAtTime', target, t, 0.8);
    });
  }

  _stemLevel(i) {
    return [0.5, 0.3, 0.16, 0.42, 0.3, 0.2, 0.22, 0.14, 0.1][i] ?? 0.2;
  }

  pause(on) {
    if (!this.ready) return;
    this.paused = on;
    const t = this.ctx.currentTime;
    safeParam(this.master.gain, 'setTargetAtTime', on ? 0.06 : this.muted ? 0 : this.masterVolume, t, 0.12);
  }

  setVolumes({ master, music, muted }) {
    if (master !== undefined) this.masterVolume = master;
    if (music !== undefined) this.musicVolume = music;
    if (muted !== undefined) this.muted = muted;
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    safeParam(this.master.gain, 'setTargetAtTime', this.muted ? 0 : this.masterVolume, t, 0.05);
    safeParam(this.musicBus.gain, 'setTargetAtTime', this.musicVolume, t, 0.05);
  }

  // schedule the score
  tick() {
    if (!this.ready || !this.musicOn || this.paused) return;
    const ctx = this.ctx;
    if (this.nextNoteTime < ctx.currentTime) this.nextNoteTime = ctx.currentTime + 0.05;
    while (this.nextNoteTime < ctx.currentTime + 0.22) {
      this._scheduleStep(this.step, this.nextNoteTime);
      this.step = (this.step + 1) % 64;
      this.nextNoteTime += 60 / 132 / 4;
    }
  }

  _scheduleStep(step, time) {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const chord = PROGRESSION[bar % PROGRESSION.length][0];
    const beatsPerSec = 0.5;

    // bass: driving eighths with a fifth stab
    if (s % 2 === 0) {
      const note = chord - 12 + (s === 12 ? 7 : 0);
      this._synth(this.stems[0], time, midi(note), 0.16, 'sawtooth', 220, 0.26);
    }
    // pad: chord on the bar
    if (s === 0) {
      [0, 3, 7, 10].forEach((iv) => {
        this._synth(this.stems[1], time, midi(chord + 12 + iv), 1.6, 'sawtooth', 700, 0.07, 0.35);
      });
    }
    // hats
    if (s % 2 === 0) this._hat(this.stems[2], time, s % 8 === 0 ? 0.1 : 0.05);
    // kick
    if (s === 0 || s === 6 || s === 10) this._kick(this.stems[3], time);
    // arp
    if (s % 2 === 1) {
      const scaleNote = MINOR[(step * 3) % 7];
      this._synth(this.stems[4], time, midi(chord + 12 + scaleNote + 12), 0.12, 'triangle', 2600, 0.2, 0.01, true);
    }
    // snare
    if (s === 4 || s === 12) this._snare(this.stems[5], time);
    // lead: sparse long notes
    if (s === 2 && bar % 2 === 0) {
      const n = chord + 24 + MINOR[(bar * 2) % 7];
      this._synth(this.stems[6], time, midi(n), 0.7, 'square', 3200, 0.09, 0.05, true);
    }
    // shimmer
    if (s === 8) {
      this._synth(this.stems[7], time, midi(chord + 36), 1.2, 'sine', 6000, 0.05);
    }
    // riser into the finale
    if (this.district >= 8 && s === 0 && bar === 3) {
      this._riser(this.stems[8], time);
    }
    void beatsPerSec;
  }

  _synth(bus, time, freq, dur, type, cutoff, gain, attack = 0.005, delaySend = false) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    f.Q.value = 1.2;
    const g = ctx.createGain();
    safeParam(g.gain, 'setValueAtTime', 0, time);
    safeParam(g.gain, 'linearRampToValueAtTime', gain, time + attack);
    safeParam(g.gain, 'exponentialRampToValueAtTime', 0.0001, time + dur);
    osc.connect(f);
    f.connect(g);
    g.connect(bus);
    if (delaySend) g.connect(this.delay);
    osc.start(time);
    osc.stop(time + dur + 0.05);
  }

  _hat(bus, time, gain) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 1.6;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7000;
    const g = ctx.createGain();
    safeParam(g.gain, 'setValueAtTime', gain, time);
    safeParam(g.gain, 'exponentialRampToValueAtTime', 0.0001, time + 0.05);
    src.connect(f);
    f.connect(g);
    g.connect(bus);
    src.start(time, Math.random());
    src.stop(time + 0.07);
  }

  _snare(bus, time) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    f.Q.value = 0.8;
    const g = ctx.createGain();
    safeParam(g.gain, 'setValueAtTime', 0.22, time);
    safeParam(g.gain, 'exponentialRampToValueAtTime', 0.0001, time + 0.18);
    src.connect(f);
    f.connect(g);
    g.connect(bus);
    src.start(time, Math.random());
    src.stop(time + 0.2);
  }

  _kick(bus, time) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    safeParam(osc.frequency, 'setValueAtTime', 120, time);
    safeParam(osc.frequency, 'exponentialRampToValueAtTime', 42, time + 0.12);
    const g = ctx.createGain();
    safeParam(g.gain, 'setValueAtTime', 0.65, time);
    safeParam(g.gain, 'exponentialRampToValueAtTime', 0.0001, time + 0.22);
    osc.connect(g);
    g.connect(bus);
    osc.start(time);
    osc.stop(time + 0.24);
  }

  _riser(bus, time) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    safeParam(osc.frequency, 'setValueAtTime', 200, time);
    safeParam(osc.frequency, 'exponentialRampToValueAtTime', 1800, time + 1.8);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    safeParam(f.frequency, 'setValueAtTime', 400, time);
    safeParam(f.frequency, 'exponentialRampToValueAtTime', 6000, time + 1.8);
    const g = ctx.createGain();
    safeParam(g.gain, 'setValueAtTime', 0.0001, time);
    safeParam(g.gain, 'linearRampToValueAtTime', 0.12, time + 1.6);
    safeParam(g.gain, 'exponentialRampToValueAtTime', 0.0001, time + 1.9);
    osc.connect(f);
    f.connect(g);
    g.connect(bus);
    osc.start(time);
    osc.stop(time + 2);
  }
}
