// Central game data: car roster (Car Design Studio Collection), handling classes, quality tiers,
// time-of-day and weather presets. Engine figures are assumptions derived from the Studio READMEs
// (Noctis V12, Regalia 6.5 L V12, Vesper V8, Sola flat-six, wheelbases) and sound-type design choices.
export const CARS = [
  { id: 'vesper-k04-ii', file: 'vesper-k04-ii.glb', name: 'Vesper K-04 II', cls: 'exotic', mass: 1480, wheelbase: 2.88, wheelR: 0.34,
    engine: { type: 'turbo', cyl: 8, idle: 700, redline: 7600, peakRpm: 4800, peakTorque: 820, gears: [3.1, 2.2, 1.7, 1.35, 1.1, 0.92, 0.78], finalDrive: 3.2 },
    paint: '#0b1f3a', blurb: 'Clamshell-access twin-turbo V8 with a three-position active wing.' },
  { id: 'regalia-l08', file: 'regalia-l08.glb', name: 'Regalia L-08', cls: 'exotic', mass: 2350, wheelbase: 3.27, wheelR: 0.37,
    engine: { type: 'turbo', cyl: 12, idle: 600, redline: 6500, peakRpm: 3200, peakTorque: 1150, gears: [3.5, 2.3, 1.6, 1.2, 0.95, 0.8, 0.68, 0.58], finalDrive: 2.9 },
    paint: '#e8dcc2', blurb: '6.5 L twin-turbo V12 executive grand tourer with air suspension.' },
  { id: 'noctis-g12-iii', file: 'noctis-g12-iii.glb', name: 'Noctis G-12 III', cls: 'exotic', mass: 1550, wheelbase: 2.7, wheelR: 0.35,
    engine: { type: 'na', cyl: 12, idle: 900, redline: 9000, peakRpm: 6200, peakTorque: 720, gears: [3.0, 2.2, 1.7, 1.37, 1.1, 0.92], finalDrive: 3.4 },
    paint: '#7a0f1c', blurb: '60-degree naturally aspirated V12, four revolutions of animated internals.' },
  { id: 'sola-s06-ii', file: 'sola-s06-ii.glb', name: 'Sola S-06 II', cls: 'exotic', mass: 1320, wheelbase: 2.45, wheelR: 0.33,
    engine: { type: 'turbo', cyl: 6, idle: 800, redline: 7800, peakRpm: 5200, peakTorque: 680, gears: [3.0, 2.1, 1.6, 1.25, 1.0, 0.84], finalDrive: 3.6 },
    paint: '#d9a441', blurb: 'Rear-engine flat-six with cooling fan and wind deflector.' },
  { id: 'aeris-r09-ii', file: 'aeris-r09-ii.glb', name: 'Aeris R-09 II', cls: 'tuner', mass: 1350, wheelbase: 2.85, wheelR: 0.34,
    engine: { type: 'ev', cyl: 0, idle: 0, redline: 15000, peakRpm: 0, peakTorque: 720, gears: [9.0], finalDrive: 1.0 },
    paint: '#e9f4ff', blurb: 'Solar-09 electric drive unit: instant torque, inverter whine, regen.' },
  { id: 'vane-02-ii', file: 'vane-02-ii.glb', name: 'Vane 02 II', cls: 'tuner', mass: 1080, wheelbase: 2.6, wheelR: 0.32,
    engine: { type: 'turbo', cyl: 4, idle: 850, redline: 7200, peakRpm: 4000, peakTorque: 420, gears: [3.4, 2.3, 1.7, 1.3, 1.02, 0.84], finalDrive: 3.7 },
    paint: '#ff6a1a', blurb: 'KAIRO 02 lightweight turbo four with pit-service disassembly.' },
  { id: 'lumen-c05-ii', file: 'lumen-c05-ii.glb', name: 'Lumen C-05 II', cls: 'tuner', mass: 1150, wheelbase: 2.65, wheelR: 0.33,
    engine: { type: 'super', cyl: 4, idle: 800, redline: 7000, peakRpm: 4200, peakTorque: 390, gears: [3.3, 2.2, 1.65, 1.28, 1.0, 0.82], finalDrive: 3.8 },
    paint: '#4bf0ff', blurb: 'Supercharged four with lift-and-sweep ignition sequence.' },
  { id: 'tidewater-63', file: 'tidewater-63.glb', name: 'Tidewater 63', cls: 'tuner', mass: 1020, wheelbase: 2.79, wheelR: 0.33,
    engine: { type: 'na', cyl: 6, idle: 800, redline: 7000, peakRpm: 4600, peakTorque: 430, gears: [3.2, 2.2, 1.6, 1.25, 1.0, 0.82], finalDrive: 3.5 },
    paint: '#1fa7a0', blurb: 'Oval-track teal GT with cage, splitter and hood extractors.' },
  { id: 'tamarack-62', file: 'tamarack-62.glb', name: 'Tamarack 62', cls: 'muscle', mass: 1560, wheelbase: 2.79, wheelR: 0.36,
    engine: { type: 'super', cyl: 8, idle: 700, redline: 6400, peakRpm: 3600, peakTorque: 780, gears: [2.9, 2.0, 1.45, 1.1, 0.9], finalDrive: 3.3 },
    paint: '#2f7a3d', blurb: 'Fendered green-and-ivory oval GT, quad exhausts, supercharged V8.' },
  { id: 'strata-x03-ii', file: 'strata-x03-ii.glb', name: 'Strata X-03 II', cls: 'muscle', mass: 1850, wheelbase: 2.92, wheelR: 0.42,
    engine: { type: 'turbo', cyl: 6, idle: 700, redline: 6200, peakRpm: 3300, peakTorque: 720, gears: [3.2, 2.1, 1.5, 1.14, 0.94, 0.78], finalDrive: 3.2 },
    paint: '#c0622b', blurb: 'Stage / Dune / Transit ride-height SUV with a turbo V6.' },
  { id: 'forma-p16-ii', file: 'forma-p16-ii.glb', name: 'Forma P-16 II', cls: 'muscle', mass: 1400, wheelbase: 3.06, wheelR: 0.35,
    engine: { type: 'super', cyl: 6, idle: 750, redline: 7000, peakRpm: 3800, peakTorque: 600, gears: [3.0, 2.05, 1.5, 1.15, 0.95, 0.8], finalDrive: 3.4 },
    paint: '#8b8f98', blurb: 'Works-service P-16 with a supercharged inline six.' },
];

