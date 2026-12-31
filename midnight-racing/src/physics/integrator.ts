// physics/integrator.ts — Semi-implicit Euler integrator for vehicle dynamics.
// Handles velocity and position updates with proper force accumulation.

import type { VehicleState, VehicleSpec, EngineSpec, VehicleInput } from "./vehicle";
import type { SurfaceProfile } from "./surface";

const G = 9.81;
const AIR_DENSITY = 1.225;

export interface IntegrationResult {
  x: number;
  y: number;
  yaw: number;
  vx: number;
  vy: number;
  yawRate: number;
  speedMps: number;
  speedKmh: number;
  lateralG: number;
  longitudinalG: number;
  driftAngle: number;
  isDrifting: boolean;
  rpm: number;
  gear: number;
}

/**
 * Semi-implicit Euler integration of vehicle dynamics.
 * Updates velocity from forces, then position from velocity.
 */
export function integrateVehicle(
  state: VehicleState,
  spec: VehicleSpec,
  engine: EngineSpec,
  surface: SurfaceProfile,
  input: VehicleInput,
  dt: number,
): IntegrationResult {
  // --- Acceleration from tire forces (already computed in tire model) ---
  const ax = (state.wheels[0].longitudinalForce + state.wheels[1].longitudinalForce +
              state.wheels[2].longitudinalForce + state.wheels[3].longitudinalForce) / spec.mass;
  
  const ay = (state.wheels[0].lateralForce + state.wheels[1].lateralForce +
              state.wheels[2].lateralForce + state.wheels[3].lateralForce) / spec.mass;

  // --- Drag and rolling resistance ---
  const speed = Math.sqrt(state.vx * state.vx + state.vy * state.vy);
  const dragForce = 0.5 * AIR_DENSITY * spec.dragCoef * speed * speed;
  const rollingForce = spec.rollingResist * spec.mass * G;
  
  const dragDecel = speed > 0.1 ? (dragForce + rollingForce) / spec.mass : 0;

  // --- Update velocity (semi-implicit Euler) ---
  // Project acceleration into vehicle frame
  const cosYaw = Math.cos(state.yaw);
  const sinYaw = Math.sin(state.yaw);
  
  // Body-frame accelerations
  const axBody = ax - dragDecel * Math.sign(state.vx || 1);
  const ayBody = ay;
  
  // World-frame accelerations
  const axWorld = axBody * cosYaw - ayBody * sinYaw;
  const ayWorld = axBody * sinYaw + ayBody * cosYaw;
  
  let newVx = state.vx + axWorld * dt;
  let newVy = state.vy + ayWorld * dt;

  // --- Engine RPM and gear ---
  const wheelSpeed = speed / engine.wheelRadius;
  const gearRatio = engine.gearRatios[state.gear] * engine.finalDrive;
  const engineRpm = wheelSpeed * gearRatio * (60 / (2 * Math.PI));
  
  let newRpm = engineRpm;
  let newGear = state.gear;
  
  // Auto-shift logic
  if (newRpm > engine.redlineRpm && state.gear < engine.gearRatios.length - 1) {
    newGear++;
  } else if (newRpm < engine.idleRpm * 1.2 && state.gear > 0) {
    newGear--;
  }
  
  newRpm = Math.max(engine.idleRpm, Math.min(engine.redlineRpm, newRpm));

  // --- Update position ---
  const newX = state.x + newVx * dt;
  const newY = state.y + newVy * dt;

  // --- Yaw update ---
  const newYaw = state.yaw + state.yawRate * dt;
  const newYawRate = state.yawRate; // Simplified - real model would compute from lateral forces

  // --- Derived quantities ---
  const newSpeedMps = Math.sqrt(newVx * newVx + newVy * newVy);
  const newSpeedKmh = newSpeedMps * 3.6;
  const lateralG = ayBody / G;
  const longitudinalG = axBody / G;
  
  // Drift angle: difference between velocity vector and heading
  const velocityAngle = Math.atan2(newVy, newVx);
  const driftAngle = velocityAngle - newYaw;
  const isDrifting = Math.abs(driftAngle) > 0.15 && newSpeedMps > 5;

  return {
    x: newX,
    y: newY,
    yaw: newYaw,
    vx: newVx,
    vy: newVy,
    yawRate: newYawRate,
    speedMps: newSpeedMps,
    speedKmh: newSpeedKmh,
    lateralG,
    longitudinalG,
    driftAngle,
    isDrifting,
    rpm: newRpm,
    gear: newGear,
  };
}
