// core/race.ts — Race mode logic: checkpoints, laps, positions, finish detection.

import * as THREE from "three";

export interface Checkpoint {
  position: THREE.Vector3;
  radius: number;
  passed: boolean;
  index: number;
}

export interface RaceCheckpointSystem {
  checkpoints: Checkpoint[];
  currentCheckpoint: number;
  lap: number;
  totalLaps: number;
  lapTimes: number[];
  bestLapMs: number;
  totalTimeMs: number;
  finished: boolean;
  update(playerPos: THREE.Vector3, dt: number): void;
  reset(): void;
}

export function createRaceCheckpoints(
  checkpointPositions: THREE.Vector3[],
  totalLaps: number,
): RaceCheckpointSystem {
  const checkpoints: Checkpoint[] = checkpointPositions.map((pos, idx) => ({
    position: pos.clone(),
    radius: 15,
    passed: false,
    index: idx,
  }));

  return {
    checkpoints,
    currentCheckpoint: 0,
    lap: 0,
    totalLaps,
    lapTimes: [],
    bestLapMs: Infinity,
    totalTimeMs: 0,
    finished: false,

    update(playerPos: THREE.Vector3, dt: number) {
      if (this.finished) return;

      this.totalTimeMs += dt * 1000;

      const cp = this.checkpoints[this.currentCheckpoint];
      if (!cp) return;

      const dist = playerPos.distanceTo(cp.position);
      if (dist < cp.radius) {
        cp.passed = true;
        this.currentCheckpoint++;

        // Completed a lap?
        if (this.currentCheckpoint >= this.checkpoints.length) {
          const lapTime = this.lapTimes.length === 0
            ? this.totalTimeMs
            : this.totalTimeMs - this.lapTimes.reduce((a, b) => a + b, 0);
          this.lapTimes.push(lapTime);

          if (lapTime < this.bestLapMs) {
            this.bestLapMs = lapTime;
          }

          this.lap++;
          this.currentCheckpoint = 0;

          // Reset checkpoint flags for next lap
          for (const checkpoint of this.checkpoints) {
            checkpoint.passed = false;
          }

          if (this.lap >= this.totalLaps) {
            this.finished = true;
          }
        }
      }
    },

    reset() {
      this.currentCheckpoint = 0;
      this.lap = 0;
      this.lapTimes = [];
      this.bestLapMs = Infinity;
      this.totalTimeMs = 0;
      this.finished = false;
      for (const cp of this.checkpoints) {
        cp.passed = false;
      }
    },
  };
}

// --- Pre-defined race routes ---

export interface RaceRoute {
  name: string;
  biome: "urban" | "highway" | "canyon";
  checkpoints: THREE.Vector3[];
  totalLaps: number;
  aiOpponents: number;
  reward: number;
}

export const RACE_ROUTES: RaceRoute[] = [
  {
    name: "Downtown Sprint",
    biome: "urban",
    checkpoints: [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(100, 0, 0),
      new THREE.Vector3(100, 0, 100),
      new THREE.Vector3(0, 0, 100),
    ],
    totalLaps: 3,
    aiOpponents: 3,
    reward: 5000,
  },
  {
    name: "Highway Blitz",
    biome: "highway",
    checkpoints: [
      new THREE.Vector3(600, 0, 0),
      new THREE.Vector3(800, 0, 0),
      new THREE.Vector3(1000, 0, 0),
      new THREE.Vector3(800, 0, 0),
    ],
    totalLaps: 2,
    aiOpponents: 5,
    reward: 8000,
  },
  {
    name: "Canyon Run",
    biome: "canyon",
    checkpoints: [
      new THREE.Vector3(1200, 0, 0),
      new THREE.Vector3(1300, 0, 50),
      new THREE.Vector3(1400, 0, 0),
      new THREE.Vector3(1300, 0, -50),
    ],
    totalLaps: 3,
    aiOpponents: 4,
    reward: 10000,
  },
  {
    name: "Midnight Tour",
    biome: "urban",
    checkpoints: [
      new THREE.Vector3(50, 0, 50),
      new THREE.Vector3(200, 0, 50),
      new THREE.Vector3(200, 0, 200),
      new THREE.Vector3(50, 0, 200),
      new THREE.Vector3(50, 0, 125),
    ],
    totalLaps: 4,
    aiOpponents: 6,
    reward: 15000,
  },
];

// --- Rubber-band AI speed adjustment ---

export function computeRubberBandFactor(
  playerProgress: number,
  aiProgress: number,
  deadZone: number,
): number {
  const diff = playerProgress - aiProgress;
  if (Math.abs(diff) < deadZone) return 1.0;

  if (diff > deadZone) {
    // Player is ahead: AI gets speed boost
    return 1.0 + Math.min((diff - deadZone) * 0.1, 0.15);
  } else {
    // AI is ahead: AI slows down slightly
    return 1.0 - Math.min((deadZone - diff) * 0.05, 0.1);
  }
}