export const QUALITY = {
  low:    { label: 'Low',    pixelRatio: 0.75, shadowSize: 1024, cascades: 2, msaa: 0, ao: false, bloom: 0.55, dof: false, volSteps: 8,  cloudSteps: 10, reflectEvery: 0,  trafficMax: 8,  foliage: 0.35, chunkLod: [350, 800], heatHaze: false, renderDistance: 2200 },
  medium: { label: 'Medium', pixelRatio: 1.0,  shadowSize: 1024, cascades: 3, msaa: 0, ao: true,  bloom: 0.7,  dof: false, volSteps: 12, cloudSteps: 16, reflectEvery: 12, trafficMax: 14, foliage: 0.6,  chunkLod: [500, 1100], heatHaze: true,  renderDistance: 2800 },
  high:   { label: 'High',   pixelRatio: 1.25, shadowSize: 2048, cascades: 4, msaa: 4, ao: true,  bloom: 0.85, dof: true,  volSteps: 18, cloudSteps: 22, reflectEvery: 4,  trafficMax: 20, foliage: 0.85, chunkLod: [600, 1400], heatHaze: true,  renderDistance: 3400 },
  ultra:  { label: 'Ultra',  pixelRatio: 1.5,  shadowSize: 4096, cascades: 4, msaa: 4, ao: true,  bloom: 1.0,  dof: true,  volSteps: 28, cloudSteps: 32, reflectEvery: 2,  trafficMax: 28, foliage: 1.0,  chunkLod: [700, 1700], heatHaze: true,  renderDistance: 4200 },
};

// Time-of-day presets: sun elevation (deg), azimuth (deg), ambient and neon multipliers.
export const TIMES = {
  dawn:     { label: 'Dawn',     elev: 6,   azim: 95,  ambient: 0.55, neon: 0.6, street: 0.5,  exposure: 1.0 },
  day:      { label: 'Day',      elev: 58,  azim: 150, ambient: 1.0,  neon: 0.2, street: 0.0,  exposure: 1.0 },
  dusk:     { label: 'Dusk',     elev: -3,  azim: 275, ambient: 0.5,  neon: 0.9, street: 0.8,  exposure: 0.95 },
  night:    { label: 'Night',    elev: -18, azim: 240, ambient: 0.28, neon: 1.0, street: 1.0,  exposure: 0.9 },
  midnight: { label: 'Midnight', elev: -34, azim: 215, ambient: 0.18, neon: 1.25, street: 1.2, exposure: 0.85 },
};

export const WEATHER = {
  clear:    { label: 'Clear',        rain: 0,   snow: 0,   fog: 0.00035, cloud: 0.35, wet: 0,    wind: 2,  thunder: false },
  overcast: { label: 'Overcast',     rain: 0,   snow: 0,   fog: 0.0005,  cloud: 0.85, wet: 0.1,  wind: 5,  thunder: false },
  rain:     { label: 'Rain',         rain: 0.6, snow: 0,   fog: 0.0008,  cloud: 0.9,  wet: 0.8,  wind: 9,  thunder: false },
  storm:    { label: 'Thunderstorm', rain: 1.0, snow: 0,   fog: 0.0012,  cloud: 1.0,  wet: 1.0,  wind: 16, thunder: true  },
  snow:     { label: 'Snowfall',     rain: 0,   snow: 0.8, fog: 0.0011,  cloud: 0.95, wet: 0.3,  wind: 6,  thunder: false },
  fog:      { label: 'Dense fog',    rain: 0,   snow: 0,   fog: 0.0042,  cloud: 0.7,  wet: 0.5,  wind: 1,  thunder: false },
};

export const MODES = {
  free:  { label: 'Highway Run', desc: 'Flat-out nine-district highway loop with traffic. Chase top speed and clean passes.' },
  drift: { label: 'Drift Mode',  desc: 'Hold deep slip angles through the sweepers. Score = Speed x Drift Angle x Proximity Multiplier.' },
  duel:  { label: 'Canyon Duel', desc: 'Two-heat pursuit down a winding, breakable-guardrail canyon. Pass and hold for 10 s to win outright.' },
};

export const WINGMEN = {
  blocker: { label: 'Blocker', desc: 'Targets and rams the closest rival.', cooldown: 22 },
  drafter: { label: 'Drafter', desc: 'Pulls ahead and projects a slipstream wake that boosts your speed.', cooldown: 18 },
  scout:   { label: 'Scout',   desc: 'Drives ahead and highlights hidden alley shortcuts.', cooldown: 26 },
};
