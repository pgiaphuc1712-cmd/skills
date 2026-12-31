// physics/vehicle.ts — Complete 3-DOF vehicle simulation with Pacejka tire model.
// Implements full force-based dynamics: engine torque, tire forces, drag, load transfer.

import type { SurfaceProfile } from "./surface";

export interface VehicleSpec {
  mass: number;
  cogHeight: number;
  wheelbase: number;
  trackWidth: number;
  inertiaYaw: number;
  dragCoef: number;
  rollingResist: number;
  maxSteerAngleRad: number;
  frontRollStiff: number;
  rearRollStiff: number;
}

export interface EngineSpec {
  peakTorqueNm: number;
  peakTorqueRpm: number;
  idleRpm: number;
  redlineRpm: number;
  gearRatios: number[];
  finalDrive: number;
  aspiration: "natural" | "turbo" | "supercharged" | "ev";
  wheelRadius: number;
}

export interface TireParams {
  B: number;
  C: number;
  D: number;
  E: number;
  peakSlipAngle: number;
  peakSlipRatio: number;
  loadSensitivity: number;
}

export interface WheelState {
  longitudinalForce: number;
  lateralForce: number;
  verticalLoad: number;
  slipRatio: number;
  slipAngle: number;
  angularVelocity: number;
  slipMagnitude: number;
}

export interface VehicleState {
  x: number;
  y: number;
  yaw: number;
  vx: number;
  vy: number;
  yawRate: number;
  rpm: number;
  gear: number;
  throttle: number;
  brake: number;
  steerInput: number;
  handbrake: number;
  nitrous: number;
  wheels: [WheelState, WheelState, WheelState, WheelState];
  speedMps: number;
  speedKmh: number;
  lateralG: number;
  longitudinalG: number;
  driftAngle: number;
  isDrifting: boolean;
}

export interface VehicleInput {
  throttle: number;
  brake: number;
  steerInput: number;
  handbrake: number;
  nitrous: number;
  dt: number;
}

const G = 9.81;
const AIR_DENSITY = 1.225;

export function pacejkaForce(slip: number, params: TireParams, verticalLoad: number): number {
  const D = params.D * Math.pow(Math.max(verticalLoad, 0), params.loadSensitivity);
  const Bx = params.B * slip;
  const atanBx = Math.atan(Bx);
  const inner = Bx - params.E * (Bx - atanBx);
  return D * Math.sin(params.C * Math.atan(inner));
}

export function lateralTireForce(slipAngle: number, params: TireParams, verticalLoad: number, surfaceMu: number): number {
  return pacejkaForce(slipAngle, params, verticalLoad) * surfaceMu;
}

export function longitudinalTireForce(slipRatio: number, params: TireParams, verticalLoad: number, surfaceMu: number): number {
  return pacejkaForce(slipRatio, params, verticalLoad) * surfaceMu;
}

export function applyFrictionEllipse(fx: number, fy: number, fxMax: number, fyMax: number): [number, number] {
  if (fxMax <= 0 || fyMax <= 0) return [0, 0];
  const nx = fx / fxMax;
  const ny = fy / fyMax;
  const s = nx * nx + ny * ny;
  if (s <= 1) return [fx, fy];
  const k = 1 / Math.sqrt(s);
  return [fx * k, fy * k];
}

export function torqueCurve(rpm: number, e: EngineSpec): number {
  const r = (rpm - e.idleRpm) / (e.redlineRpm - e.idleRpm);
  const peak = (e.peakTorqueRpm - e.idleRpm) / (e.redlineRpm - e.idleRpm);
  const x = (r - peak) / Math.max(0.0001, peak);
  const hump = Math.max(0, 1 - x * x * 1.2);
  const baseline = 0.3 * (1 - r);
  return Math.min(1, hump + baseline);
}

export function createInitialVehicleState(): VehicleState {
  return {
    x: 0, y: 0, yaw: 0,
    vx: 0, vy: 0, yawRate: 0,
    rpm: 800, gear: 0,
    throttle: 0, brake: 0, steerInput: 0, handbrake: 0, nitrous: 0,
    wheels: [emptyWheel(), emptyWheel(), emptyWheel(), emptyWheel()],
    speedMps: 0, speedKmh: 0,
    lateralG: 0, longitudinalG: 0, driftAngle: 0, isDrifting: false,
  };
}

function emptyWheel(): WheelState {
  return { longitudinalForce: 0, lateralForce: 0, verticalLoad: 0, slipRatio: 0, slipAngle: 0, angularVelocity: 0, slipMagnitude: 0 };
}

