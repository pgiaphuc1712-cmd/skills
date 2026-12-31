// src/render/camera.ts — Chase camera with dynamic FOV and smooth follow.

import * as THREE from "three";
import type { VehicleState } from "../physics/vehicle";

export type CameraMode = "chase" | "hood" | "cockpit" | "top" | "photo";

export interface CameraConfig {
  fovMin: number;
  fovMax: number;
  referenceSpeed: number; // m/s at which FOV reaches fovMax
  followSpeed: number;
  offset: THREE.Vector3;
  lookOffset: THREE.Vector3;
  shakeDecay: number;
}

export interface CameraState {
  fov: number;
  baseFov: number;
  currentFov: number;
  mode: CameraMode;
  config: CameraConfig;
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
  shakeIntensity: number;
  nitrousActive: boolean;
  speedbreakerActive: boolean;
}

const DEFAULT_CONFIG: CameraConfig = {
  fovMin: 60,
  fovMax: 85,
  referenceSpeed: 55.5, // ~200 km/h
  followSpeed: 5,
  offset: new THREE.Vector3(0, 4, 12),
  lookOffset: new THREE.Vector3(0, 1.5, 0),
  shakeDecay: 0.9,
};

export function createCameraState(config?: Partial<CameraConfig>): CameraState {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  return {
    fov: cfg.fovMin,
    baseFov: cfg.fovMin,
    currentFov: cfg.fovMin,
    mode: "chase",
    config: cfg,
    position: new THREE.Vector3(),
    lookAt: new THREE.Vector3(),
    shakeIntensity: 0,
    nitrousActive: false,
    speedbreakerActive: false,
  };
}

export function computeSpeedFactor(speedMps: number, config: CameraConfig): number {
  return Math.min(speedMps / config.referenceSpeed, 1);
}

export function computeDynamicFOV(
  cam: CameraState,
  vehicle: VehicleState,
  dt: number,
): number {
  const speedFactor = computeSpeedFactor(vehicle.speedMps, cam.config);
  const fovRange = cam.config.fovMax - cam.config.fovMin;
  let targetFov = cam.config.fovMin + speedFactor * fovRange;

  // Nitrous adds FOV kick
  if (cam.nitrousActive) targetFov += 8;

  // Speedbreaker narrows FOV (tunnel vision)
  if (cam.speedbreakerActive) targetFov -= 10;

  // Update state
  cam.fov = targetFov;
  cam.currentFov = targetFov;
  return targetFov;
}

export function applyCarPreset(cam: CameraState, carClass: string): CameraState {
  const newConfig = { ...cam.config };
  switch (carClass) {
    case "hypercar":
      newConfig.fovMax = cam.config.fovMax + 5;
      newConfig.fovMin = cam.config.fovMin + 3;
      break;
    case "gt":
      newConfig.fovMin = cam.config.fovMin - 3;
      break;
    case "rally":
      newConfig.followSpeed = cam.config.followSpeed + 2;
      break;
    case "track":
      newConfig.fovMax = cam.config.fovMax + 3;
      break;
  }
  return { ...cam, config: newConfig };
}

const CAMERA_MODES: CameraMode[] = ["chase", "hood", "cockpit", "top", "photo"];

export function cycleCameraMode(cam: CameraState): CameraState {
  const idx = CAMERA_MODES.indexOf(cam.mode);
  const nextIdx = (idx + 1) % CAMERA_MODES.length;
  return { ...cam, mode: CAMERA_MODES[nextIdx] };
}

export function updateChaseCamera(
  cam: CameraState,
  vehicle: VehicleState,
  dt: number,
): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
  // Target position: behind and above car
  const carPos = new THREE.Vector3(vehicle.x, 0, vehicle.y);
  const carDir = new THREE.Vector3(
    Math.sin(vehicle.yaw),
    0,
    Math.cos(vehicle.yaw),
  );

  let offset: THREE.Vector3;
  switch (cam.mode) {
    case "hood":
      offset = new THREE.Vector3(0, 1.2, 1);
      break;
    case "cockpit":
      offset = new THREE.Vector3(0, 1.1, 0.2);
      break;
    case "top":
      offset = new THREE.Vector3(0, 15, 0);
      break;
    case "photo":
      offset = new THREE.Vector3(-8, 3, -5);
      break;
    default: // chase
      offset = cam.config.offset.clone();
  }

  const targetPos = carPos.clone()
    .sub(carDir.clone().multiplyScalar(offset.z))
    .add(new THREE.Vector3(offset.x, offset.y, 0));

  // Smooth follow
  const followSpeed = cam.config.followSpeed + vehicle.speedMps * 0.05;
  const lerpFactor = Math.min(followSpeed * dt, 1);
  cam.position.lerp(targetPos, lerpFactor);

  // Look target
  const lookAhead = carDir.clone().multiplyScalar(vehicle.speedMps * 0.3);
  cam.lookAt.copy(carPos).add(cam.config.lookOffset).add(lookAhead);

  return { position: cam.position.clone(), lookAt: cam.lookAt.clone() };
}

export function applyCameraShake(
  cam: CameraState,
  vehicle: VehicleState,
  dt: number,
): THREE.Vector3 {
  let targetShake = 0;

  if (vehicle.speedMps > 30) {
    targetShake = (vehicle.speedMps - 30) * 0.002;
  }

  if (vehicle.isDrifting) {
    targetShake += 0.02;
  }

  cam.shakeIntensity += (targetShake - cam.shakeIntensity) * 5 * dt;
  cam.shakeIntensity *= Math.pow(cam.config.shakeDecay, dt * 60);

  if (cam.shakeIntensity < 0.001) {
    return new THREE.Vector3();
  }

  return new THREE.Vector3(
    (Math.random() - 0.5) * cam.shakeIntensity,
    (Math.random() - 0.5) * cam.shakeIntensity,
    (Math.random() - 0.5) * cam.shakeIntensity,
  );
}

export function applyToCamera(
  camera: THREE.PerspectiveCamera,
  cam: CameraState,
  position: THREE.Vector3,
  lookAt: THREE.Vector3,
  shake: THREE.Vector3,
): void {
  camera.position.copy(position).add(shake);
  camera.lookAt(lookAt);
  camera.fov = cam.currentFov;
  camera.updateProjectionMatrix();
}
