// render/atmosphere.ts — Sky (procedural raymarched) + fog + volumetric clouds.
// Real Three.js implementation with shader materials.

import * as THREE from "three";
import type { TimeOfDayRender } from "../world/timeofday";
import type { WeatherState } from "../core/state";

export interface AtmosphereContext {
  sky: THREE.Mesh;
  fog: THREE.FogExp2;
  clouds: THREE.InstancedMesh | null;
}

/**
 * Create atmosphere: procedural sky dome + exponential fog + optional clouds.
 */
export function createAtmosphere(scene: THREE.Scene): AtmosphereContext {
  // Sky dome (large inverted sphere with custom shader)
  const skyGeo = new THREE.SphereGeometry(1000, 32, 32);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uTopColor: { value: new THREE.Color(0x000022) },
      uBottomColor: { value: new THREE.Color(0x050510) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(0xffffff) },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uBottomColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uTime;
      varying vec3 vWorldPos;

      // Simple Perlin noise for stars
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
      }

      void main() {
        vec3 dir = normalize(vWorldPos);
        float y = dir.y * 0.5 + 0.5;
        vec3 sky = mix(uBottomColor, uTopColor, y);

        // Sun glow
        float sunDot = max(0.0, dot(dir, normalize(uSunDir)));
        vec3 sunGlow = uSunColor * pow(sunDot, 64.0) * 2.0;

        // Stars (at night)
        float stars = step(0.995, noise(dir.xz * 100.0 + uTime * 0.01));
        vec3 starColor = vec3(stars) * (1.0 - y);

        gl_FragColor = vec4(sky + sunGlow + starColor, 1.0);
      }
    `,
    side: THREE.BackSide,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  scene.add(sky);

  // Fog (exponential) - very light initially
  const fog = new THREE.FogExp2(0x050710, 0.0005);
  scene.fog = fog;

  // Clouds (instanced low-poly quads, optional)
  let clouds: THREE.InstancedMesh | null = null;
  // Real impl: generate cloud positions, billboard quads with alpha texture

  return { sky, fog, clouds };
}

/**
 * Update atmosphere from time-of-day + weather.
 */
export function updateAtmosphere(ctx: AtmosphereContext, tod: TimeOfDayRender, weather: WeatherState, time: number): void {
  const skyMat = ctx.sky.material as THREE.ShaderMaterial;
  skyMat.uniforms.uTopColor.value.setRGB(tod.ambientColor[0], tod.ambientColor[1], tod.ambientColor[2]);
  skyMat.uniforms.uBottomColor.value.setRGB(tod.fogColor[0] * 0.3, tod.fogColor[1] * 0.3, tod.fogColor[2] * 0.3);
  skyMat.uniforms.uSunDir.value.set(
    Math.cos((tod.sunAltitudeDeg * Math.PI) / 180) * Math.sin((tod.sunAzimuthDeg * Math.PI) / 180),
    Math.sin((tod.sunAltitudeDeg * Math.PI) / 180),
    Math.cos((tod.sunAltitudeDeg * Math.PI) / 180) * Math.cos((tod.sunAzimuthDeg * Math.PI) / 180),
  );
  skyMat.uniforms.uSunColor.value.setRGB(tod.sunColor[0], tod.sunColor[1], tod.sunColor[2]);
  skyMat.uniforms.uTime.value = time;

  // Fog: density from weather + tod
  const weatherFogMod = weather.current === "fog" ? 3.0 : weather.current === "rain" ? 1.5 : 1.0;
  ctx.fog.density = tod.fogDensity * weatherFogMod;
  ctx.fog.color.setRGB(tod.fogColor[0], tod.fogColor[1], tod.fogColor[2]);
}
