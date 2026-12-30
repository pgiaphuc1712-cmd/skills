// Actual weather simulation (GPU-driven precipitation + state machine).
//  * RAIN: LineSegments streaks, wrapped in the vertex shader around the
//    camera every frame (zero CPU per-particle work, GPU instancing style).
//  * SNOW: Points that drift, sway and fall, same GPU wrap.
//  * STORM: rain + random lightning strikes (sky flash, delayed thunder).
//  * FOG: exponential fog that rolls in with dense haze.
//  * Wetness drives road roughness / clearcoat; snow whitens the road.
import * as THREE from 'three';
import { clamp01, lerp, softSpriteTexture } from './util.js';

export const WEATHER = {
  clear: { label: 'CLEAR', rain: 0, snow: 0, cover: 0.32, fog: 0.00011, storm: 0, wet: 0 },
  rain:  { label: 'RAIN', rain: 0.85, snow: 0, cover: 0.82, fog: 0.00045, storm: 0, wet: 1 },
  storm: { label: 'STORM + THUNDER', rain: 1, snow: 0, cover: 0.95, fog: 0.0007, storm: 1, wet: 1 },
  snow:  { label: 'SNOW', rain: 0, snow: 0.9, cover: 0.9, fog: 0.00075, storm: 0, wet: 0.3 },
  fog:   { label: 'FOG', rain: 0, snow: 0, cover: 0.5, fog: 0.0028, storm: 0, wet: 0.45 },
};

const BOX = new THREE.Vector3(160, 46, 160);
const N_RAIN = 9000, N_SNOW = 5000;

const rainVert = /* glsl */`
attribute vec3 aSeed;
attribute float aEnd;
uniform float uTime, uSpeed, uLen, uIntensity;
uniform vec3 uCam, uBox;
varying float vA;
void main() {
  float fall = uSpeed * (0.85 + 0.3 * aSeed.z);
  vec3 p = aSeed * uBox;
  p.y = mod(aSeed.y * uBox.y - uTime * fall, uBox.y);
  vec3 w = uCam + vec3(p.x - uBox.x * 0.5, p.y - 2.0, p.z - uBox.z * 0.5);
  w.xz += vec2(-0.25, 0.1) * (p.y * 0.0);      // slight constant lean
  w.y += aEnd * uLen;                         // streak top
  vec4 mv = viewMatrix * vec4(w, 1.0);
  float d = length(mv.xyz);
  float visible = step(aSeed.x, uIntensity) * step(5.0, d) * step(0.5, aSeed.y);
  vA = visible * clamp(1.0 - d / (uBox.x * 0.5), 0.0, 1.0) * (0.55 + 0.45 * aEnd);
  gl_Position = projectionMatrix * mv;
  if (visible < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const rainFrag = /* glsl */`
