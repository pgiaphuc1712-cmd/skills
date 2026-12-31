// tests/camera.test.ts — Unit tests for camera system (FOV, chase cam, shake).

import { describe, it, expect } from "vitest";
import {
  createCameraState,
  computeDynamicFOV,
  computeSpeedFactor,
  applyCarPreset,
  cycleCameraMode,
} from "../src/render/camera";
import { createInitialVehicleState } from "../src/physics/vehicle";

describe("Camera system", () => {
  describe("Dynamic FOV", () => {
    it("FOV at 0 km/h = fovMin", () => {
      const state = createCameraState();
      const vehicle = createInitialVehicleState();
      vehicle.speedMps = 0;
      const fov = computeDynamicFOV(state, vehicle, 0.016);
      expect(fov).toBeCloseTo(state.config.fovMin, 0);
    });

    it("FOV at reference speed approaches fovMax after settling", () => {
      const state = createCameraState();
      const vehicle = createInitialVehicleState();
      vehicle.speedMps = state.config.referenceSpeed; // 200 km/h
      // Run multiple frames to let smoothing settle
      let fov = state.fov;
      for (let i = 0; i < 60; i++) {
        fov = computeDynamicFOV({ ...state, fov }, vehicle, 0.016);
      }
      // Should be close to fovMax after settling
      expect(fov).toBeGreaterThan(state.config.fovMin + (state.config.fovMax - state.config.fovMin) * 0.8);
    });

    it("FOV increases with speed", () => {
      const state = createCameraState();
      const vehicle = createInitialVehicleState();

      vehicle.speedMps = 10;
      const fov1 = computeDynamicFOV(state, vehicle, 0.016);

      vehicle.speedMps = 40;
      const fov2 = computeDynamicFOV(state, vehicle, 0.016);

      expect(fov2).toBeGreaterThan(fov1);
    });

    it("Nitrous adds FOV kick", () => {
      const state = createCameraState();
      state.nitrousActive = true;
      const vehicle = createInitialVehicleState();
      vehicle.speedMps = 30;
      const fovWithNitrous = computeDynamicFOV(state, vehicle, 0.016);

      state.nitrousActive = false;
      const fovWithout = computeDynamicFOV(state, vehicle, 0.016);

      expect(fovWithNitrous).toBeGreaterThan(fovWithout);
    });

    it("Speedbreaker narrows FOV", () => {
      const state = createCameraState();
      state.speedbreakerActive = true;
      const vehicle = createInitialVehicleState();
      vehicle.speedMps = 30;
      const fovWithSB = computeDynamicFOV(state, vehicle, 0.016);

      state.speedbreakerActive = false;
      const fovWithout = computeDynamicFOV(state, vehicle, 0.016);

      expect(fovWithSB).toBeLessThan(fovWithout);
    });
  });

  describe("Car presets", () => {
    it("Hypercar preset widens FOV", () => {
      const state = createCameraState();
      const preset = applyCarPreset(state, "hypercar");
      expect(preset.config.fovMax).toBeGreaterThan(state.config.fovMax);
    });

    it("GT preset narrows FOV", () => {
      const state = createCameraState();
      const preset = applyCarPreset(state, "gt");
      expect(preset.config.fovMin).toBeLessThan(state.config.fovMin);
    });

    it("Unknown class returns unchanged", () => {
      const state = createCameraState();
      const preset = applyCarPreset(state, "unknown");
      expect(preset.config.fovMin).toBe(state.config.fovMin);
    });
  });

  describe("Camera modes", () => {
    it("Cycle through all modes", () => {
      let state = createCameraState();
      expect(state.mode).toBe("chase");

      state = cycleCameraMode(state);
      expect(state.mode).toBe("hood");

      state = cycleCameraMode(state);
      expect(state.mode).toBe("cockpit");

      state = cycleCameraMode(state);
      expect(state.mode).toBe("top");

      state = cycleCameraMode(state);
      expect(state.mode).toBe("photo");

      state = cycleCameraMode(state);
      expect(state.mode).toBe("chase"); // wraps
    });
  });

  describe("Speed factor", () => {
    it("0 m/s = 0", () => {
      const state = createCameraState();
      expect(computeSpeedFactor(0, state.config)).toBe(0);
    });

    it("Reference speed = 1", () => {
      const state = createCameraState();
      expect(computeSpeedFactor(state.config.referenceSpeed, state.config)).toBe(1);
    });

    it("Clamped to 1 above reference", () => {
      const state = createCameraState();
      expect(computeSpeedFactor(state.config.referenceSpeed * 2, state.config)).toBe(1);
    });
  });
});
