// physics/worker-thread.ts — Runs inside a Web Worker. Fixed-step physics at 120 Hz.
// Receives input + surface from main thread, posts back vehicle state.
import { stepVehicle, createInitialVehicleState } from "./vehicle";
import type { VehicleSpec, EngineSpec, TireParams, VehicleState, VehicleInput } from "./vehicle";
import type { SurfaceProfile } from "./surface";
import type { WorkerRequest, WorkerResponse } from "./worker";

let vehicle: VehicleSpec;
let engine: EngineSpec;
let tire: TireParams;
let state: VehicleState = createInitialVehicleState();
let accumulator = 0;
const PHYSICS_DT = 1 / 120;
const MAX_STEPS_PER_FRAME = 8;

function handleInit(r: Extract<WorkerRequest, { type: "INIT" }>) {
  vehicle = r.vehicle;
  engine = r.engine;
  tire = r.tire;
  state = r.state;
  accumulator = 0;
}

function handleStep(r: Extract<WorkerRequest, { type: "STEP" }>) {
  accumulator += r.renderDt;
  let steps = 0;
  while (accumulator >= PHYSICS_DT && steps < MAX_STEPS_PER_FRAME) {
    state = stepVehicle(state, vehicle, engine, tire, r.surface, { ...r.input, dt: PHYSICS_DT });
    accumulator -= PHYSICS_DT;
    steps++;
  }
  post({ type: "STATE", state, steps, accumulator });
}

function post(msg: WorkerResponse) {
  self.postMessage(msg);
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const data = e.data;
  switch (data.type) {
    case "INIT": handleInit(data); break;
    case "STEP": handleStep(data); break;
  }
};
