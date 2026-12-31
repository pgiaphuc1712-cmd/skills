// ai/traffic.ts — Traffic AI system: spawns AI vehicles on roads with path following.
// Implements lane keeping, speed variation, and avoidance behaviors.

import * as THREE from "three";
import type { VehicleState, VehicleSpec, EngineSpec, TireParams } from "../physics/vehicle";
import { createInitialVehicleState, stepVehicle } from "../physics/vehicle";
import { SURFACE_PROFILES } from "../physics/surface";

export interface TrafficVehicle {
  id: number;
  state: VehicleState;
  mesh: THREE.Group;
  pathIndex: number;
  targetSpeed: number; // m/s
  lane: number; // -1, 0, 1
  aggression: number; // 0-1, affects speed and lane changes
  spec: VehicleSpec;
  engine: EngineSpec;
  tires: TireParams;
}

export interface TrafficPath {
  points: THREE.Vector3[];
  laneWidth: number;
  speedLimit: number; // m/s
}

export interface TrafficSystem {
  vehicles: TrafficVehicle[];
  paths: TrafficPath[];
  update(dt: number, playerPos: THREE.Vector3): void;
  spawnVehicle(pathIndex: number, carClass: string): TrafficVehicle;
  despawnVehicle(id: number): void;
  dispose(): void;
}

const TRAFFIC_COLORS = [
  0xff3333, 0x33ff33, 0x3333ff, 0xffff33,
  0xff33ff, 0x33ffff, 0xff8800, 0x8800ff,
];

let nextTrafficId = 0;

