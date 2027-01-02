// Procedural WebAudio: engine, skid, wind, layered music, SFX. No audio files.
export class AudioEngine {
  constructor() {
    this.ctx = null; this.muted = false;
    this.musicVol = 0.6; this.sfxVol = 0.8;
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = 0.9; this.master.connect(ctx.destination);
    this.musicGain = ctx.createGain(); this.musicGain.gain.value = this.musicVol * 0.5; this.musicGain.connect(this.master);
    this.sfxGain = ctx.createGain(); this.sfxGain.gain.value = this.sfxVol; this.sfxGain.connect(this.master);

    // engine: saw + sub square through lowpass
    this.engOsc = ctx.createOscillator(); this.engOsc.type = 'sawtooth';
    this.engSub = ctx.createOscillator(); this.engSub.type = 'square';
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 420; this.engFilter.Q.value = 2.2;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    this.engOsc.connect(this.engFilter); this.engSub.connect(this.engFilter);
    this.engFilter.connect(this.engGain); this.engGain.connect(this.sfxGain);
    this.engOsc.start(); this.engSub.start();

    // noise buffer (skid + wind share it)
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this.skidSrc = ctx.createBufferSource(); this.skidSrc.buffer = this.noiseBuf; this.skidSrc.loop = true;
    this.skidFilter = ctx.createBiquadFilter(); this.skidFilter.type = 'bandpass'; this.skidFilter.frequency.value = 900; this.skidFilter.Q.value = 1.1;
    this.skidGain = ctx.createGain(); this.skidGain.gain.value = 0;
    this.skidSrc.connect(this.skidFilter); this.skidFilter.connect(this.skidGain); this.skidGain.connect(this.sfxGain);
    this.skidSrc.start();

    this.windSrc = ctx.createBufferSource(); this.windSrc.buffer = this.noiseBuf; this.windSrc.loop = true; this.windSrc.playbackRate.value = 0.7;
    this.windFilter = ctx.createBiquadFilter(); this.windFilter.type = 'lowpass'; this.windFilter.frequency.value = 500;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    this.windSrc.connect(this.windFilter); this.windFilter.connect(this.windGain); this.windGain.connect(this.sfxGain);
    this.windSrc.start();

    this.startMusic();
  }
  setVolumes(music, sfx, muted) {
    this.musicVol = music; this.sfxVol = sfx; this.muted = muted;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(muted ? 0 : 0.9, t, 0.05);
    this.musicGain.gain.setTargetAtTime(music * 0.5, t, 0.05);
    this.sfxGain.gain.setTargetAtTime(sfx, t, 0.05);
  }
  engine(rpm01, throttle, boosting, speed01) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = 55 + rpm01 * 235 + (boosting ? 26 : 0);
    this.engOsc.frequency.setTargetAtTime(base, t, 0.06);
    this.engSub.frequency.setTargetAtTime(base * 0.5 + 2, t, 0.06);
    this.engFilter.frequency.setTargetAtTime(360 + rpm01 * 1500 + (throttle > 0 ? 350 : 0), t, 0.08);
    this.engGain.gain.setTargetAtTime(0.055 + rpm01 * 0.075 + (throttle > 0 ? 0.03 : 0), t, 0.08);
  }
  skid(amount) {
    if (!this.ctx) return;
    this.skidGain.gain.setTargetAtTime(Math.min(0.22, amount * 0.22), this.ctx.currentTime, 0.05);
  }
  wind(speed01) {
    if (!this.ctx) return;
    this.windGain.gain.setTargetAtTime(Math.pow(speed01, 1.6) * 0.16, this.ctx.currentTime, 0.15);
    this.windFilter.frequency.setTargetAtTime(380 + speed01 * 1400, this.ctx.currentTime, 0.2);
  }
  engineOff() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engGain.gain.setTargetAtTime(0, t, 0.1);
    this.skidGain.gain.setTargetAtTime(0, t, 0.1);
    this.windGain.gain.setTargetAtTime(0, t, 0.1);
  }
  tone(freq, dur, type = 'sine', gain = 0.15, when = 0, glideTo = null, dest = null) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, glideTo), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest || this.sfxGain);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  noiseBurst(dur, filterFreq, gain, type = 'lowpass', when = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = filterFreq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.sfxGain);
    src.start(t0, Math.random()); src.stop(t0 + dur + 0.05);
  }
  // ---- SFX ----
  beep(finalBeep = false) { this.tone(finalBeep ? 880 : 440, finalBeep ? 0.5 : 0.16, 'square', 0.12); }
  gate() { [523, 659, 784].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.16, i * 0.07)); }
  finaleGate() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.17, i * 0.08)); }
  shard(combo = 1) { const f = 900 + Math.min(6, combo) * 90; this.tone(f, 0.12, 'sine', 0.1, 0, f * 1.5); }
  nearMiss() { this.noiseBurst(0.28, 2400, 0.14, 'bandpass'); this.tone(1320, 0.18, 'sine', 0.07, 0.03, 1760); }
  collision(strength = 0.5) {
    this.noiseBurst(0.18 + strength * 0.15, 300 + strength * 300, 0.18 + strength * 0.22);
    this.tone(90, 0.22, 'sine', 0.22 * strength + 0.06, 0, 38);
  }
  driftStart() { /* skid noise handles it */ }
  fanfare() { [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.55, 'triangle', 0.16, i * 0.11)); }
  fail() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.45, 'triangle', 0.14, i * 0.14)); }

  // ---- Music: dawn pad + bass pulse + pentatonic arp (lookahead scheduler) ----
  startMusic() {
    if (this._musicTimer) return;
    this._chordIdx = 0; this._nextNote = this.ctx.currentTime + 0.1; this._beat = 0;
    const CHORDS = [ // Am7, Fmaj7, Cmaj7, G6
      { root: 110.0, notes: [220, 261.6, 329.6, 392.0] },
      { root: 87.3, notes: [174.6, 220, 261.6, 329.6] },
      { root: 98.0, notes: [196, 246.9, 293.7, 392.0] },
      { root: 130.8, notes: [261.6, 329.6, 392.0, 493.9] },
    ];
    this._tick = () => {
      if (!this.ctx) return;
      const spb = 60 / 92; // 92 bpm quarter
      while (this._nextNote < this.ctx.currentTime + 0.35) {
        const at = this._nextNote, beat = this._beat;
        const chord = CHORDS[this._chordIdx % CHORDS.length];
        const when = at - this.ctx.currentTime;
        if (beat === 0) {
          for (const f of chord.notes) this.padNote(f, spb * 4 * 1.05, when);
        }
        // bass pulse on 8ths
        if (beat % 2 === 0) this.tone(chord.root, 0.32, 'triangle', 0.16, when, null, this.musicGain);
        if (beat % 8 === 6) this.tone(chord.root * 1.5, 0.22, 'triangle', 0.1, when, null, this.musicGain);
        // arp sparkle on offbeats, pentatonic-ish from chord tones x2
        if (beat % 2 === 1) {
          const seq = [0, 1, 2, 3, 2, 1, 2, 0];
          const f = chord.notes[seq[(beat >> 1) % 8]] * 2;
          this.tone(f, 0.28, 'sine', 0.055, when, null, this.musicGain);
        }
        this._nextNote += spb / 2; this._beat++;
        if (this._beat % 8 === 0) this._chordIdx++;
      }
    };
    this._musicTimer = setInterval(this._tick, 120);
  }
  padNote(freq, dur, when) {
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = freq * 1.003;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.045, t0 + dur * 0.35);
    g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); o2.connect(g); g.connect(this.musicGain);
    o.start(t0); o2.start(t0); o.stop(t0 + dur + 0.05); o2.stop(t0 + dur + 0.05);
  }
}
