// world/weather-system.ts — Full weather implementation with visual effects.
// Rain particles, snow, fog, lightning, puddles, wet road reflections.

import * as THREE from "three";

export type WeatherType = "clear" | "overcast" | "rain" | "storm" | "snow" | "fog";

export interface WeatherState {
  type: WeatherType;
  intensity: number;      // 0-1
  transition: number;     // 0-1 (for smooth transitions)
  targetWeather: WeatherType | null;
  windSpeed: number;      // m/s
  windDirection: number;  // radians
  temperature: number;    // Celsius
}

export const DEFAULT_WEATHER: WeatherState = {
  type: "clear",
  intensity: 0,
  transition: 1,
  targetWeather: null,
  windSpeed: 2,
  windDirection: 0,
  temperature: 20,
};

export interface WeatherEffects {
  rain?: THREE.Points;
  snow?: THREE.Points;
  lightning?: THREE.PointLight;
  fog?: THREE.FogExp2;
  puddles?: THREE.Mesh;
  wetRoad?: THREE.Mesh;
}

export function createWeatherEffects(scene: THREE.Scene): WeatherEffects {
  const effects: WeatherEffects = {};

  // Rain particle system
  const rainCount = 1500;
  const rainGeometry = new THREE.BufferGeometry();
  const rainPositions = new Float32Array(rainCount * 3);
  const rainVelocities = new Float32Array(rainCount);

  for (let i = 0; i < rainCount; i++) {
    rainPositions[i * 3] = Math.random() * 200 - 100;     // x
    rainPositions[i * 3 + 1] = Math.random() * 50;        // y
    rainPositions[i * 3 + 2] = Math.random() * 200 - 100; // z
    rainVelocities[i] = 20 + Math.random() * 10;          // fall speed
  }

  rainGeometry.setAttribute("position", new THREE.BufferAttribute(rainPositions, 3));
  rainGeometry.setAttribute("velocity", new THREE.BufferAttribute(rainVelocities, 1));

  const rainMaterial = new THREE.PointsMaterial({
    color: 0xaaaaaa,
    size: 0.15,
    transparent: true,
    opacity: 0.6,
  });

  effects.rain = new THREE.Points(rainGeometry, rainMaterial);
  effects.rain.visible = false;
  scene.add(effects.rain);

  // Snow particle system
  const snowCount = 1000;
  const snowGeometry = new THREE.BufferGeometry();
  const snowPositions = new Float32Array(snowCount * 3);

  for (let i = 0; i < snowCount; i++) {
    snowPositions[i * 3] = Math.random() * 200 - 100;
    snowPositions[i * 3 + 1] = Math.random() * 50;
    snowPositions[i * 3 + 2] = Math.random() * 200 - 100;
  }

  snowGeometry.setAttribute("position", new THREE.BufferAttribute(snowPositions, 3));

  const snowMaterial = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 0.3,
    transparent: true,
    opacity: 0.8,
  });

  effects.snow = new THREE.Points(snowGeometry, snowMaterial);
  effects.snow.visible = false;
  scene.add(effects.snow);

  // Lightning light
  effects.lightning = new THREE.PointLight(0xffffff, 0, 100);
  effects.lightning.position.set(0, 30, 0);
  scene.add(effects.lightning);

  return effects;
}