uniform vec3 uColor;
uniform float uOpacity;
varying float vA;
void main() { gl_FragColor = vec4(uColor, vA * uOpacity); }`;

const snowVert = /* glsl */`
attribute vec3 aSeed;
uniform float uTime, uSpeed, uScale, uIntensity;
uniform vec3 uCam, uBox;
varying float vA;
void main() {
  vec3 p = aSeed * uBox;
  p.y = mod(aSeed.y * uBox.y - uTime * uSpeed * (0.45 + 0.5 * aSeed.z), uBox.y);
  p.x += sin(uTime * (0.8 + aSeed.z) + aSeed.x * 30.0) * 1.6;
  p.z += cos(uTime * (0.6 + aSeed.x) + aSeed.z * 20.0) * 1.2;
  vec3 w = uCam + vec3(p.x - uBox.x * 0.5, p.y - 2.0, p.z - uBox.z * 0.5);
  vec4 mv = viewMatrix * vec4(w, 1.0);
  float d = -mv.z;
  float visible = step(aSeed.z, uIntensity) * step(0.6, d);
  vA = visible * clamp(1.0 - d / (uBox.x * 0.5), 0.0, 1.0);
  gl_PointSize = visible * (0.9 + aSeed.x * 1.6) * uScale / max(d, 0.1);
  gl_Position = projectionMatrix * mv;
}`;
const snowFrag = /* glsl */`
uniform sampler2D uTex;
varying float vA;
void main() {
  vec4 t = texture2D(uTex, gl_PointCoord);
  gl_FragColor = vec4(vec3(0.95, 0.97, 1.0), t.a * vA);
}`;

export class Weather {
  constructor(scene, audio) {
    this.scene = scene;
    this.audio = audio;
    this.type = 'clear';
    this.cur = { rain: 0, snow: 0, cover: 0.32, fog: 0.0001, storm: 0, wet: 0 };
    this.flash = 0;
    this.strikeT = 6;
    this.time = 0;

    const rnd = (() => { let s = 1234567; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
    const seeds = new Float32Array(N_RAIN * 2 * 3);
    const ends = new Float32Array(N_RAIN * 2);
    for (let i = 0; i < N_RAIN; i++) {
      const a = rnd(), b = rnd(), c = rnd();
      for (let k = 0; k < 2; k++) {
        const j = (i * 2 + k);
        seeds[j * 3] = a; seeds[j * 3 + 1] = b; seeds[j * 3 + 2] = c;
        ends[j] = k;
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N_RAIN * 2 * 3), 3));
    rg.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    rg.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1));
    this.rainU = {
      uTime: { value: 0 }, uSpeed: { value: 62 }, uLen: { value: 2.2 }, uIntensity: { value: 0 },
      uCam: { value: new THREE.Vector3() }, uBox: { value: BOX }, uColor: { value: new THREE.Color(0.7, 0.8, 0.95) }, uOpacity: { value: 0.5 },
    };
    this.rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({
      vertexShader: rainVert, fragmentShader: rainFrag, uniforms: this.rainU,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.rain.frustumCulled = false; this.rain.visible = false;
    scene.add(this.rain);

    const sseeds = new Float32Array(N_SNOW * 3);
    for (let i = 0; i < N_SNOW * 3; i++) sseeds[i] = rnd();
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N_SNOW * 3), 3));
    sg.setAttribute('aSeed', new THREE.BufferAttribute(sseeds, 3));
    this.snowU = {
      uTime: { value: 0 }, uSpeed: { value: 9 }, uScale: { value: 600 }, uIntensity: { value: 0 },
      uCam: { value: new THREE.Vector3() }, uBox: { value: BOX }, uTex: { value: softSpriteTexture(64, 4) },
    };
    this.snow = new THREE.Points(sg, new THREE.ShaderMaterial({
      vertexShader: snowVert, fragmentShader: snowFrag, uniforms: this.snowU,
      transparent: true, depthWrite: false,
    }));
    this.snow.frustumCulled = false; this.snow.visible = false;
    scene.add(this.snow);
  }

  setType(key) {
    if (!WEATHER[key]) return;
    this.type = key;
    if (key === 'storm') this.strikeT = 2.5;
  }

  // called once per frame; returns the current parameters for other systems
  update(dt, camPos, camFovDeg = 60, viewH = 900) {
    this.time += dt;
    const tgt = WEATHER[this.type];
    const k = Math.min(1, dt * 0.6);
    for (const key of ['rain', 'snow', 'cover', 'fog', 'storm', 'wet']) this.cur[key] = lerp(this.cur[key], tgt[key], k);
    const c = this.cur;

    this.rain.visible = c.rain > 0.02;
    this.snow.visible = c.snow > 0.02;
    this.rainU.uTime.value = this.time;
    this.rainU.uIntensity.value = c.rain;
    this.rainU.uCam.value.copy(camPos);
    this.rainU.uOpacity.value = 0.12 + c.rain * 0.45;
    this.rainU.uSpeed.value = 58 + c.storm * 18;
    this.snowU.uTime.value = this.time;
    this.snowU.uIntensity.value = c.snow;
    this.snowU.uCam.value.copy(camPos);
    this.snowU.uScale.value = viewH / (2 * Math.tan((camFovDeg * Math.PI) / 360));
    this.snowU.uScale.value *= 0.09;

    // thunder: random strikes, flash decays fast; the rumble is delayed by distance
    this.flash = Math.max(0, this.flash - dt * 2.8);
    if (c.storm > 0.5) {
      this.strikeT -= dt;
      if (this.strikeT <= 0) {
        this.flash = 1;
        const dist = 800 + Math.random() * 3000;   // metres
        this.audio?.thunder?.(dist);
        this.strikeT = 3 + Math.random() * 7;
      }
    }
    return { ...c, flash: this.flash, type: this.type, label: tgt.label };
  }
}
