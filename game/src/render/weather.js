import * as THREE from 'three';
import { WEATHER } from '../config.js';
import { U } from './shared.js';
import { mulberry32, lerp } from '../util.js';

// Rain streaks and snowfall are GPU-animated (no per-frame CPU updates per drop); they wrap around the camera.
const RAIN_N = 7000, SNOW_N = 5000;

const rainVS = /* glsl */`
  uniform vec3 uCam; uniform float uTime; uniform float uRain; uniform vec2 uWind; uniform vec3 uVel;
  attribute vec3 aBase; attribute float aEnd; varying float vA;
  void main() {
    float speed = 0.9 + aBase.x * 0.35;
    float fall = fract(aBase.y - uTime * speed * 0.9);
    vec3 p;
    p.y = uCam.y - 14.0 + fall * 28.0;
    p.x = uCam.x + (fract(aBase.x + uWind.x * uTime * 0.01) - 0.5) * 70.0;
    p.z = uCam.z + (fract(aBase.z + uWind.y * uTime * 0.01) - 0.5) * 70.0;
    // streak: length grows with speed; tail is opposite to velocity and fall direction
    p += aEnd * (vec3(-uVel.x, 0.0, -uVel.z) * 0.03 + vec3(-uWind.x * 0.25, 1.1, -uWind.y * 0.25));
    vA = uRain * (0.25 + 0.55 * aEnd) * smoothstep(0.0, 0.1, fall) * (1.0 - smoothstep(0.92, 1.0, fall));
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;
const rainFS = /* glsl */`
  varying float vA; uniform vec3 uCol;
  void main() { if (vA < 0.01) discard; gl_FragColor = vec4(uCol * vA, vA * 0.45); }`;

const snowVS = /* glsl */`
  uniform vec3 uCam; uniform float uTime; uniform float uSnow; uniform vec2 uWind; uniform float uPx;
  attribute vec3 aBase; varying float vA;
  void main() {
    float fall = fract(aBase.y - uTime * (0.07 + aBase.x * 0.05));
    vec3 p;
    p.y = uCam.y - 12.0 + fall * 24.0;
    float sway = sin(uTime * (0.6 + aBase.z) + aBase.x * 40.0) * 0.8;
    p.x = uCam.x + (fract(aBase.x + uWind.x * uTime * 0.004) - 0.5) * 60.0 + sway;
    p.z = uCam.z + (fract(aBase.z + uWind.y * uTime * 0.004) - 0.5) * 60.0 + cos(uTime * 0.5 + aBase.y * 30.0) * 0.6;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_PointSize = uPx * (0.05 + 0.04 * aBase.z) / max(-mv.z, 0.5) * 9.0;
    vA = uSnow * smoothstep(0.0, 0.08, fall) * (1.0 - smoothstep(0.94, 1.0, fall));
    gl_Position = projectionMatrix * mv;
  }`;
const snowFS = /* glsl */`
  varying float vA;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float a = smoothstep(1.0, 0.2, length(q)) * vA;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * a, a * 0.8);
  }`;

export class Weather {
  constructor(scene, camera, opts = {}) {
    this.scene = scene; this.camera = camera;
    this.name = 'clear';
    this.cur = { rain: 0, snow: 0, fog: 0.00035, cloud: 0.35, wet: 0, wind: 2, flash: 0 };
    this.target = { ...WEATHER.clear };
    this.uniforms = { uCam: { value: new THREE.Vector3() }, uTime: U.uTime, uRain: { value: 0 }, uSnow: { value: 0 },
      uWind: { value: new THREE.Vector2(0.4, 0.2) }, uVel: { value: new THREE.Vector3() }, uCol: { value: new THREE.Color(0.66, 0.74, 0.86) }, uPx: { value: 1 } };
    const rnd = mulberry32(4242);
    // rain
    const rb = new Float32Array(RAIN_N * 2 * 3), re = new Float32Array(RAIN_N * 2);
    for (let i = 0; i < RAIN_N; i++) {
      const x = rnd(), y = rnd(), z = rnd();
      for (let k = 0; k < 2; k++) { rb[(i * 2 + k) * 3] = x; rb[(i * 2 + k) * 3 + 1] = y; rb[(i * 2 + k) * 3 + 2] = z; re[i * 2 + k] = k; }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RAIN_N * 6), 3));
    rg.setAttribute('aBase', new THREE.BufferAttribute(rb, 3));
    rg.setAttribute('aEnd', new THREE.BufferAttribute(re, 1));
    this.rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({ vertexShader: rainVS, fragmentShader: rainFS, uniforms: this.uniforms, transparent: true, depthWrite: false }));
    this.rain.frustumCulled = false; this.rain.visible = false;
    // snow
    const sb = new Float32Array(SNOW_N * 3);
    for (let i = 0; i < SNOW_N * 3; i++) sb[i] = rnd();
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SNOW_N * 3), 3));
    sg.setAttribute('aBase', new THREE.BufferAttribute(sb, 3));
    this.snow = new THREE.Points(sg, new THREE.ShaderMaterial({ vertexShader: snowVS, fragmentShader: snowFS, uniforms: this.uniforms, transparent: true, depthWrite: false }));
    this.snow.frustumCulled = false; this.snow.visible = false;
    scene.add(this.rain, this.snow);
    // lightning bolt
    this.bolt = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xdfe9ff, transparent: true, opacity: 0, toneMapped: false }));
    this.bolt.frustumCulled = false;
    scene.add(this.bolt);
    this.thunderTimer = 6;
    this.onThunder = opts.onThunder || (() => {});
    this.rnd = rnd;
  }
  set(name) {
    this.name = name;
    this.target = { ...WEATHER[name] };
  }
  buildBolt(camPos) {
    const pts = [];
    const ang = this.rnd() * Math.PI * 2, dist = 500 + this.rnd() * 500;
    let x = camPos.x + Math.cos(ang) * dist, z = camPos.z + Math.sin(ang) * dist, y = 1100;
    pts.push(new THREE.Vector3(x, y, z));
    while (y > 0) {
      y -= 40 + this.rnd() * 60;
      x += (this.rnd() - 0.5) * 60; z += (this.rnd() - 0.5) * 60;
      pts.push(new THREE.Vector3(x, Math.max(0, y), z));
    }
    this.bolt.geometry.dispose();
    this.bolt.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  }
  update(dt, camPos, camVel, time, quality) {
    const k = 1 - Math.exp(-dt * 0.6);
    const tg = this.target;
    this.cur.rain = lerp(this.cur.rain, tg.rain, k);
    this.cur.snow = lerp(this.cur.snow, tg.snow, k);
    this.cur.fog = lerp(this.cur.fog, tg.fog, k);
    this.cur.cloud = lerp(this.cur.cloud, tg.cloud, k);
    this.cur.wet = lerp(this.cur.wet, tg.wet, k);
    this.cur.wind = lerp(this.cur.wind, tg.wind, k);
    this.uniforms.uRain.value = this.cur.rain;
    this.uniforms.uSnow.value = this.cur.snow;
    this.uniforms.uCam.value.copy(camPos);
    this.uniforms.uVel.value.copy(camVel);
    this.uniforms.uWind.value.set(Math.cos(time * 0.05) * this.cur.wind * 0.2 + 0.3, Math.sin(time * 0.07) * this.cur.wind * 0.2);
    this.uniforms.uPx.value = 1 / Math.max(0.6, Math.min(1.5, quality?.pixelRatio ?? 1));
    this.rain.visible = this.cur.rain > 0.01;
    this.snow.visible = this.cur.snow > 0.01;
    U.uWet.value = this.cur.wet;
    U.uSnow.value = this.cur.snow;
    // thunder: random strikes with flash decay, delayed rumble callback by distance
    if (tg.thunder && this.cur.rain > 0.5) {
      this.thunderTimer -= dt;
      if (this.thunderTimer <= 0) {
        this.thunderTimer = 5 + this.rnd() * 14;
        this.flash = 1.0;
        this.buildBolt(camPos);
        this.bolt.material.opacity = 1;
        this.onThunder(0.8 + this.rnd() * 4.5);   // seconds until rumble arrives
      }
    }
    this.flash = (this.flash || 0) * Math.exp(-dt * 5.5);
    this.bolt.material.opacity = Math.max(0, this.bolt.material.opacity - dt * 6);
    this.cur.flash = this.flash;
    return this.cur;
  }
}