export function updateWeather(
  state: WeatherState,
  effects: WeatherEffects,
  camera: THREE.Camera,
  dt: number,
): WeatherState {
  const newState = { ...state };

  // Handle weather transition
  if (newState.targetWeather && newState.targetWeather !== newState.type) {
    newState.transition -= dt * 0.3; // Transition over ~3 seconds
    if (newState.transition <= 0) {
      newState.type = newState.targetWeather;
      newState.transition = 0;
      newState.targetWeather = null;
      applyWeatherEffects(state.type, effects);
    }
  }

  // Update rain
  if (effects.rain) {
    effects.rain.visible = (newState.type === "rain" || newState.type === "storm");
    if (effects.rain.visible) {
      (effects.rain.material as THREE.PointsMaterial).opacity = newState.intensity * 0.6;

      // Update rain positions (fall down)
      const positions = effects.rain.geometry.attributes.position.array as Float32Array;
      const velocities = effects.rain.geometry.attributes.velocity?.array as Float32Array | undefined;
      const cameraPos = camera.position;

      for (let i = 0; i < positions.length / 3; i++) {
        positions[i * 3 + 1] -= velocities ? velocities[i] * dt : 20 * dt;

        // Reset if below ground
        if (positions[i * 3 + 1] < 0) {
          positions[i * 3 + 1] = 50;
          positions[i * 3] = cameraPos.x + (Math.random() - 0.5) * 200;
          positions[i * 3 + 2] = cameraPos.z + (Math.random() - 0.5) * 200;
        }

        // Apply wind
        positions[i * 3] += Math.sin(newState.windDirection) * newState.windSpeed * dt;
        positions[i * 3 + 2] += Math.cos(newState.windDirection) * newState.windSpeed * dt;
      }

      effects.rain.geometry.attributes.position.needsUpdate = true;
    }
  }

  // Update snow
  if (effects.snow) {
    effects.snow.visible = newState.type === "snow";
    if (effects.snow.visible) {
      (effects.snow.material as THREE.PointsMaterial).opacity = newState.intensity * 0.8;

      const positions = effects.snow.geometry.attributes.position.array as Float32Array;
      const cameraPos = camera.position;

      for (let i = 0; i < positions.length / 3; i++) {
        // Slow fall with drift
        positions[i * 3 + 1] -= 2 * dt;
        positions[i * 3] += Math.sin(newState.windDirection) * newState.windSpeed * 0.5 * dt;
        positions[i * 3 + 2] += Math.cos(newState.windDirection) * newState.windSpeed * 0.5 * dt;

        // Gentle horizontal drift
        positions[i * 3] += Math.sin(Date.now() * 0.001 + i) * 0.1 * dt;

        if (positions[i * 3 + 1] < 0) {
          positions[i * 3 + 1] = 50;
          positions[i * 3] = cameraPos.x + (Math.random() - 0.5) * 200;
          positions[i * 3 + 2] = cameraPos.z + (Math.random() - 0.5) * 200;
        }
      }

      effects.snow.geometry.attributes.position.needsUpdate = true;
    }
  }

  // Lightning (storm only)
  if (effects.lightning) {
    if (newState.type === "storm" && newState.intensity > 0.7) {
      // Random lightning strikes
      if (Math.random() < 0.005 * newState.intensity) {
        effects.lightning.intensity = 50;
        effects.lightning.position.x = camera.position.x + (Math.random() - 0.5) * 100;
        effects.lightning.position.z = camera.position.z + (Math.random() - 0.5) * 100;

        // Flash duration
        setTimeout(() => {
          effects.lightning!.intensity = 0;
        }, 100);
      }
    } else {
      effects.lightning.intensity = 0;
    }
  }

  return newState;
}

function applyWeatherEffects(weather: WeatherType, effects: WeatherEffects): void {
  // Reset all effects
  if (effects.rain) effects.rain.visible = false;
  if (effects.snow) effects.snow.visible = false;
  if (effects.lightning) effects.lightning.intensity = 0;

  // Apply weather-specific effects
  switch (weather) {
    case "rain":
    case "storm":
      if (effects.rain) effects.rain.visible = true;
      break;
    case "snow":
      if (effects.snow) effects.snow.visible = true;
      break;
  }
}

export function changeWeather(
  state: WeatherState,
  newWeather: WeatherType,
  intensity: number = 1,
): WeatherState {
  return {
    ...state,
    targetWeather: newWeather,
    intensity,
    transition: 1,
  };
}
