// data/cars.ts — 11 car definitions (from ASSETS_CATALOG.md spec extraction).
// Real data: physics specs, audio profiles, stats.

import type { CarAudioProfile } from "../audio/engine";

export interface CarDefinition {
  slug: string;
  name: string;
  class: "Hypercar" | "GT" | "Speedster" | "Coupe" | "Rally" | "Track" | "GranTurismo" | "OvalRacer";
  // Physics specs (from spec.json)
  mass: number;             // kg
  powerHp: number;
  torqueNm: number;
  topSpeedKmh: number;
  // Dimensions
  wheelbase: number;        // m
  trackWidth: number;       // m
  cogHeight: number;        // m
  dragCoef: number;         // Cd·A
  // Drivetrain
  driveType: "RWD" | "AWD" | "FWD";
  aspiration: "natural" | "turbo" | "supercharged" | "ev";
  cylinders: number;
  redlineRpm: number;
  // Stats (0-100 for HUD bars)
  stats: { power: number; weight: number; handling: number; topSpeed: number };
}

export const CARS: CarDefinition[] = [
  {
    slug: "vesper-k04",
    name: "VESPER K-04",
    class: "Hypercar",
    mass: 1450, powerHp: 820, torqueNm: 780, topSpeedKmh: 340,
    wheelbase: 2.7, trackWidth: 1.7, cogHeight: 0.52, dragCoef: 0.32,
    driveType: "AWD", aspiration: "turbo", cylinders: 8, redlineRpm: 8500,
    stats: { power: 92, weight: 58, handling: 85, topSpeed: 95 },
  },
  {
    slug: "vane-02",
    name: "VANE 02",
    class: "GT",
    mass: 1550, powerHp: 650, torqueNm: 680, topSpeedKmh: 310,
    wheelbase: 2.8, trackWidth: 1.75, cogHeight: 0.55, dragCoef: 0.34,
    driveType: "RWD", aspiration: "supercharged", cylinders: 8, redlineRpm: 7800,
    stats: { power: 78, weight: 62, handling: 80, topSpeed: 88 },
  },
  {
    slug: "aeris-r09",
    name: "AERIS R-09",
    class: "Hypercar",
    mass: 1320, powerHp: 950, torqueNm: 720, topSpeedKmh: 355,
    wheelbase: 2.65, trackWidth: 1.8, cogHeight: 0.48, dragCoef: 0.30,
    driveType: "RWD", aspiration: "natural", cylinders: 12, redlineRpm: 9200,
    stats: { power: 98, weight: 53, handling: 92, topSpeed: 98 },
  },
  {
    slug: "noctis-g12",
    name: "NOCTIS G-12",
    class: "GT",
    mass: 1680, powerHp: 580, torqueNm: 720, topSpeedKmh: 295,
    wheelbase: 2.9, trackWidth: 1.8, cogHeight: 0.58, dragCoef: 0.36,
    driveType: "RWD", aspiration: "turbo", cylinders: 8, redlineRpm: 7500,
    stats: { power: 68, weight: 67, handling: 75, topSpeed: 82 },
  },
  {
    slug: "sola-s06",
    name: "SOLA S-06",
    class: "Speedster",
    mass: 1280, powerHp: 720, torqueNm: 650, topSpeedKmh: 320,
    wheelbase: 2.55, trackWidth: 1.65, cogHeight: 0.50, dragCoef: 0.35,
    driveType: "RWD", aspiration: "natural", cylinders: 10, redlineRpm: 8800,
    stats: { power: 85, weight: 51, handling: 88, topSpeed: 90 },
  },
  {
    slug: "lumen-c05",
    name: "LUMEN C-05",
    class: "Coupe",
    mass: 1420, powerHp: 480, torqueNm: 520, topSpeedKmh: 280,
    wheelbase: 2.6, trackWidth: 1.7, cogHeight: 0.54, dragCoef: 0.33,
    driveType: "RWD", aspiration: "natural", cylinders: 6, redlineRpm: 7800,
    stats: { power: 58, weight: 57, handling: 82, topSpeed: 78 },
  },
  {
    slug: "strata-x03",
    name: "STRATA X-03",
    class: "Rally",
    mass: 1380, powerHp: 420, torqueNm: 580, topSpeedKmh: 240,
    wheelbase: 2.65, trackWidth: 1.75, cogHeight: 0.62, dragCoef: 0.42,
    driveType: "AWD", aspiration: "turbo", cylinders: 4, redlineRpm: 8200,
    stats: { power: 50, weight: 55, handling: 90, topSpeed: 67 },
  },
  {
    slug: "forma-p16",
    name: "FORMA P-16",
    class: "Track",
    mass: 1180, powerHp: 550, torqueNm: 480, topSpeedKmh: 290,
    wheelbase: 2.5, trackWidth: 1.8, cogHeight: 0.46, dragCoef: 0.38,
    driveType: "RWD", aspiration: "natural", cylinders: 6, redlineRpm: 8800,
    stats: { power: 65, weight: 47, handling: 95, topSpeed: 81 },
  },
  {
    slug: "regalia-l08",
    name: "REGALIA L-08",
    class: "GranTurismo",
    mass: 1850, powerHp: 620, torqueNm: 820, topSpeedKmh: 305,
    wheelbase: 3.0, trackWidth: 1.85, cogHeight: 0.60, dragCoef: 0.37,
    driveType: "AWD", aspiration: "turbo", cylinders: 8, redlineRpm: 7200,
    stats: { power: 73, weight: 74, handling: 72, topSpeed: 85 },
  },
  {
    slug: "tidewater-63",
    name: "TIDEWATER 63",
    class: "OvalRacer",
    mass: 1100, powerHp: 680, torqueNm: 600, topSpeedKmh: 330,
    wheelbase: 2.8, trackWidth: 1.9, cogHeight: 0.48, dragCoef: 0.28,
    driveType: "RWD", aspiration: "natural", cylinders: 8, redlineRpm: 9000,
    stats: { power: 80, weight: 44, handling: 78, topSpeed: 92 },
  },
  {
    slug: "tamarack-62",
    name: "TAMARACK 62",
    class: "OvalRacer",
    mass: 1150, powerHp: 720, torqueNm: 640, topSpeedKmh: 335,
    wheelbase: 2.85, trackWidth: 1.95, cogHeight: 0.50, dragCoef: 0.30,
    driveType: "RWD", aspiration: "supercharged", cylinders: 8, redlineRpm: 8500,
    stats: { power: 85, weight: 46, handling: 76, topSpeed: 93 },
  },
];

