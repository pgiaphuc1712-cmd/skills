// main.ts — Complete game initialization and loop.
// Wires together physics, audio, camera, HUD, controls, and rendering.

import { createInitialState, reduceState } from "./core/state";
import type { AppState } from "./core/state";
import { createRenderContext, renderFrame, applyGraphicsSettings } from "./render/renderer";
import { createLighting, updateLighting } from "./render/lighting";
import { createAtmosphere, updateAtmosphere } from "./render/atmosphere";
import { computeTimeOfDayRender } from "./world/timeofday";
import { createMeshletTracker } from "./render/meshlets";
import { createTelemetry } from "./core/telemetry";
import { createHUD } from "./ui/hud";
import { createScreenRouter } from "./ui/screens";
import { createInputBridge } from "./core/input";
import { loadProgression, saveProgression } from "./core/save";
import { createInitialVehicleState, stepVehicle } from "./physics/vehicle";
import type { VehicleState, VehicleSpec, EngineSpec, TireParams } from "./physics/vehicle";
import { SURFACE_PROFILES } from "./physics/surface";
import { CARS, getCarAudioProfile } from "./data/cars";
import { stepTimeOfDay } from "./world/timeofday";
import { stepWeather } from "./world/weather";
import { createCameraState, computeDynamicFOV, updateChaseCamera, applyCameraShake, applyToCamera } from "./render/camera";
import { createUrbanBiome } from "./world/urban";
import { createHighwayBiome } from "./world/highway";
import { createCanyonBiome } from "./world/canyon";
import { createWeatherEffects, updateWeather, changeWeather, DEFAULT_WEATHER } from "./world/weather-system";
import { createSky, updateSky } from "./world/sky";
import { createAudioManager, type AudioManager } from "./audio/manager";
import { checkVehicleCollisions, resolveCollision } from "./physics/collision";
import type { SpatialHash } from "./physics/collision";
import { createTrafficSystem, type TrafficSystem } from "./ai/traffic";
import { createCullingPipeline, type CullingPipeline } from "./render/culling";
import { createRaceCheckpoints, RACE_ROUTES, type RaceCheckpointSystem } from "./core/race";
import * as THREE from "three";

