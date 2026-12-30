// Global uniform block shared by every custom material (time, weather, time-of-day, quality hooks).
import * as THREE from 'three';
export const U = {
  uTime: { value: 0 },
  uWet: { value: 0 },            // 0..1 road wetness (rain / storm)
  uSnow: { value: 0 },           // 0..1 snow cover
  uWindowLevel: { value: 0.5 },  // how many office windows are lit (time of day)
  uNeon: { value: 1 },           // neon brightness multiplier
  uStreet: { value: 1 },         // street-lamp multiplier
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uFogCol: { value: new THREE.Color(0.05, 0.07, 0.12) },
  uCamPos: { value: new THREE.Vector3() },
};
export const pomLib = /* glsl */`
uniform sampler2D pomMap;
uniform float pomScale;
uniform float pomSteps;
vec2 pomOffset(vec2 uv, vec3 viewPos) {
  vec3 dp1 = dFdx(-viewPos), dp2 = dFdy(-viewPos);
  vec2 duv1 = dFdx(uv), duv2 = dFdy(uv);
  vec3 N = normalize(cross(dFdx(viewPos), dFdy(viewPos)));
  vec3 dp2p = cross(N, dp2), dp1p = cross(dp1, N);
  vec3 T = dp2p * duv1.x + dp1p * duv2.x;
  vec3 B = dp2p * duv1.y + dp1p * duv2.y;
  float invmax = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
  mat3 TBN = mat3(T * invmax, B * invmax, N);
  vec3 V = normalize(transpose(TBN) * normalize(viewPos));   // tangent-space direction toward the eye
  if (V.z < 0.05) return uv;
  float steps = pomSteps;
  vec2 P = V.xy / V.z * pomScale;
  float layer = 1.0 / steps, cur = 0.0;
  vec2 d = P / steps;
  vec2 cuv = uv;
  float h = textureLod(pomMap, cuv, 0.0).r;
  for (int i = 0; i < 40; i++) {
    if (float(i) >= steps || cur >= h) break;
    cuv -= d;
    h = textureLod(pomMap, cuv, 0.0).r;
    cur += layer;
  }
  // linear interpolation between last two samples
  vec2 prev = cuv + d;
  float hp = textureLod(pomMap, prev, 0.0).r - (cur - layer);
  float hc = h - cur;
  float w = hp / (hp - hc + 1e-5);
  return mix(cuv, prev, clamp(w, 0.0, 1.0));
}
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`;

// Patches a MeshStandardMaterial so its map is sampled with parallax occlusion mapping.
export function injectPOM(material, heightTex, scale = 0.04, steps = 12) {
  const uniforms = { pomMap: { value: heightTex }, pomScale: { value: scale }, pomSteps: { value: steps } };
  material.userData.pom = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + pomLib)
      .replace('#include <map_fragment>', /* glsl */`
#ifdef USE_MAP
  vec2 pomUv = pomOffset(vMapUv, vViewPosition);
  vec4 sampledDiffuseColor = texture2D(map, pomUv);
  diffuseColor *= sampledDiffuseColor;
#endif`)
      ;
  };
  material.customProgramCacheKey = () => 'pom';
  return material;
}

