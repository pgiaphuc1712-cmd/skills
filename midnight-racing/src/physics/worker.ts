// physics/worker.ts — Main-thread bridge to the physics Web Worker.
// The worker runs stepVehicle() at 120 Hz fixed step; this module posts input and reads state.
import { stepVehicle } from "./vehicle";
import type { VehicleSpec, EngineSpec, TireParams, VehicleState, VehicleInput } from "./vehicle";
import type { SurfaceProfile } from "./surface";

export type WorkerRequest =
  | { type: "INIT"; vehicle: VehicleSpec; engine: EngineSpec; tire: TireParams; state: VehicleState }
  | { type: "STEP"; input: VehicleInput; surface: SurfaceProfile; renderDt: number };

export type WorkerResponse =
  | { type: "STATE"; state: VehicleState; steps: number; accumulator: number };

export interface PhysicsBridge {
  /** Post a single input step. */
  step(input: VehicleInput, surface: SurfaceProfile, renderDt: number): void;
  /** Latest state, interpolated toward render frame. */
  getInterpolatedState(alpha: number): VehicleState;
  /** Subscribe to state updates (e.g., for HUD). */
  subscribe(cb: (state: VehicleState) => void): () => void;
  /** Reset to initial state. */
  reset(state: VehicleState): void;
  /** Tear down. */
  dispose(): void;
}

/**
 * Build the physics bridge. In test environments without Worker support, returns
 * an in-thread sync bridge that calls stepVehicle directly.
 */
export function createPhysicsBridge(
  vehicle: VehicleSpec,
  engine: EngineSpec,
  tire: TireParams,
  initial: VehicleState,
): PhysicsBridge {
  // Try Web Worker; fall back to synchronous in-thread physics (for Node tests and no-worker envs).
  let worker: Worker | null = null;
  try {
    if (typeof Worker !== "undefined") {
      worker = new Worker(new URL("./worker-thread.ts", import.meta.url), { type: "module" });
    }
  } catch {
    worker = null;
  }

  return worker
    ? createWorkerBridge(worker, vehicle, engine, tire, initial)
    : createSyncBridge(vehicle, engine, tire, initial);
}

// ---------- Worker-backed bridge ----------
function createWorkerBridge(
  worker: Worker,
  vehicle: VehicleSpec,
  engine: EngineSpec,
  tire: TireParams,
  initial: VehicleState,
): PhysicsBridge {
  let latest = initial;
  let prev = initial;
  let accumulator = 0;
  const listeners = new Set<(s: VehicleState) => void>();

  worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
    if (e.data.type === "STATE") {
      prev = latest;
      latest = e.data.state;
      accumulator = e.data.accumulator;
      for (const cb of listeners) cb(latest);
    }
  };
  worker.postMessage({ type: "INIT", vehicle, engine, tire, state: initial } satisfies WorkerRequest);

  return {
    step(input, surface, renderDt) {
      worker.postMessage({ type: "STEP", input, surface, renderDt } satisfies WorkerRequest);
    },
    getInterpolatedState(alpha) {
      // Linear interpolation of 3-DOF (x, y, yaw, vx, vy, yawRate) between prev and latest.
      // Angles interpolated via shortest-path wrap.
      return interpolateVehicle(prev, latest, alpha);
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    reset(state) {
      worker.postMessage({ type: "INIT", vehicle, engine, tire, state } satisfies WorkerRequest);
    },
    dispose() {
      worker.terminate();
    },
  };
}

// ---------- In-thread synchronous bridge (for tests / fallback) ----------
function createSyncBridge(
  vehicle: VehicleSpec,
  engine: EngineSpec,
  tire: TireParams,
  initial: VehicleState,
): PhysicsBridge {
  // Simplified sync bridge for testing; real impl uses Worker.

  let state = initial;
  let prev = initial;
  let accumulator = 0;
  const PHYSICS_DT = 1 / 120;
  const listeners = new Set<(s: VehicleState) => void>();

  return {
    step(input, surface, renderDt) {
      accumulator += renderDt;
      let steps = 0;
      while (accumulator >= PHYSICS_DT && steps < 8) {
        prev = state;
        state = stepVehicle(state, vehicle, engine, tire, surface, { ...input, dt: PHYSICS_DT });
        accumulator -= PHYSICS_DT;
        steps++;
      }
      for (const cb of listeners) cb(state);
    },
    getInterpolatedState(alpha) {
      return interpolateVehicle(prev, state, alpha);
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    reset(s) {
      state = s; prev = s; accumulator = 0;
    },
    dispose() {
      listeners.clear();
    },
  };
}

// ---------- Interpolation ----------
export function interpolateVehicle(a: VehicleState, b: VehicleState, alpha: number): VehicleState {
  const t = Math.max(0, Math.min(1, alpha));
  return {
    ...b,
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    yaw: lerpAngle(a.yaw, b.yaw, t),
    vx: a.vx + (b.vx - a.vx) * t,
    vy: a.vy + (b.vy - a.vy) * t,
    yawRate: a.yawRate + (b.yawRate - a.yawRate) * t,
    speedMps: a.speedMps + (b.speedMps - a.speedMps) * t,
    speedKmh: a.speedKmh + (b.speedKmh - a.speedKmh) * t,
    lateralG: a.lateralG + (b.lateralG - a.lateralG) * t,
    longitudinalG: a.longitudinalG + (b.longitudinalG - a.longitudinalG) * t,
    driftAngle: a.driftAngle + (b.driftAngle - a.driftAngle) * t,
  };
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

// Re-export for worker-thread to share types without duplicate definitions
export type { VehicleSpec, EngineSpec, TireParams, VehicleState, VehicleInput };