async function main() {
  console.log("[Midnight Racing] Booting...");

  // --- Load saved progression ---
  const initial = createInitialState();
  initial.progression = loadProgression();
  let state: AppState = initial;

  // --- Create canvas + WebGPU renderer ---
  const canvas = document.createElement("canvas");
  canvas.id = "game-canvas";
  canvas.style.position = "fixed";
  canvas.style.inset = "0";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  document.body.appendChild(canvas);

  let ctx: Awaited<ReturnType<typeof createRenderContext>>;
  try {
    ctx = await createRenderContext(canvas, state.settings.graphics);
  } catch (e) {
    console.error("WebGPU init failed:", e);
    const errDiv = document.createElement("div");
    errDiv.style.position = "fixed";
    errDiv.style.inset = "0";
    errDiv.style.display = "flex";
    errDiv.style.alignItems = "center";
    errDiv.style.justifyContent = "center";
    errDiv.style.background = "#050710";
    errDiv.style.color = "#ff4444";
    errDiv.style.fontSize = "18px";
    errDiv.textContent = "WebGPU not supported. Please use Chrome 113+ or Edge 113+.";
    document.body.appendChild(errDiv);
    return;
  }

  applyGraphicsSettings(ctx.renderer, state.settings.graphics);

  // --- Scene setup ---
  const lighting = createLighting(ctx.scene);
  const atmosphere = createAtmosphere(ctx.scene);
  const meshletTracker = createMeshletTracker();

  // --- Create world biomes ---
  const urban = createUrbanBiome();
  ctx.scene.add(urban.group);
  urban.group.position.set(0, 0, 0);
  console.log("[World] Urban biome added at (0,0,0)");

  const highway = createHighwayBiome();
  ctx.scene.add(highway.group);
  highway.group.position.set(600, 0, 0);
  console.log("[World] Highway biome added at (600,0,0)");

  const canyon = createCanyonBiome();
  ctx.scene.add(canyon.group);
  canyon.group.position.set(1200, 0, 0);
  console.log("[World] Canyon biome added at (1200,0,0)");

  // --- Build spatial hash for collision detection ---
  const collisionHash: SpatialHash = {
    config: { cellSize: 10 },
    cells: new Map(),
  };

  // Add building colliders from urban biome
  urban.colliders.forEach((coll, idx) => {
    const collider = {
      id: `urban_building_${idx}`,
      bounds: {
        minX: coll.x - coll.width,
        minZ: coll.z - coll.depth,
        maxX: coll.x + coll.width,
        maxZ: coll.z + coll.depth,
      },
      type: "building" as const,
      slideable: true,
    };
    // Insert into spatial hash
    const cx = Math.floor(collider.bounds.minX / 10);
    const cz = Math.floor(collider.bounds.minZ / 10);
    const key = `${cx},${cz}`;
    if (!collisionHash.cells.has(key)) collisionHash.cells.set(key, []);
    collisionHash.cells.get(key)!.push(collider);
  });

  // Add highway barriers
  highway.colliders.forEach((coll, idx) => {
    const collider = {
      id: `highway_barrier_${idx}`,
      bounds: {
        minX: coll.x - coll.width,
        minZ: coll.z - coll.depth,
        maxX: coll.x + coll.width,
        maxZ: coll.z + coll.depth,
      },
      type: "barrier" as const,
      slideable: true,
    };
    const cx = Math.floor(collider.bounds.minX / 10);
    const cz = Math.floor(collider.bounds.minZ / 10);
    const key = `${cx},${cz}`;
    if (!collisionHash.cells.has(key)) collisionHash.cells.set(key, []);
    collisionHash.cells.get(key)!.push(collider);
  });

  // Add canyon cliffs
  canyon.colliders.forEach((coll, idx) => {
    const collider = {
      id: `canyon_cliff_${idx}`,
      bounds: {
        minX: coll.x - coll.width,
        minZ: coll.z - coll.depth,
        maxX: coll.x + coll.width,
        maxZ: coll.z + coll.depth,
      },
      type: "wall" as const,
      slideable: false,
    };
    const cx = Math.floor(collider.bounds.minX / 10);
    const cz = Math.floor(collider.bounds.minZ / 10);
    const key = `${cx},${cz}`;
    if (!collisionHash.cells.has(key)) collisionHash.cells.set(key, []);
    collisionHash.cells.get(key)!.push(collider);
  });

  console.log("[Collision] Spatial hash built with", collisionHash.cells.size, "cells");

  // --- Create sky dome with stars ---
  const sky = createSky(ctx.scene);
  console.log("[Sky] Procedural sky with stars created");

  // --- Add strong ambient light for visibility ---
  const ambientLight = new THREE.AmbientLight(0x8899cc, 1.0);
  ctx.scene.add(ambientLight);

  // --- Add strong directional light (moon) ---
  const moonLight = new THREE.DirectionalLight(0xaaccff, 2.0);
  moonLight.position.set(100, 200, 100);
  moonLight.castShadow = false;
  ctx.scene.add(moonLight);

  // --- Add hemisphere light for sky/ground color ---
  const hemiLight = new THREE.HemisphereLight(0x4466aa, 0x223344, 0.8);
  ctx.scene.add(hemiLight);

  // --- Create detailed car mesh ---
  const carGroup = new THREE.Group();
  carGroup.name = "PlayerCar";

  const bodyGeo = new THREE.BoxGeometry(2.2, 0.8, 4.8);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x0088ff, metalness: 0.9, roughness: 0.1 });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.6;
  body.castShadow = false;
  carGroup.add(body);

  const cabinGeo = new THREE.BoxGeometry(1.8, 0.6, 2.5);
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.3, roughness: 0.4 });
  const cabin = new THREE.Mesh(cabinGeo, cabinMat);
  cabin.position.y = 1.3;
  cabin.position.z = -0.3;
  carGroup.add(cabin);

  const wheelGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 16);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 });
  const wheelPositions = [[-1.0, 0.4, 1.6], [1.0, 0.4, 1.6], [-1.0, 0.4, -1.6], [1.0, 0.4, -1.6]];
  for (const [x, y, z] of wheelPositions) {
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.position.set(x, y, z);
    wheel.rotation.z = Math.PI / 2;
    carGroup.add(wheel);
  }

  const headlightGeo = new THREE.CircleGeometry(0.2, 12);
  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xffffee });
  for (const x of [-0.7, 0.7]) {
    const headlight = new THREE.Mesh(headlightGeo, headlightMat);
    headlight.position.set(x, 0.7, 2.41);
    carGroup.add(headlight);
  }

  const taillightMat = new THREE.MeshBasicMaterial({ color: 0xff0000 });
  for (const x of [-0.8, 0.8]) {
    const taillight = new THREE.Mesh(headlightGeo, taillightMat);
    taillight.position.set(x, 0.7, -2.41);
    taillight.rotation.y = Math.PI;
    carGroup.add(taillight);
  }

  const spoilerGeo = new THREE.BoxGeometry(2.0, 0.1, 0.3);
  const spoilerMat = new THREE.MeshStandardMaterial({ color: 0x0044aa, metalness: 0.8, roughness: 0.2 });
  const spoiler = new THREE.Mesh(spoilerGeo, spoilerMat);
  spoiler.position.set(0, 1.5, -2.3);
  carGroup.add(spoiler);

  for (const x of [-0.6, 0.6]) {
    const supportGeo = new THREE.BoxGeometry(0.1, 0.3, 0.1);
    const support = new THREE.Mesh(supportGeo, spoilerMat);
    support.position.set(x, 1.35, -2.3);
    carGroup.add(support);
  }

  ctx.scene.add(carGroup);
  console.log("[Car] Detailed car model created");

  // --- Traffic AI ---
  const traffic = createTrafficSystem(ctx.scene);
  // Spawn initial traffic
  traffic.spawnVehicle(0, "gt");
  traffic.spawnVehicle(0, "coupe");
  traffic.spawnVehicle(1, "rally");
  console.log("[Traffic] System initialized with", traffic.vehicles.length, "vehicles");

  // --- GPU Culling Pipeline ---
  const culling = createCullingPipeline();
  console.log("[Culling] Frustum + LOD + occlusion pipeline created");

  // --- Race Checkpoints ---
  let raceCheckpoints: RaceCheckpointSystem | null = null;
  const checkpointVisuals: THREE.Mesh[] = [];

  function setupRaceCheckpoints(routeIndex: number) {
    // Clear old checkpoints
    for (const vis of checkpointVisuals) {
      ctx.scene.remove(vis);
    }
    checkpointVisuals.length = 0;

    const route = RACE_ROUTES[routeIndex];
    if (!route) return;

    raceCheckpoints = createRaceCheckpoints(route.checkpoints, route.totalLaps);

    // Create checkpoint visual markers
    for (const cp of route.checkpoints) {
      const ringGeo = new THREE.TorusGeometry(8, 0.3, 8, 32);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0x00ff88, transparent: true, opacity: 0.6 });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.copy(cp);
      ring.position.y = 3;
      ring.rotation.x = Math.PI / 2;
      ctx.scene.add(ring);
      checkpointVisuals.push(ring);
    }

    console.log(`[Race] ${route.name}: ${route.totalLaps} laps, ${route.checkpoints.length} checkpoints`);
  }

  // --- UI ---
  const telemetry = createTelemetry();
  const hud = createHUD();
  const screens = createScreenRouter();
  const input = createInputBridge(state.settings.controls);

  // --- Audio ---
  let audioManager: AudioManager | null = null;
  document.addEventListener("click", async () => {
    if (!audioManager) {
      try {
        audioManager = await createAudioManager(state.settings.audio);
        const carProfile = getCarAudioProfile(CARS[0]);
        await audioManager.setCarProfile(carProfile);
        console.log("[Audio] Manager initialized with car profile");
      } catch (e) {
        console.error("[Audio] Failed to initialize:", e);
      }
    }
  }, { once: true });

  // --- Physics state ---
  const vehicleState = createInitialVehicleState();
  const playerCar = CARS[0];

  const vehicleSpec: VehicleSpec = {
    mass: playerCar.mass,
    cogHeight: playerCar.cogHeight,
    wheelbase: playerCar.wheelbase,
    trackWidth: playerCar.trackWidth,
    inertiaYaw: playerCar.mass * (playerCar.wheelbase * playerCar.wheelbase + playerCar.trackWidth * playerCar.trackWidth) / 12,
    dragCoef: playerCar.dragCoef,
    rollingResist: 0.015,
    maxSteerAngleRad: 0.5,
    frontRollStiff: 45000,
    rearRollStiff: 38000,
  };

  const engineSpec: EngineSpec = {
    peakTorqueNm: playerCar.torqueNm,
    peakTorqueRpm: playerCar.redlineRpm * 0.6,
    idleRpm: 800,
    redlineRpm: playerCar.redlineRpm,
    gearRatios: [3.5, 2.1, 1.4, 1.0, 0.8],
    finalDrive: 3.5,
    aspiration: "natural",
    wheelRadius: 0.33,
  };

  const tireParams: TireParams = {
    B: 10,
    C: 1.5,
    D: 1.2,
    E: 0.9,
    peakSlipAngle: 0.12,
    peakSlipRatio: 0.18,
    loadSensitivity: 0.85,
  };

  // --- Camera state ---
  const cameraState = createCameraState();

  // --- Weather ---
  let weatherState = DEFAULT_WEATHER;
  const weatherEffects = createWeatherEffects(ctx.scene);

  // --- Transition to title screen ---
  state = reduceState(state, { type: "GOTO", screen: "title" });
  screens.goto("title");

  // Auto-start after 3 seconds
  setTimeout(() => {
    if (state.screen === "title") {
      state = reduceState(state, { type: "START_RACE", mode: "freeRoam" });
      screens.goto("race");
      setupRaceCheckpoints(0); // Downtown Sprint
    }
  }, 3000);

  // --- Render loop ---
  let lastTime = performance.now();
  let fpsFrames = 0;
  let fpsAccum = 0;
  let fpsDisplay = 0;

  function loop() {
    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;

    // FPS tracking
    fpsFrames++;
    fpsAccum += dt;
    if (fpsAccum >= 1) {
      fpsDisplay = fpsFrames / fpsAccum;
      fpsFrames = 0;
      fpsAccum = 0;
    }

    // Poll input
    const inp = input.poll();
    if (inp.pause && state.screen === "race") {
      state = reduceState(state, { type: "PAUSE" });
      screens.goto("pause");
    } else if (inp.pause && state.screen === "pause") {
      state = reduceState(state, { type: "RESUME" });
      screens.goto("race");
    }

    if (inp.throttle > 0 && state.screen === "title") {
      state = reduceState(state, { type: "START_RACE", mode: "freeRoam" });
      screens.goto("race");
    }

    // Update world state
    state = {
      ...state,
      time: stepTimeOfDay(state.time, dt),
      weather: stepWeather(state.weather, dt),
    };

    // Update lighting + atmosphere
    const todRender = computeTimeOfDayRender(state.time);
    updateLighting(lighting, todRender);
    updateAtmosphere(atmosphere, todRender, state.weather, now / 1000);

    // Update weather effects
    weatherState = updateWeather(weatherState, weatherEffects, ctx.camera, dt);
    updateSky(sky, now / 1000);

    // Random weather changes
    if (Math.random() < 0.0005) {
      const weathers = ["clear", "overcast", "rain", "storm", "snow", "fog"] as const;
      const randomWeather = weathers[Math.floor(Math.random() * weathers.length)];
      weatherState = changeWeather(weatherState, randomWeather, 0.5 + Math.random() * 0.5);
    }

    // Physics step
    if (state.screen === "race") {
      const steerInput = (inp.steerLeft ? 1 : 0) - (inp.steerRight ? 1 : 0);
      const fixedDt = 1 / 120;
      const physicsInput = {
        throttle: inp.throttle,
        brake: inp.brake,
        steerInput,
        handbrake: inp.handbrake ? 1 : 0,
        nitrous: inp.nitrous ? 1 : 0,
        dt: fixedDt,
      };

      // Multiple physics steps for stability
      const stepsPerFrame = Math.min(4, Math.ceil(dt / fixedDt));
      for (let i = 0; i < stepsPerFrame; i++) {
        const newState = stepVehicle(vehicleState, vehicleSpec, engineSpec, tireParams, SURFACE_PROFILES.asphalt, physicsInput);
        Object.assign(vehicleState, newState);
      }

      // Collision detection
      const collisionRadius = 2.5;
      const collision = checkVehicleCollisions(collisionHash, vehicleState.x, vehicleState.y, collisionRadius);
      if (collision) {
        const resolved = resolveCollision(vehicleState.x, vehicleState.y, vehicleState.vx, vehicleState.vy, collision, 0.3);
        vehicleState.x = resolved.x;
        vehicleState.y = resolved.z;
        vehicleState.vx = resolved.vx;
        vehicleState.vy = resolved.vz;
      }

      // Update car mesh
      carGroup.position.set(vehicleState.x, 0, vehicleState.y);
      carGroup.rotation.y = vehicleState.yaw;

      // Rotate wheels
      const wheelRotation = vehicleState.speedMps * 0.1;
      carGroup.children.forEach((child, idx) => {
        if (idx >= 4 && idx <= 7) child.rotation.x = wheelRotation;
      });

      // Camera follow
      cameraState.fov = computeDynamicFOV(cameraState, vehicleState, dt);
      cameraState.nitrousActive = inp.nitrous;
      cameraState.speedbreakerActive = state.race.speedbreakerActive;

      const { position, lookAt } = updateChaseCamera(cameraState, vehicleState, dt);
      const shake = applyCameraShake(cameraState, vehicleState, dt);
      applyToCamera(ctx.camera, cameraState, position, lookAt, shake);

      // Audio update
      if (audioManager) {
        audioManager.update(vehicleState, false);
      }

      // Traffic AI update
      const playerPos = new THREE.Vector3(vehicleState.x, 0, vehicleState.y);
      traffic.update(dt, playerPos);

      // Spawn more traffic if needed (keep ~5-8 vehicles around player)
      if (traffic.vehicles.length < 5 && Math.random() < 0.01) {
        const pathIdx = Math.floor(Math.random() * traffic.paths.length);
        traffic.spawnVehicle(pathIdx, "gt");
      }

      // Race checkpoint update
      if (raceCheckpoints) {
        raceCheckpoints.update(playerPos, dt);
        if (raceCheckpoints.finished) {
          console.log(`[Race] Finished! Best lap: ${raceCheckpoints.bestLapMs.toFixed(0)}ms`);
        }
      }
    }

    // GPU culling (every frame)
    culling.update(ctx.camera, ctx.scene);

    // HUD update
    if (state.screen === "race") {
      hud.update(vehicleState, state.race);
    }

    // Telemetry
    const meshletStats = meshletTracker.getStats();
    telemetry.update({
      fps: fpsDisplay,
      frameTimeMs: dt * 1000,
      meshlets: meshletStats,
    });

    // Render
    renderFrame(ctx);

    requestAnimationFrame(loop);
  }

  loop();

  // Cleanup
  window.addEventListener("beforeunload", () => {
    saveProgression(state.progression);
    screens.dispose();
    hud.dispose();
    telemetry.dispose();
    input.dispose();
    if (audioManager) audioManager.dispose();
    traffic.dispose();
    culling.dispose();
    ctx.renderer.dispose();
    canvas.remove();
  });

  console.log("[Midnight Racing] Boot complete");
}

main().catch(console.error);