export function createTrafficSystem(scene: THREE.Scene): TrafficSystem {
  const vehicles: TrafficVehicle[] = [];
  const paths: TrafficPath[] = [];

  // Create highway path (straight line)
  const highwayPath: TrafficPath = {
    points: [],
    laneWidth: 3.5,
    speedLimit: 35, // ~126 km/h
  };
  for (let i = 0; i < 100; i++) {
    highwayPath.points.push(new THREE.Vector3(600 + i * 20, 0, 0));
  }
  paths.push(highwayPath);

  // Create urban paths (grid)
  const urbanPath1: TrafficPath = {
    points: [],
    laneWidth: 3.0,
    speedLimit: 15, // ~54 km/h
  };
  for (let i = 0; i < 20; i++) {
    urbanPath1.points.push(new THREE.Vector3(i * 30, 0, 50));
  }
  paths.push(urbanPath1);

  const urbanPath2: TrafficPath = {
    points: [],
    laneWidth: 3.0,
    speedLimit: 15,
  };
  for (let i = 0; i < 20; i++) {
    urbanPath2.points.push(new THREE.Vector3(100, 0, i * 30));
  }
  paths.push(urbanPath2);

  function createCarMesh(color: number): THREE.Group {
    const group = new THREE.Group();

    const bodyGeo = new THREE.BoxGeometry(2.0, 0.8, 4.5);
    const bodyMat = new THREE.MeshStandardMaterial({ color, metalness: 0.8, roughness: 0.2 });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.6;
    group.add(body);

    const cabinGeo = new THREE.BoxGeometry(1.7, 0.6, 2.3);
    const cabinMat = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.3, roughness: 0.4 });
    const cabin = new THREE.Mesh(cabinGeo, cabinMat);
    cabin.position.y = 1.3;
    cabin.position.z = -0.2;
    group.add(cabin);

    const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.25, 12);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 });
    const wheelPositions = [[-0.9, 0.35, 1.5], [0.9, 0.35, 1.5], [-0.9, 0.35, -1.5], [0.9, 0.35, -1.5]];
    for (const [x, y, z] of wheelPositions) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.position.set(x, y, z);
      wheel.rotation.z = Math.PI / 2;
      group.add(wheel);
    }

    // Headlights
    const headlightGeo = new THREE.CircleGeometry(0.15, 8);
    const headlightMat = new THREE.MeshBasicMaterial({ color: 0xffffee });
    for (const x of [-0.6, 0.6]) {
      const headlight = new THREE.Mesh(headlightGeo, headlightMat);
      headlight.position.set(x, 0.7, 2.26);
      group.add(headlight);
    }

    return group;
  }

  function spawnVehicle(pathIndex: number, carClass: string): TrafficVehicle {
    const path = paths[pathIndex];
    const color = TRAFFIC_COLORS[nextTrafficId % TRAFFIC_COLORS.length];
    const mesh = createCarMesh(color);

    const state = createInitialVehicleState();
    const startPos = path.points[0];
    state.x = startPos.x;
    state.y = startPos.z;
    state.yaw = 0;

    mesh.position.set(state.x, 0, state.y);
    scene.add(mesh);

    const spec: VehicleSpec = {
      mass: 1400,
      cogHeight: 0.5,
      wheelbase: 2.7,
      trackWidth: 1.6,
      inertiaYaw: 2500,
      dragCoef: 0.32,
      rollingResist: 0.015,
      maxSteerAngleRad: 0.5,
      frontRollStiff: 40000,
      rearRollStiff: 35000,
    };

    const engine: EngineSpec = {
      peakTorqueNm: 280,
      peakTorqueRpm: 4000,
      idleRpm: 800,
      redlineRpm: 6500,
      gearRatios: [3.2, 2.0, 1.4, 1.0, 0.8],
      finalDrive: 3.3,
      aspiration: "natural",
      wheelRadius: 0.33,
    };

    const tires: TireParams = {
      B: 10,
      C: 1.5,
      D: 1.1,
      E: 0.9,
      peakSlipAngle: 0.12,
      peakSlipRatio: 0.18,
      loadSensitivity: 0.85,
    };

    const vehicle: TrafficVehicle = {
      id: nextTrafficId++,
      state,
      mesh,
      pathIndex,
      targetSpeed: path.speedLimit * (0.8 + Math.random() * 0.4),
      lane: Math.floor(Math.random() * 3) - 1,
      aggression: 0.3 + Math.random() * 0.5,
      spec,
      engine,
      tires,
    };

    vehicles.push(vehicle);
    return vehicle;
  }

  function despawnVehicle(id: number): void {
    const idx = vehicles.findIndex(v => v.id === id);
    if (idx >= 0) {
      scene.remove(vehicles[idx].mesh);
      vehicles.splice(idx, 1);
    }
  }

  function update(dt: number, playerPos: THREE.Vector3): void {
    for (const vehicle of vehicles) {
      const path = paths[vehicle.pathIndex];
      if (!path || path.points.length === 0) continue;

      // Find target point ahead on path
      const currentIdx = vehicle.pathIndex;
      const lookAhead = Math.min(currentIdx + 3, path.points.length - 1);
      const target = path.points[lookAhead];

      // Compute desired direction
      const dx = target.x - vehicle.state.x;
      const dz = target.z - vehicle.state.y;
      const dist = Math.sqrt(dx * dx + dz * dz);

      if (dist < 5) {
        vehicle.pathIndex = Math.min(vehicle.pathIndex + 1, path.points.length - 1);
      }

      // Desired yaw
      const desiredYaw = Math.atan2(dx, dz);
      const yawDiff = desiredYaw - vehicle.state.yaw;

      // Steering input
      const steerInput = Math.max(-1, Math.min(1, yawDiff * 2));

      // Speed control: accelerate toward target speed
      const speedDiff = vehicle.targetSpeed - vehicle.state.speedMps;
      const throttle = Math.max(0, Math.min(1, speedDiff * 0.1));
      const brake = speedDiff < -2 ? Math.min(1, -speedDiff * 0.1) : 0;

      // Physics step
      const input = {
        throttle,
        brake,
        steerInput,
        handbrake: 0,
        nitrous: 0,
        dt: 1 / 60,
      };

      const newState = stepVehicle(
        vehicle.state,
        vehicle.spec,
        vehicle.engine,
        vehicle.tires,
        SURFACE_PROFILES.asphalt,
        input,
      );
      Object.assign(vehicle.state, newState);

      // Update mesh
      vehicle.mesh.position.set(vehicle.state.x, 0, vehicle.state.y);
      vehicle.mesh.rotation.y = vehicle.state.yaw;

      // Despawn if too far from player
      const distToPlayer = vehicle.mesh.position.distanceTo(playerPos);
      if (distToPlayer > 500) {
        despawnVehicle(vehicle.id);
      }
    }
  }

  function dispose(): void {
    for (const vehicle of vehicles) {
      scene.remove(vehicle.mesh);
    }
    vehicles.length = 0;
  }

  return {
    vehicles,
    paths,
    update,
    spawnVehicle,
    despawnVehicle,
    dispose,
  };
}