/**
 * Get car by slug.
 */
export function getCarBySlug(slug: string): CarDefinition | undefined {
  return CARS.find(c => c.slug === slug);
}

/**
 * Generate audio profile from car definition.
 */
export function getCarAudioProfile(car: CarDefinition): CarAudioProfile {
  return {
    carSlug: car.slug,
    cylinders: car.cylinders,
    firingOrder: generateFiringOrder(car.cylinders),
    aspiration: car.aspiration,
    idleRpm: 800,
    redlineRpm: car.redlineRpm,
    peakTorqueRpm: car.redlineRpm * 0.6,
    exhaustHarshness: car.cylinders <= 4 ? 0.7 : car.cylinders <= 8 ? 0.4 : 0.2,
    intakeProminence: car.aspiration === "turbo" ? 0.6 : 0.3,
    mechanicalTick: 0.2,
    turboWhine: car.aspiration === "turbo" ? 0.8 : 0,
    superchargerWhine: car.aspiration === "supercharged" ? 0.8 : 0,
  };
}

/**
 * Generate firing order (phase offsets in degrees) for N cylinders.
 * Simplified: even-firing for V-configs, odd for inline.
 */
function generateFiringOrder(cylinders: number): number[] {
  const phase = 720 / cylinders;
  return Array.from({ length: cylinders }, (_, i) => i * phase);
}
