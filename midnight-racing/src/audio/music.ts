// audio/music.ts — Audio bus system for mixing engine, tire, world, and music.

export interface AudioBuses {
  master: GainNode;
  engine: GainNode;
  tire: GainNode;
  world: GainNode;
  music: GainNode;
  ui: GainNode;
}

export interface AudioSettings {
  master: number;
  engine: number;
  tiresFX: number;
  environment: number;
  music: number;
  ui: number;
}

export function createAudioBuses(ctx: AudioContext): AudioBuses {
  const master = ctx.createGain();
  master.gain.value = 0.8;
  master.connect(ctx.destination);

  const engine = ctx.createGain();
  engine.gain.value = 0.9;
  engine.connect(master);

  const tire = ctx.createGain();
  tire.gain.value = 0.7;
  tire.connect(master);

  const world = ctx.createGain();
  world.gain.value = 0.8;
  world.connect(master);

  const music = ctx.createGain();
  music.gain.value = 0.5;
  music.connect(master);

  const ui = ctx.createGain();
  ui.gain.value = 0.6;
  ui.connect(master);

  return { master, engine, tire, world, music, ui };
}

export function applyAudioSettings(buses: AudioBuses, settings: AudioSettings): void {
  buses.master.gain.value = settings.master;
  buses.engine.gain.value = settings.engine;
  buses.tire.gain.value = settings.tiresFX;
  buses.world.gain.value = settings.environment;
  buses.music.gain.value = settings.music;
  buses.ui.gain.value = settings.ui;
}