export function stepVehicle(
  prev: VehicleState,
  v: VehicleSpec,
  e: EngineSpec,
  tire: TireParams,
  surface: SurfaceProfile,
  input: VehicleInput,
): VehicleState {
  const dt = input.dt;
  if (dt <= 0 || dt > 0.1) return prev;

  // Speed-sensitive steering
  const speed = Math.hypot(prev.vx, prev.vy);
  const speedRatio = Math.min(1, speed / 45);
  const maxSteer = v.maxSteerAngleRad * (1 - 0.85 * speedRatio);
  const steerAngle = input.steerInput * maxSteer;

  // Engine and drivetrain
  let { rpm, gear } = prev;
  const wheelSpeed = speed / e.wheelRadius;
  const gearRatio = e.gearRatios[gear] * e.finalDrive;
  const engineRpm = wheelSpeed * gearRatio * (60 / (2 * Math.PI));
  rpm = Math.max(e.idleRpm, Math.min(e.redlineRpm, engineRpm));

  if (rpm > e.redlineRpm * 0.95 && gear < e.gearRatios.length - 1) gear++;
  if (rpm < e.idleRpm * 1.5 && gear > 0) gear--;

  const torqueFrac = torqueCurve(rpm, e);
  const engineTorque = e.peakTorqueNm * torqueFrac * input.throttle;
  const driveForce = (engineTorque * gearRatio) / e.wheelRadius;

  // Vertical loads with transfer
  const staticFz = (v.mass * G) / 4;
  const longTransfer = (prev.vx * input.brake * 0.3 - prev.vx * input.throttle * 0.1) * v.mass * v.cogHeight / v.wheelbase;
  const latTransfer = prev.vy * prev.yawRate * v.mass * v.cogHeight / v.trackWidth;

  const loads = [
    Math.max(100, staticFz - longTransfer - latTransfer),
    Math.max(100, staticFz - longTransfer + latTransfer),
    Math.max(100, staticFz + longTransfer - latTransfer),
    Math.max(100, staticFz + longTransfer + latTransfer),
  ];

  // Tire forces at each wheel
  const wheelsOut: [WheelState, WheelState, WheelState, WheelState] = [emptyWheel(), emptyWheel(), emptyWheel(), emptyWheel()];
  const cosYaw = Math.cos(prev.yaw);
  const sinYaw = Math.sin(prev.yaw);
  const hw = v.trackWidth / 2;
  const hl = v.wheelbase / 2;
  const wheelOffsets: [number, number][] = [[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw]];
  const steerAngles = [steerAngle, steerAngle, 0, 0];

  let totalFx = 0, totalFy = 0, totalMz = 0;

  for (let i = 0; i < 4; i++) {
    const [lx, ly] = wheelOffsets[i];
    const wx = prev.vx - prev.yawRate * ly;
    const wy = prev.vy + prev.yawRate * lx;
    const cs = Math.cos(steerAngles[i]);
    const sn = Math.sin(steerAngles[i]);
    const vLong = wx * cs + wy * sn;
    const vLat = -wx * sn + wy * cs;

    const slipAngle = Math.atan2(vLat, Math.max(Math.abs(vLong), 0.5));
    const isDrive = (i === 2 || i === 3);
    const wheelOmega = vLong / e.wheelRadius;
    const slipRatio = isDrive ? (wheelOmega * e.wheelRadius - vLong) / Math.max(Math.abs(vLong), 1) : 0;

    let fx = longitudinalTireForce(slipRatio, tire, loads[i], surface.muScale);
    let fy = lateralTireForce(slipAngle, tire, loads[i], surface.muScale);

    if (isDrive) fx += driveForce / 2;
    if (input.brake > 0) fx -= input.brake * loads[i] * surface.muScale * 0.8 / 4;
    if (i >= 2 && input.handbrake > 0) fy *= (1 - input.handbrake * 0.6);

    const fxMax = longitudinalTireForce(tire.peakSlipRatio, tire, loads[i], surface.muScale);
    const fyMax = lateralTireForce(tire.peakSlipAngle, tire, loads[i], surface.muScale);
    [fx, fy] = applyFrictionEllipse(fx, fy, fxMax, fyMax);

    const fxWorld = fx * cs - fy * sn;
    const fyWorld = fx * sn + fy * cs;

    wheelsOut[i] = {
      longitudinalForce: fxWorld,
      lateralForce: fyWorld,
      verticalLoad: loads[i],
      slipRatio, slipAngle,
      angularVelocity: wheelOmega,
      slipMagnitude: Math.sqrt((fx / fxMax) ** 2 + (fy / fyMax) ** 2),
    };

    totalFx += fxWorld;
    totalFy += fyWorld;
    totalMz += lx * fyWorld - ly * fxWorld;
  }

  // Drag and rolling resistance
  const dragForce = 0.5 * AIR_DENSITY * v.dragCoef * speed * speed;
  const dragFx = -dragForce * (prev.vx / Math.max(speed, 0.1));
  const dragFy = -dragForce * (prev.vy / Math.max(speed, 0.1));
  const rollForce = v.rollingResist * v.mass * G;
  const rollFx = -rollForce * (prev.vx / Math.max(speed, 0.1));

  // Integrate
  const ax = (totalFx + dragFx + rollFx) / v.mass;
  const ay = (totalFy + dragFy) / v.mass;
  const yawAccel = totalMz / v.inertiaYaw;

  const newVx = prev.vx + ax * dt;
  const newVy = prev.vy + ay * dt;
  const newYawRate = prev.yawRate + yawAccel * dt;
  const newX = prev.x + newVx * dt;
  const newY = prev.y + newVy * dt;
  const newYaw = prev.yaw + newYawRate * dt;

  const newSpeed = Math.hypot(newVx, newVy);
  const velocityAngle = Math.atan2(newVy, newVx);
  const driftAngle = velocityAngle - newYaw;
  const isDrifting = Math.abs(driftAngle) > 0.15 && newSpeed > 5;

  return {
    x: newX, y: newY, yaw: newYaw,
    vx: newVx, vy: newVy, yawRate: newYawRate,
    rpm, gear,
    throttle: input.throttle, brake: input.brake,
    steerInput: input.steerInput, handbrake: input.handbrake, nitrous: input.nitrous,
    wheels: wheelsOut,
    speedMps: newSpeed, speedKmh: newSpeed * 3.6,
    lateralG: ay / G, longitudinalG: ax / G,
    driftAngle, isDrifting,
  };
}