// Adds real-time ripple-simulation normals (ping-pong wave buffer) and wetness-driven roughness.
export function injectRipple(material, rippleTex, centerRef, sizeM) {
  const uniforms = { tRipple: { value: rippleTex }, rippleCenter: { value: centerRef }, rippleSize: { value: sizeM }, rippleAmp: { value: 0.9 } };
  material.userData.ripple = uniforms;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader) => {
    if (prev) prev(shader);
    Object.assign(shader.uniforms, uniforms, { uWet: U.uWet, uSnow: U.uSnow });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRWP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n vRWP = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vRWP;
uniform sampler2D tRipple; uniform vec2 rippleCenter; uniform float rippleSize; uniform float rippleAmp;
uniform float uWet; uniform float uSnow;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec2 rUv = (vRWP - rippleCenter) / rippleSize + 0.5;
  float e = 1.0 / 256.0;
  float hx = texture2D(tRipple, rUv + vec2(e, 0.0)).r - texture2D(tRipple, rUv - vec2(e, 0.0)).r;
  float hz = texture2D(tRipple, rUv + vec2(0.0, e)).r - texture2D(tRipple, rUv - vec2(0.0, e)).r;
  vec3 rN = vec3(-hx * rippleAmp, 0.0, -hz * rippleAmp);
  float inside = step(0.0, rUv.x) * step(rUv.x, 1.0) * step(0.0, rUv.y) * step(rUv.y, 1.0);
  normal = normalize(normal + mat3(viewMatrix) * rN * uWet * inside);
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.06, uWet * 0.85);
roughnessFactor = mix(roughnessFactor, 0.85, uSnow * 0.5);`);
  };
  material.customProgramCacheKey = () => 'ripple' + (material.userData.pom ? 'pom' : '');
  return material;
}

// Building facade: procedural window grid, lit-window population, emissive shopfronts (no textures per instance).
export function makeBuildingMaterial(facadeTex) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.1 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uWindowLevel: U.uWindowLevel, uNeon: U.uNeon, facadeTex: { value: facadeTex } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 aDims; attribute float aSeed;
varying vec3 vDims; varying float vSeed; varying vec3 vLocN; varying vec3 vLocP;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vDims = aDims; vSeed = aSeed; vLocN = normal; vLocP = position;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vDims; varying float vSeed; varying vec3 vLocN; varying vec3 vLocP;
uniform float uWindowLevel; uniform float uNeon; uniform sampler2D facadeTex;
float hh(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 fs = abs(vLocN.x) > 0.5 ? vec2(vDims.y, vDims.z) : vec2(vDims.x, vDims.z);
  vec2 fuv = vLocP.xz * 0.0 + (abs(vLocN.x) > 0.5 ? vec2(vLocP.z + 0.5, vLocP.y + 0.5) : vec2(vLocP.x + 0.5, vLocP.y + 0.5));
  vec2 cell = vec2(3.4, 3.8);
  vec2 cc = fuv * fs;
  vec2 gi = floor(cc / cell);
  vec2 lf = fract(cc / cell);
  float win = step(0.22, lf.x) * step(lf.x, 0.78) * step(0.28, lf.y) * step(lf.y, 0.82);
  float r = hh(gi + vSeed * 17.0);
  float lit = step(1.0 - 0.55 * uWindowLevel, r);
  float pick = hh(gi * 1.7 + vSeed);
  vec3 pal = pick < 0.35 ? vec3(1.0, 0.66, 0.30) : pick < 0.6 ? vec3(0.35, 0.95, 1.0) : pick < 0.8 ? vec3(1.0, 0.28, 0.82) : vec3(0.82, 0.9, 1.0);
  float ground = step(cc.y, 4.2);
  vec3 shop = mix(vec3(1.0, 0.7, 0.35), vec3(0.4, 1.0, 1.0), hh(gi + 3.1));
  vec2 tiled = fuv * fs / 14.0;
  vec3 tex = texture2D(facadeTex, tiled).rgb * 1.8;
  diffuseColor.rgb *= mix(vec3(0.9), tex, 0.55);
  diffuseColor.rgb *= 0.85 + 0.25 * hh(floor(cc * 0.5));
  emissiveWin = (win * lit * pal * 1.6 + ground * shop * 0.65) * uNeon;
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += emissiveWin;`)
      .replace('void main() {', 'void main() {\n  vec3 emissiveWin = vec3(0.0);');
  };
  m.customProgramCacheKey = () => 'bldg';
  return m;
}

// Leaf card with translucency (light passing through leaves) and alpha cut-out.
export function makeLeafMaterial(leafTex) {
  const m = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uSunDir: U.uSunDir, uSunCol: U.uSunCol, uWet: U.uWet });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunDir; uniform vec3 uSunCol;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  // Leaf translucency: sun transmitted through thin leaf tissue, view-dependent back-lighting
  vec3 Lw = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
  float back = pow(clamp(dot(-normalize(vViewPosition), -Lw), 0.0, 1.0), 4.0);
  float trans = clamp(dot(-normal, Lw), 0.0, 1.0);
  vec3 tint = vec3(0.45, 1.0, 0.25) * diffuseColor.rgb;
  reflectedLight.indirectDiffuse += tint * uSunCol * (0.35 * trans + 0.9 * back) * 0.55;
}`);
  };
  m.customProgramCacheKey = () => 'leaf';
  return m;
}

// Gerstner-style wave shader for canyon river (vertex displacement + analytic normal).
export function makeWaterMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x0b2a3e, roughness: 0.08, metalness: 0.0, transparent: true, opacity: 0.92 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: U.uTime });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTime;
float wave(vec2 p, float t) {
  float h = 0.0;
  h += 0.05 * sin(dot(p, normalize(vec2(1.0, 0.3))) * 0.9 + t * 1.6);
  h += 0.03 * sin(dot(p, normalize(vec2(-0.4, 1.0))) * 1.7 + t * 2.3);
  h += 0.015 * sin(dot(p, normalize(vec2(0.8, -0.6))) * 4.1 - t * 3.5);
  return h;
}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
{
  vec2 wp = (modelMatrix * vec4(position, 1.0)).xz;
  float e = 0.25;
  float h0 = wave(wp, uTime);
  float dx = (wave(wp + vec2(e, 0.0), uTime) - h0) / e;
  float dz = (wave(wp + vec2(0.0, e), uTime) - h0) / e;
  objectNormal = normalize(vec3(-dx, 1.0, -dz));
}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec2 wp = (modelMatrix * vec4(position, 1.0)).xz;
  transformed.y += wave(wp, uTime) * 2.0;
}`);
  };
  m.customProgramCacheKey = () => 'water';
  return m;
}

