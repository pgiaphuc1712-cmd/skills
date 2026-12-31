// scripts/generate-car-specs.ts — Generate 11 car spec.json files from Collection Guide data.
// Run: `node scripts/generate-car-specs.ts`
// Outputs: public/data/cars/<slug>/spec.json

import { writeFileSync, mkdirSync } from "fs";
import { join } from "path";

interface CarSpec {
  slug: string;
  name: string;
  class: string;
  // Mass & dimensions
  mass: number;           // kg
  wheelbase: number;      // m
  trackFront: number;     // m
  trackRear: number;      // m
  cogHeight: number;      // m
  // Aerodynamics
  dragCoeff: number;      // Cd
  frontalArea: number;    // m²
  downforceCoeff: number; // Cl
  // Powertrain
  powerHp: number;
  torqueNm: number;
  redlineRpm: number;
  idleRpm: number;
  aspiration: "natural" | "turbo" | "supercharged" | "hybrid" | "electric";
  cylinders: number;
  engineLayout: "front" | "mid" | "rear";
  driveType: "FWD" | "RWD" | "AWD";
  gearbox: "manual" | "sequential" | "dct" | "cvt";
  gears: number;
  finalDriveRatio: number;
  // Tire specs
  tireGrip: number;       // 0-1 scale
  tirePeakSlipAngle: number; // rad
  tirePeakSlipRatio: number; // ratio
  // Suspension
  frontRollStiffness: number; // Nm/deg
  rearRollStiffness: number;  // Nm/deg
  frontDamping: number;       // Ns/m
  rearDamping: number;        // Ns/m
  // Brakes
  brakeBias: number;        // 0-1 (front bias)
  brakeTorqueFront: number; // Nm
  brakeTorqueRear: number;  // Nm
  // Stats (0-100 for UI)
  stats: {
    acceleration: number;
    topSpeed: number;
    handling: number;
    braking: number;
  };
}

