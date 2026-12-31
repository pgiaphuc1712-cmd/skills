// scripts/generate-audio-profiles.ts — Generate audio-profile.json for all 11 cars.
// Run: `npx tsx scripts/generate-audio-profiles.ts`

import { writeFileSync, mkdirSync, existsSync } from "fs";
import { join } from "path";

interface AudioProfile {
  carSlug: string;
  cylinders: number;
  firingOrder: number[];
  aspiration: string;
  idleRpm: number;
  redlineRpm: number;
  peakTorqueRpm: number;
  exhaustHarshness: number;
  intakeProminence: number;
  mechanicalTick: number;
  turboWhine: number;
  superchargerWhine: number;
  revCharacter: string;
  exhaustTone: string;
  intakeTone: string;
  gearshiftBang: number;
  decelRasp: number;
  backfireProbability: number;
}

// Based on CARS data in src/data/cars.ts
const profiles: AudioProfile[] = [
  {
    carSlug: "vesper-k04",
    cylinders: 8,
    firingOrder: [0, 90, 180, 270, 360, 450, 540, 630],
    aspiration: "turbo",
    idleRpm: 900,
    redlineRpm: 8500,
    peakTorqueRpm: 5500,
    exhaustHarshness: 0.45,
    intakeProminence: 0.65,
    mechanicalTick: 0.25,
    turboWhine: 0.8,
    superchargerWhine: 0,
    revCharacter: "smooth",
    exhaustTone: "deep_burble",
    intakeTone: "whistle",
    gearshiftBang: 0.7,
    decelRasp: 0.5,
    backfireProbability: 0.3,
  },
  {
    carSlug: "vane-02",
    cylinders: 10,
    firingOrder: [0, 72, 144, 216, 288, 360, 432, 504, 576, 648],
    aspiration: "natural",
    idleRpm: 850,
    redlineRpm: 7800,
    peakTorqueRpm: 5000,
    exhaustHarshness: 0.35,
    intakeProminence: 0.4,
    mechanicalTick: 0.2,
    turboWhine: 0,
    superchargerWhine: 0,
    revCharacter: "smooth_high_pitch",
    exhaustTone: "exotic_scream",
    intakeTone: "howl",
    gearshiftBang: 0.5,
    decelRasp: 0.3,
    backfireProbability: 0.15,
  },
  {
    carSlug: "aeris-r09",
    cylinders: 12,
    firingOrder: [0, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 660],
    aspiration: "natural",
    idleRpm: 1100,
    redlineRpm: 9200,
    peakTorqueRpm: 6500,
    exhaustHarshness: 0.25,
    intakeProminence: 0.5,
    mechanicalTick: 0.3,
    turboWhine: 0,
    superchargerWhine: 0,
    revCharacter: "ultra_smooth",
    exhaustTone: "refined_scream",
    intakeTone: "whistle",
    gearshiftBang: 0.4,
    decelRasp: 0.2,
    backfireProbability: 0.1,
  },
  {
    carSlug: "noctis-g12",
    cylinders: 8,
    firingOrder: [0, 90, 180, 270, 360, 450, 540, 630],
    aspiration: "natural",
    idleRpm: 800,
    redlineRpm: 7500,
    peakTorqueRpm: 4500,
    exhaustHarshness: 0.5,
    intakeProminence: 0.35,
    mechanicalTick: 0.2,
    turboWhine: 0,
    superchargerWhine: 0,
    revCharacter: "torquey",
    exhaustTone: "rumble",
    intakeTone: "muted",
    gearshiftBang: 0.6,
    decelRasp: 0.4,
    backfireProbability: 0.25,
  },
  {
    carSlug: "sola-s06",
    cylinders: 6,
    firingOrder: [0, 120, 240, 360, 480, 600],
    aspiration: "natural",
    idleRpm: 1000,
    redlineRpm: 8200,
    peakTorqueRpm: 5800,
    exhaustHarshness: 0.4,
    intakeProminence: 0.55,
    mechanicalTick: 0.25,
    turboWhine: 0,
    superchargerWhine: 0,
    revCharacter: "high_revving",
    exhaustTone: "raspy",
    intakeTone: "growl",
    gearshiftBang: 0.65,
    decelRasp: 0.45,
    backfireProbability: 0.35,
  },
  {
    carSlug: "lumen-c05",
    cylinders: 6,
    firingOrder: [0, 120, 240, 360, 480, 600],
    aspiration: "turbo",
    idleRpm: 850,
    redlineRpm: 7800,
    peakTorqueRpm: 5000,
    exhaustHarshness: 0.45,
    intakeProminence: 0.6,
    mechanicalTick: 0.2,
    turboWhine: 0.7,
    superchargerWhine: 0,
    revCharacter: "smooth",
    exhaustTone: "turbo_burble",
    intakeTone: "whistle",
    gearshiftBang: 0.7,
    decelRasp: 0.5,
    backfireProbability: 0.4,
  },
  {
    carSlug: "strata-x03",
    cylinders: 4,
    firingOrder: [0, 180, 360, 540],
    aspiration: "turbo",
    idleRpm: 950,
    redlineRpm: 8000,
    peakTorqueRpm: 5200,
    exhaustHarshness: 0.65,
    intakeProminence: 0.7,
    mechanicalTick: 0.35,
    turboWhine: 0.9,
    superchargerWhine: 0,
    revCharacter: "aggressive",
    exhaustTone: "rally_pop",
    intakeTone: "induction_roar",
    gearshiftBang: 0.85,
    decelRasp: 0.7,
    backfireProbability: 0.6,
  },
  {
    carSlug: "forma-p16",
    cylinders: 6,
    firingOrder: [0, 120, 240, 360, 480, 600],
    aspiration: "natural",
    idleRpm: 1200,
    redlineRpm: 8800,
    peakTorqueRpm: 6200,
    exhaustHarshness: 0.3,
    intakeProminence: 0.45,
    mechanicalTick: 0.4,
    turboWhine: 0,
    superchargerWhine: 0,
    revCharacter: "race_high_rev",
    exhaustTone: "formula_scream",
    intakeTone: "intake_roar",
    gearshiftBang: 0.55,
    decelRasp: 0.25,
    backfireProbability: 0.15,
  },
  {
    carSlug: "regalia-l08",
    cylinders: 8,
    firingOrder: [0, 90, 180, 270, 360, 450, 540, 630],
    aspiration: "supercharged",
    idleRpm: 750,
    redlineRpm: 6800,
    peakTorqueRpm: 4000,
    exhaustHarshness: 0.55,
    intakeProminence: 0.3,
    mechanicalTick: 0.15,
    turboWhine: 0,
    superchargerWhine: 0.85,
    revCharacter: "luxury_torque",
    exhaustTone: "deep_v8",
    intakeTone: "blower_whine",
    gearshiftBang: 0.3,
    decelRasp: 0.2,
    backfireProbability: 0.05,
  },
  {
    carSlug: "tidewater-63",
    cylinders: 8,
    firingOrder: [0, 90, 180, 270, 360, 450, 540, 630],
    aspiration: "natural",
    idleRpm: 1300,
    redlineRpm: 9000,
    peakTorqueRpm: 6800,
    exhaustHarshness: 0.35,
    intakeProminence: 0.5,
    mechanicalTick: 0.3,
    turboWhine: 0,
    superchargerWhine: 0,
    revCharacter: "oval_race",
    exhaustTone: "straight_pipe",
    intakeTone: "ram_air",
    gearshiftBang: 0.6,
    decelRasp: 0.3,
    backfireProbability: 0.2,
  },
  {
    carSlug: "tamarack-62",
    cylinders: 8,
    firingOrder: [0, 90, 180, 270, 360, 450, 540, 630],
    aspiration: "natural",
    idleRpm: 1250,
    redlineRpm: 8800,
    peakTorqueRpm: 6500,
    exhaustHarshness: 0.38,
    intakeProminence: 0.48,
    mechanicalTick: 0.28,
    turboWhine: 0,
    superchargerWhine: 0,
    revCharacter: "oval_race",
    exhaustTone: "megaphone",
    intakeTone: "scoop_roar",
    gearshiftBang: 0.58,
    decelRasp: 0.32,
    backfireProbability: 0.18,
  },
];

// Generate audio-profile.json files
const outputDir = join(process.cwd(), "public/data/cars");
for (const profile of profiles) {
  const carDir = join(outputDir, profile.carSlug);
  if (!existsSync(carDir)) {
    mkdirSync(carDir, { recursive: true });
  }
  const profilePath = join(carDir, "audio-profile.json");
  writeFileSync(profilePath, JSON.stringify(profile, null, 2));
  console.log(`Generated: ${profilePath}`);
}

console.log(`\nGenerated ${profiles.length} audio profiles`);
