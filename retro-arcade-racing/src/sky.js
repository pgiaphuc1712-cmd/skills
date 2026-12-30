// Sky dome: atmospheric scattering gradient + sun disc/Mie glow and a real
// ray-marched volumetric cloud slab (10-16 steps between two cloud planes,
// density from a procedural fBm texture, one sun-facing sample per step for
// silver lining). Also builds the PMREM environment used for image-based
// lighting, and the sun/hemisphere lights with a player-following cascade.
import * as THREE from 'three';
import { makeNoiseTexture, canvasTexture } from './util.js';

export const SUN_DIR = new THREE.Vector3(-0.58, 0.46, -0.40).normalize();

const VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir;
uniform vec3 uCamPos;
uniform float uTime;
uniform int uSteps;
uniform sampler2D uNoise;

vec3 skyGradient(vec3 d) {
  float h = clamp(d.y, -1.0, 1.0);
  vec3 zenith  = vec3(0.10, 0.34, 0.82);
  vec3 mid     = vec3(0.30, 0.58, 0.96);
  vec3 horizon = vec3(0.98, 0.86, 0.64);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
  col = mix(col, zenith, smoothstep(0.18, 0.75, h));
  // below horizon: warm sea haze
  col = mix(col, vec3(0.55, 0.62, 0.66), smoothstep(0.0, -0.25, h));
  float sunAmt = max(dot(d, uSunDir), 0.0);
  col += vec3(1.0, 0.82, 0.55) * pow(sunAmt, 6.0) * 0.22;          // wide Mie glow
  col += vec3(1.0, 0.88, 0.62) * pow(sunAmt, 90.0) * 0.55;         // inner glow
  col += vec3(1.4, 1.25, 1.0) * smoothstep(0.9993, 0.99975, sunAmt) * 6.0; // disc
  return col;
}

float cloudDensity(vec2 uv, float hf) {
  vec4 n = texture2D(uNoise, uv);
  vec4 n2 = texture2D(uNoise, uv * 2.7 + vec2(0.37, 0.71));
  float base = mix(n.r, n.g, hf * 0.7) * 0.75 + n2.r * 0.35;
  float edge = smoothstep(0.0, 0.18, hf) * smoothstep(1.0, 0.62, hf);
  return smoothstep(0.52, 0.78, base) * edge;
}

vec3 rayClouds(vec3 ro, vec3 rd) {
  // Returns premultiplied-ish cloud color contribution + coverage in alpha-out channel trick:
  // we return vec4(rgb * coverage, coverage)
  if (rd.y < 0.015) return vec4(0.0);
  float y0 = 150.0, y1 = 340.0;
  float t0 = (y0 - ro.y) / rd.y;
  float t1 = (y1 - ro.y) / rd.y;
  if (t1 < 0.0) return vec4(0.0);
  t0 = max(t0, 0.0);
  float dt = (t1 - t0) / float(max(uSteps, 1));
  vec2 wind = vec2(uTime * 0.0016, uTime * 0.0006);
  float trans = 1.0;
  vec3 acc = vec3(0.0);
  float cov = 0.0;
  for (int i = 0; i < 16; i++) {
    if (i >= uSteps) break;
    float fi = (float(i) + 0.5) / float(max(uSteps, 1));
    vec3 p = ro + rd * (t0 + dt * (float(i) + 0.5));
    vec2 uv = p.xz * 0.0011 + wind + vec2(fi * 0.05, fi * 0.031);
    float dens = cloudDensity(uv, fi);
    if (dens > 0.003) {
      vec3 ps = p + uSunDir * 26.0;
      float densSun = cloudDensity(ps.xz * 0.0011 + wind + vec2(fi * 0.05, fi * 0.031), fi);
      float light = clamp(0.42 + (densSun - dens) * 2.6 + fi * 0.25, 0.0, 1.15);
      float a = clamp(dens * dt * 0.055, 0.0, 0.6) * trans;
      vec3 ccol = mix(vec3(0.62, 0.68, 0.78), vec3(1.08, 1.02, 0.94), light);
      acc += ccol * a;
      cov += a;
      trans *= 1.0 - a;
      if (trans < 0.02) break;
    }
  }
  return vec4(acc, cov);
}

void main() {
  vec3 d = normalize(vDir);
  vec3 col = skyGradient(d);
  vec4 cloud = rayClouds(uCamPos, d);
  col = col * (1.0 - cloud.a * 0.92) + cloud.rgb;
  gl_FragColor = vec4(col, 1.0);
}`;

export function createSky(renderer) {
  const noiseData = makeNoiseTexture(256, 11);
  const noiseTex = new THREE.DataTexture(noiseData, 256, 256, THREE.RGBAFormat);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.magFilter = THREE.LinearMipmapLinearFilter;
  noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
  noiseTex.generateMipmaps = true;
  noiseTex.needsUpdate = true;

  const uniforms = {
    uSunDir: { value: SUN_DIR.clone() },
    uCamPos: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uSteps: { value: 12 },
    uNoise: { value: noiseTex },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3600, 40, 20), mat);
  dome.frustumCulled = false;
  dome.renderOrder = -10;

  // --- IBL: bake the sky into a PMREM environment (path-traced-style soft reflections)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envDome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), mat);
  envScene.add(envDome);
  const envRT = pmrem.fromScene(envScene, 0.045, 1, 500);
  const environment = envRT.texture;

  // --- Sun (key light) + hemisphere fill
  const sun = new THREE.DirectionalLight(0xffe2b0, 2.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -62; sc.right = 62; sc.top = 62; sc.bottom = -62; sc.near = 10; sc.far = 340;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.35;
  const hemi = new THREE.HemisphereLight(0xbdd8ff, 0x9a7f58, 0.5);

  let elapsed = 0;
  return {
    dome, sun, hemi, environment, uniforms, sunDir: SUN_DIR,
    setCloudSteps(n) { uniforms.uSteps.value = n; },
    update(dt, camPos, focusPos) {
      elapsed += dt;
      uniforms.uTime.value = elapsed;
      uniforms.uCamPos.value.copy(camPos);
      dome.position.set(camPos.x, 0, camPos.z);
      // Cascade-style follow shadow: frustum snapped to texel grid around focus
      const s = SUN_DIR;
      const fx = Math.round(focusPos.x / 2) * 2, fz = Math.round(focusPos.z / 2) * 2;
      sun.position.set(fx + s.x * 150, focusPos.y + s.y * 150 + 30, fz + s.z * 150);
      sun.target.position.set(fx, focusPos.y, fz);
      sun.target.updateMatrixWorld();
    },
    dispose() { pmrem.dispose(); envRT.dispose(); },
  };
}

// Soft additive light-shaft texture (volumetric-feel god-ray cards).
export function shaftTexture() {
  return canvasTexture(128, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,240,200,0.85)');
    g.addColorStop(0.6, 'rgba(255,240,200,0.28)');
    g.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const side = ctx.createLinearGradient(0, 0, w, 0);
    side.addColorStop(0, 'rgba(0,0,0,1)');
    side.addColorStop(0.5, 'rgba(0,0,0,0)');
    side.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = side; ctx.fillRect(0, 0, w, h);
  }, { srgb: false });
}
