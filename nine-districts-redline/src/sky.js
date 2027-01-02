// Sky dome, storm clouds, stars and the environment map used for reflections.

import * as THREE from 'three';

const skyVert = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const skyFrag = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform float uDawn;
uniform float uStars;
uniform float uTime;
uniform float uClouds;
varying vec3 vWorld;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p *= 2.02;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vWorld);
  float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);

  // base gradient
  vec3 col = mix(uHorizon, uTop, pow(clamp(dir.y, 0.0, 1.0), 0.55));

  // sun / dawn glow near the horizon in the finale direction
  float sunDot = dot(normalize(dir), normalize(uSunDir));
  float glow = pow(clamp(sunDot, 0.0, 1.0), 6.0) * (0.35 + uDawn * 1.3);
  float disc = smoothstep(0.9965, 0.9995, sunDot) * (0.4 + uDawn);
  col += uSunColor * (glow * 0.65 + disc * 2.2);

  // stars, hidden close to the horizon and by cloud cover
  vec2 sp = dir.xz / max(abs(dir.y) + 0.12, 0.08) * 18.0;
  float star = pow(hash(floor(sp * 12.0)), 42.0);
  star *= smoothstep(0.02, 0.35, dir.y) * uStars;
  col += vec3(0.7, 0.8, 1.0) * star * 1.6;

  // cloud bands
  float t = uTime * 0.006;
  vec2 cp = vec2(dir.x, dir.z) / max(dir.y + 0.25, 0.12);
  float clouds = fbm(cp * vec2(0.55, 0.9) + vec2(t * 3.0, t * 1.4));
  clouds = smoothstep(0.42, 0.86, clouds) * smoothstep(-0.02, 0.28, dir.y) * uClouds;
  vec3 cloudCol = mix(uTop * 1.5 + uHorizon * 0.35, uSunColor * (0.25 + uDawn * 0.9), glow * 0.7);
  col = mix(col, cloudCol, clouds * 0.72);

  // horizon haze
  float haze = smoothstep(0.25, -0.05, dir.y);
  col = mix(col, uHorizon * 1.15, haze * 0.55);

  gl_FragColor = vec4(col, 1.0);
}
`;

export class Sky {
  constructor(scene, renderer) {
    this.renderer = renderer;
    this.uniforms = {
      uTop: { value: new THREE.Color(0x05070d) },
      uHorizon: { value: new THREE.Color(0x1a2233) },
      uSunColor: { value: new THREE.Color(0xff8a3c) },
      uSunDir: { value: new THREE.Vector3(0.1, 0.06, 1).normalize() },
      uDawn: { value: 0.0 },
      uStars: { value: 1.0 },
      uTime: { value: 0 },
      uClouds: { value: 0.8 },
    };
    const geo = new THREE.SphereGeometry(5200, 32, 20);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    scene.add(this.mesh);

    this.envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(new THREE.SphereGeometry(100, 24, 16), mat);
    envSky.frustumCulled = false;
    this.envScene.add(envSky);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envMap = null;
    this._envDistrict = -1;

    this.lights = {
      key: new THREE.DirectionalLight(0xc2d4ff, 2.7),
      fill: new THREE.HemisphereLight(0x3a4a6b, 0x0a0d14, 1.15),
      rim: new THREE.DirectionalLight(0xff8a4c, 1.25),
    };
    this.lights.key.position.set(-60, 90, 40);
    this.lights.rim.position.set(60, 30, -80);
    scene.add(this.lights.key, this.lights.fill, this.lights.rim);
  }

  applyTheme(district, index) {
    const d = district.data;
    const dawn = d.dawn;
    const top = new THREE.Color(d.sky);
    const horizon = new THREE.Color(d.neon[0]).lerp(new THREE.Color(0x141a26), 0.55);
    this.uniforms.uTop.value.copy(top).lerp(new THREE.Color(0x1b2a44), dawn * 0.6);
    this.uniforms.uHorizon.value.copy(horizon).lerp(new THREE.Color(0xff9a5a), dawn * 0.85);
    this.uniforms.uDawn.value = dawn;
    this.uniforms.uSunColor.value.setHex(dawn > 0.5 ? 0xff9a4a : 0xffb066);
    this.uniforms.uStars.value = Math.max(0, 1 - dawn * 1.15);
    this.uniforms.uClouds.value = 0.55 + 0.45 * (1 - dawn);
    this.uniforms.uSunDir.value.set(0.22, 0.02 + dawn * 0.13, 0.97).normalize();

    this.lights.key.color.setHex(0xc2d4ff).lerp(new THREE.Color(0xffd7b0), dawn);
    this.lights.key.intensity = 2.15 + dawn * 0.8;
    this.lights.fill.color.setHex(d.neon[0]).lerp(new THREE.Color(0x9ec4ff), 0.55);
    this.lights.fill.intensity = 1.25 + dawn * 0.5;
    this.lights.rim.color.setHex(d.neon[1]);
    this.lights.rim.intensity = 1.1 + dawn * 0.5;

    if (this._envDistrict !== index) {
      this._envDistrict = index;
      this.updateEnv();
    }
  }

  updateEnv() {
    if (this.envMap) this.envMap.dispose();
    this.envMap = this.pmrem.fromScene(this.envScene, 0.03).texture;
  }

  update(time) {
    this.uniforms.uTime.value = time;
  }
}