// Additive emissive shader for light walls, street-lamp glows and neon-lit billboards.
export function makeGlowMaterial({ billboard = false, vertical = false, opacity = 1 } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: U.uTime, uOpacity: { value: opacity }, uNeon: U.uNeon, uStreet: U.uStreet, uBeam: { value: vertical ? 1 : 0 } },
    vertexShader: /* glsl */`
      uniform float uTime; varying vec2 vUv; varying vec3 vCol;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vCol = instanceColor;
        #else
          vCol = vec3(1.0);
        #endif
        mat4 im = modelMatrix;
        #ifdef USE_INSTANCING
          im = modelMatrix * instanceMatrix;
        #endif
        vec3 centre = (im * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        ${billboard ? `
        vec4 mv = viewMatrix * vec4(centre, 1.0);
        vec2 sz = vec2(length(im[0].xyz), length(im[1].xyz)) * (position.xy);
        mv.xy += sz;
        gl_Position = projectionMatrix * mv;` : `
        gl_Position = projectionMatrix * viewMatrix * im * vec4(position, 1.0);`}
      }`,
    fragmentShader: /* glsl */`
      uniform float uOpacity; uniform float uNeon; uniform float uStreet; uniform float uBeam;
      uniform float uTime; varying vec2 vUv; varying vec3 vCol;
      void main() {
        ${billboard ? `
        vec2 q = vUv * 2.0 - 1.0;
        float d = length(q);
        float a = exp(-d * d * 6.0) * (1.0 - smoothstep(0.85, 1.0, d));
        gl_FragColor = vec4(vCol * a * uOpacity * uStreet * 1.4, 1.0);` : `
        float fade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
        float core = exp(-pow((vUv.x - 0.5) * 9.0, 2.0));
        float flick = 0.92 + 0.08 * sin(uTime * 17.0 + vUv.y * 40.0);
        gl_FragColor = vec4(vCol * (core * 2.4 + 0.25) * fade * uOpacity * uNeon * flick, 1.0);`}
        #include <colorspace_fragment>
      }`,
  });
}

// Volumetric smoke: each puff is a box volume raymarched through a 3D noise texture.
export function makeSmokeMaterial(noiseTex) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: U.uTime, uNoise: { value: noiseTex }, uCam: { value: new THREE.Vector3() }, uSunDir: U.uSunDir, uSunCol: U.uSunCol },
    vertexShader: /* glsl */`
      attribute vec3 aCentre; attribute vec3 aHalf; attribute float aAlpha; attribute float aSeed;
      varying vec3 vW; varying vec3 vC; varying vec3 vH; varying float vA; varying float vS;
      void main() {
        vec3 w = aCentre + position * aHalf * 2.0;
        vW = w; vC = aCentre; vH = aHalf; vA = aAlpha; vS = aSeed;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */`
      precision highp float; precision highp sampler3D;
      uniform sampler3D uNoise; uniform float uTime; uniform vec3 uCam; uniform vec3 uSunDir; uniform vec3 uSunCol;
      varying vec3 vW; varying vec3 vC; varying vec3 vH; varying float vA; varying float vS;
      vec2 boxHit(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax) {
        vec3 inv = 1.0 / rd;
        vec3 t0 = (bmin - ro) * inv, t1 = (bmax - ro) * inv;
        vec3 tmin = min(t0, t1), tmax = max(t0, t1);
        float a = max(max(tmin.x, tmin.y), tmin.z);
        float b = min(min(tmax.x, tmax.y), tmax.z);
        return vec2(a, b);
      }
      void main() {
        vec3 ro = uCam; vec3 rd = normalize(vW - uCam);
        vec2 tb = boxHit(ro, rd, vC - vH, vC + vH);
        float t0 = max(tb.x, 0.0), t1 = tb.y;
        if (t1 <= t0) discard;
        float dt = (t1 - t0) / 14.0;
        float T = 1.0; vec3 col = vec3(0.0);
        for (int i = 0; i < 14; i++) {
          vec3 p = ro + rd * (t0 + (float(i) + 0.5) * dt);
          vec3 q = (p - vC) / vH * 0.5 + 0.5;
          q += vec3(uTime * 0.02 + vS, 0.0, uTime * 0.035);
          float d = texture(uNoise, fract(q)).r;
          float edge = 1.0 - pow(abs(length((p - vC) / vH) - 0.5) * 2.0, 2.0);
          float dens = smoothstep(0.42, 0.85, d) * clamp(edge, 0.0, 1.0) * vA;
          float light = clamp(0.5 + 0.5 * dot(normalize(uSunDir), vec3(0.0, 1.0, 0.0)), 0.25, 1.0);
          col += T * dens * dt * (vec3(0.42, 0.44, 0.5) * light + uSunCol * 0.08);
          T *= exp(-dens * dt * 3.0);
        }
        float a = 1.0 - T;
        if (a < 0.003) discard;
        gl_FragColor = vec4(col, a);
      }`,
  });
}