const cars: CarSpec[] = [
  {
    slug: "vesper-k04",
    name: "VESPER K-04",
    class: "Hypercar",
    mass: 1380, wheelbase: 2.65, trackFront: 1.68, trackRear: 1.72, cogHeight: 0.45,
    dragCoeff: 0.32, frontalArea: 1.95, downforceCoeff: 0.8,
    powerHp: 720, torqueNm: 680, redlineRpm: 8500, idleRpm: 900,
    aspiration: "turbo", cylinders: 8, engineLayout: "mid", driveType: "AWD", gearbox: "sequential", gears: 7, finalDriveRatio: 3.8,
    tireGrip: 0.95, tirePeakSlipAngle: 0.12, tirePeakSlipRatio: 0.18,
    frontRollStiffness: 45000, rearRollStiffness: 38000, frontDamping: 6500, rearDamping: 5800,
    brakeBias: 0.58, brakeTorqueFront: 4200, brakeTorqueRear: 3100,
    stats: { acceleration: 95, topSpeed: 92, handling: 88, braking: 90 },
  },
  {
    slug: "vane-02",
    name: "VANE 02",
    class: "GT",
    mass: 1520, wheelbase: 2.75, trackFront: 1.62, trackRear: 1.65, cogHeight: 0.48,
    dragCoeff: 0.34, frontalArea: 2.05, downforceCoeff: 0.5,
    powerHp: 580, torqueNm: 620, redlineRpm: 7800, idleRpm: 850,
    aspiration: "natural", cylinders: 10, engineLayout: "front", driveType: "RWD", gearbox: "manual", gears: 6, finalDriveRatio: 3.5,
    tireGrip: 0.88, tirePeakSlipAngle: 0.14, tirePeakSlipRatio: 0.20,
    frontRollStiffness: 38000, rearRollStiffness: 32000, frontDamping: 5500, rearDamping: 4800,
    brakeBias: 0.62, brakeTorqueFront: 3800, brakeTorqueRear: 2400,
    stats: { acceleration: 78, topSpeed: 85, handling: 82, braking: 80 },
  },
  {
    slug: "aeris-r09",
    name: "AERIS R-09",
    class: "Hypercar",
    mass: 1320, wheelbase: 2.70, trackFront: 1.70, trackRear: 1.75, cogHeight: 0.43,
    dragCoeff: 0.30, frontalArea: 1.90, downforceCoeff: 1.2,
    powerHp: 850, torqueNm: 720, redlineRpm: 9200, idleRpm: 1100,
    aspiration: "natural", cylinders: 12, engineLayout: "mid", driveType: "RWD", gearbox: "sequential", gears: 7, finalDriveRatio: 3.9,
    tireGrip: 0.98, tirePeakSlipAngle: 0.11, tirePeakSlipRatio: 0.16,
    frontRollStiffness: 52000, rearRollStiffness: 44000, frontDamping: 7200, rearDamping: 6400,
    brakeBias: 0.56, brakeTorqueFront: 4500, brakeTorqueRear: 3500,
    stats: { acceleration: 98, topSpeed: 96, handling: 95, braking: 94 },
  },
  {
    slug: "noctis-g12",
    name: "NOCTIS G-12",
    class: "GT",
    mass: 1680, wheelbase: 2.85, trackFront: 1.65, trackRear: 1.68, cogHeight: 0.50,
    dragCoeff: 0.36, frontalArea: 2.15, downforceCoeff: 0.4,
    powerHp: 520, torqueNm: 580, redlineRpm: 7500, idleRpm: 800,
    aspiration: "natural", cylinders: 8, engineLayout: "front", driveType: "RWD", gearbox: "manual", gears: 5, finalDriveRatio: 3.3,
    tireGrip: 0.85, tirePeakSlipAngle: 0.15, tirePeakSlipRatio: 0.22,
    frontRollStiffness: 35000, rearRollStiffness: 29000, frontDamping: 5000, rearDamping: 4400,
    brakeBias: 0.64, brakeTorqueFront: 3600, brakeTorqueRear: 2100,
    stats: { acceleration: 72, topSpeed: 78, handling: 75, braking: 76 },
  },
  {
    slug: "sola-s06",
    name: "SOLA S-06",
    class: "Speedster",
    mass: 1180, wheelbase: 2.45, trackFront: 1.58, trackRear: 1.60, cogHeight: 0.42,
    dragCoeff: 0.38, frontalArea: 1.75, downforceCoeff: 0.3,
    powerHp: 420, torqueNm: 450, redlineRpm: 8200, idleRpm: 1000,
    aspiration: "natural", cylinders: 6, engineLayout: "front", driveType: "RWD", gearbox: "manual", gears: 6, finalDriveRatio: 3.6,
    tireGrip: 0.90, tirePeakSlipAngle: 0.13, tirePeakSlipRatio: 0.19,
    frontRollStiffness: 32000, rearRollStiffness: 28000, frontDamping: 4800, rearDamping: 4200,
    brakeBias: 0.60, brakeTorqueFront: 3400, brakeTorqueRear: 2300,
    stats: { acceleration: 82, topSpeed: 75, handling: 88, braking: 82 },
  },
  {
    slug: "lumen-c05",
    name: "LUMEN C-05",
    class: "Coupe",
    mass: 1420, wheelbase: 2.60, trackFront: 1.60, trackRear: 1.62, cogHeight: 0.47,
    dragCoeff: 0.33, frontalArea: 2.00, downforceCoeff: 0.45,
    powerHp: 380, torqueNm: 420, redlineRpm: 7800, idleRpm: 850,
    aspiration: "turbo", cylinders: 6, engineLayout: "front", driveType: "RWD", gearbox: "dct", gears: 7, finalDriveRatio: 3.4,
    tireGrip: 0.86, tirePeakSlipAngle: 0.14, tirePeakSlipRatio: 0.21,
    frontRollStiffness: 34000, rearRollStiffness: 30000, frontDamping: 5100, rearDamping: 4500,
    brakeBias: 0.61, brakeTorqueFront: 3500, brakeTorqueRear: 2200,
    stats: { acceleration: 70, topSpeed: 72, handling: 78, braking: 78 },
  },
  {
    slug: "strata-x03",
    name: "STRATA X-03",
    class: "Rally",
    mass: 1350, wheelbase: 2.55, trackFront: 1.72, trackRear: 1.74, cogHeight: 0.55,
    dragCoeff: 0.42, frontalArea: 2.20, downforceCoeff: 0.6,
    powerHp: 380, torqueNm: 480, redlineRpm: 8000, idleRpm: 950,
    aspiration: "turbo", cylinders: 4, engineLayout: "front", driveType: "AWD", gearbox: "sequential", gears: 6, finalDriveRatio: 4.2,
    tireGrip: 0.82, tirePeakSlipAngle: 0.18, tirePeakSlipRatio: 0.25,
    frontRollStiffness: 28000, rearRollStiffness: 24000, frontDamping: 6000, rearDamping: 5400,
    brakeBias: 0.55, brakeTorqueFront: 3200, brakeTorqueRear: 2600,
    stats: { acceleration: 74, topSpeed: 68, handling: 90, braking: 75 },
  },
  {
    slug: "forma-p16",
    name: "FORMA P-16",
    class: "Track",
    mass: 1250, wheelbase: 2.50, trackFront: 1.75, trackRear: 1.78, cogHeight: 0.40,
    dragCoeff: 0.35, frontalArea: 1.85, downforceCoeff: 1.5,
    powerHp: 480, torqueNm: 460, redlineRpm: 8800, idleRpm: 1200,
    aspiration: "natural", cylinders: 6, engineLayout: "mid", driveType: "RWD", gearbox: "sequential", gears: 6, finalDriveRatio: 4.0,
    tireGrip: 0.96, tirePeakSlipAngle: 0.10, tirePeakSlipRatio: 0.15,
    frontRollStiffness: 58000, rearRollStiffness: 48000, frontDamping: 7800, rearDamping: 6800,
    brakeBias: 0.54, brakeTorqueFront: 4800, brakeTorqueRear: 4000,
    stats: { acceleration: 85, topSpeed: 80, handling: 98, braking: 96 },
  },
  {
    slug: "regalia-l08",
    name: "REGALIA L-08",
    class: "Limousine",
    mass: 2200, wheelbase: 3.20, trackFront: 1.70, trackRear: 1.72, cogHeight: 0.58,
    dragCoeff: 0.38, frontalArea: 2.50, downforceCoeff: 0.2,
    powerHp: 450, torqueNm: 650, redlineRpm: 6800, idleRpm: 750,
    aspiration: "supercharged", cylinders: 8, engineLayout: "front", driveType: "AWD", gearbox: "automatic", gears: 8, finalDriveRatio: 2.9,
    tireGrip: 0.80, tirePeakSlipAngle: 0.16, tirePeakSlipRatio: 0.23,
    frontRollStiffness: 30000, rearRollStiffness: 26000, frontDamping: 5500, rearDamping: 5000,
    brakeBias: 0.65, brakeTorqueFront: 4000, brakeTorqueRear: 2200,
    stats: { acceleration: 65, topSpeed: 70, handling: 60, braking: 72 },
  },
  {
    slug: "tidewater-63",
    name: "TIDEWATER 63",
    class: "Oval Racer",
    mass: 1100, wheelbase: 2.80, trackFront: 1.80, trackRear: 1.82, cogHeight: 0.38,
    dragCoeff: 0.28, frontalArea: 1.80, downforceCoeff: 2.0,
    powerHp: 650, torqueNm: 580, redlineRpm: 9000, idleRpm: 1300,
    aspiration: "natural", cylinders: 8, engineLayout: "front", driveType: "RWD", gearbox: "sequential", gears: 4, finalDriveRatio: 4.5,
    tireGrip: 0.92, tirePeakSlipAngle: 0.09, tirePeakSlipRatio: 0.14,
    frontRollStiffness: 65000, rearRollStiffness: 55000, frontDamping: 8500, rearDamping: 7500,
    brakeBias: 0.52, brakeTorqueFront: 5000, brakeTorqueRear: 4600,
    stats: { acceleration: 88, topSpeed: 88, handling: 85, braking: 88 },
  },
  {
    slug: "tamarack-62",
    name: "TAMARACK 62",
    class: "Oval Racer",
    mass: 1150, wheelbase: 2.75, trackFront: 1.78, trackRear: 1.80, cogHeight: 0.39,
    dragCoeff: 0.29, frontalArea: 1.82, downforceCoeff: 1.8,
    powerHp: 680, torqueNm: 600, redlineRpm: 8800, idleRpm: 1250,
    aspiration: "natural", cylinders: 8, engineLayout: "front", driveType: "RWD", gearbox: "sequential", gears: 4, finalDriveRatio: 4.4,
    tireGrip: 0.93, tirePeakSlipAngle: 0.09, tirePeakSlipRatio: 0.14,
    frontRollStiffness: 62000, rearRollStiffness: 52000, frontDamping: 8200, rearDamping: 7200,
    brakeBias: 0.53, brakeTorqueFront: 4900, brakeTorqueRear: 4400,
    stats: { acceleration: 90, topSpeed: 90, handling: 86, braking: 89 },
  },
];

// Generate spec.json files
const outputDir = join(process.cwd(), "public/data/cars");
for (const car of cars) {
  const carDir = join(outputDir, car.slug);
  mkdirSync(carDir, { recursive: true });
  const specPath = join(carDir, "spec.json");
  writeFileSync(specPath, JSON.stringify(car, null, 2));
  console.log(`Generated: ${specPath}`);
}

console.log(`\nGenerated ${cars.length} car spec files`);
