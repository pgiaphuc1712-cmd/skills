import * as THREE from 'three';
import { U } from './shared.js';

// Atmospheric sky: analytic Rayleigh/Mie-style gradient, sun/moon discs, procedural stars,
// and raymarched volumetric cloud slab sampled from a 3D FBM/Worley volume.
const vert = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }`;
const frag = /* glsl */`
  precision highp float; precision highp sampler3D;
  varying vec3 vDir;
  uniform vec3 uSunDir; uniform vec3 uMoonDir; uniform vec3 uSunCol;
  uniform float uDay; uniform float uCover; uniform float uFlash; uniform float uTime;
  uniform float uCity; uniform float uStars; uniform vec3 uCamPos; uniform float uWind;
  uniform sampler3D uNoise; uniform int uSteps; uniform float uHaze;
  uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uNightZen; uniform vec3 uNightHor;
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  void main() {
    vec3 d = normalize(vDir);
    float up = clamp(d.y, -0.2, 1.0);
    float day = uDay;
    // sky gradient (day and night palettes blended by sun elevation)
    vec3 dayS = mix(uHor, uZen, pow(clamp(up, 0.0, 1.0), 0.45));
    vec3 nightS = mix(uNightHor, uNightZen, pow(clamp(up, 0.0, 1.0), 0.4));
    vec3 sky = mix(nightS, dayS, day);
    // forward scattering around the sun + warm horizon glow at dusk/dawn
    float sunAmt = max(dot(d, uSunDir), 0.0);
    sky += uSunCol * (pow(sunAmt, 6.0) * 0.45 + pow(sunAmt, 64.0) * 0.8) * (0.4 + 0.6 * day);
    float horizon = pow(1.0 - clamp(up, 0.0, 1.0), 5.0);
    sky += vec3(1.0, 0.45, 0.14) * horizon * uCity * 0.22;    // sodium-lit haze from the city
    sky += vec3(0.1, 0.35, 0.8) * horizon * 0.05 * (1.0 - day);
    // sun disc
    float disc = smoothstep(0.99955, 0.99985, sunAmt);
    sky += uSunCol * disc * 30.0 * day;
    // moon disc + halo
    float moonAmt = max(dot(d, uMoonDir), 0.0);
    float moonDisc = smoothstep(0.9990, 0.9994, moonAmt);
    sky += vec3(0.75, 0.82, 1.0) * (moonDisc * 3.0 + pow(moonAmt, 180.0) * 0.5) * (1.0 - day) * step(0.0, uMoonDir.y);
    // stars (cell hash on the sky sphere)
    vec3 sp = d * 220.0;
    float s = hash(floor(sp));
    float star = step(0.9965, s) * smoothstep(0.0, 0.25, up) * (0.6 + 0.4 * sin(uTime * 2.0 + s * 90.0));
    sky += vec3(0.85, 0.9, 1.0) * star * uStars * (1.0 - day * 0.95) * 0.9;
    // volumetric clouds: raymarch a slab between 700 m and 1500 m
    vec4 cloud = vec4(0.0);
    if (up > 0.01) {
      float t0 = (700.0 - uCamPos.y) / up, t1 = (1500.0 - uCamPos.y) / up;
      float dt = (t1 - t0) / float(uSteps);
      float T = 1.0; vec3 acc = vec3(0.0);
      vec2 wind = vec2(uTime * 6.0 * uWind * 0.01, uTime * 2.0 * uWind * 0.01);
      for (int i = 0; i < 64; i++) {
        if (i >= uSteps) break;
        float t = t0 + (float(i) + 0.5) * dt;
        vec3 p = uCamPos + d * t;
        vec3 q = vec3(p.xz * 0.00018 + wind, p.y * 0.00035);
        float base = texture(uNoise, fract(q)).r;
        float detail = texture(uNoise, fract(q * 3.7 + 0.37)).r;
        float dens = base * 0.75 + detail * 0.25;
        float c = smoothstep(1.0 - uCover * 0.85, 1.0 - uCover * 0.85 + 0.3, dens);
        c *= smoothstep(700.0, 820.0, p.y) * (1.0 - smoothstep(1300.0, 1500.0, p.y));
        float absorb = c * 0.11 * dt * 0.5;
        // cheap self-shadow toward the sun: brighter tops, darker bellies
        float lit = clamp(0.55 + 0.45 * uSunDir.y * day + 0.2, 0.0, 1.0);
        vec3 cc = mix(vec3(0.07, 0.08, 0.11) + uCity * vec3(0.9, 0.42, 0.14) * 0.18 * (1.0 - day), uSunCol * 0.95, day) * lit;
        cc += vec3(0.8, 0.9, 1.0) * uFlash * 2.5;
        acc += T * c * cc * dt * 0.35;
        T *= exp(-absorb * 4.0);
        if (T < 0.02) break;
      }
      cloud = vec4(acc, 1.0 - T);
    }
    sky = mix(sky, cloud.rgb / max(cloud.a, 1e-3), cloud.a);
    sky += vec3(0.7, 0.8, 1.0) * uFlash * (0.25 + 0.35 * (1.0 - up));
    // subtle horizon haze (height fog colour)
    sky = mix(sky, uHor * (0.5 + 0.5 * day) + uNightHor * (1.0 - day), uHaze * horizon * 0.5);
    gl_FragColor = vec4(sky, 1.0);
  }`;

export function createSky(noiseTex) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, side: THREE.BackSide, depthWrite: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
      uSunCol: { value: new THREE.Color(1, 0.95, 0.85) }, uDay: { value: 1 }, uCover: { value: 0.5 },
      uFlash: { value: 0 }, uTime: U.uTime, uCity: { value: 1 }, uStars: { value: 1 }, uCamPos: { value: new THREE.Vector3() },
      uWind: { value: 2 }, uNoise: { value: noiseTex }, uSteps: { value: 16 }, uHaze: { value: 0.5 },
      uZen: { value: new THREE.Color(0.1, 0.22, 0.45) }, uHor: { value: new THREE.Color(0.55, 0.72, 0.9) },
      uNightZen: { value: new THREE.Color(0.008, 0.012, 0.03) }, uNightHor: { value: new THREE.Color(0.05, 0.05, 0.08) },
    },
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return { mesh, mat };
}
