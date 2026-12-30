// GPU particle smoke (tire smoke / exhaust / dust), CPU spark bursts and
// instanced skid marks. Smoke is fully shader-driven from spawn attributes:
// each particle stores birth time, life, velocity — the vertex shader ages,
// grows and rotates it, so zero per-frame CPU work.
import * as THREE from 'three';
import { softSpriteTexture } from './util.js';

const SMOKE_VERT = /* glsl */`
attribute vec3 aVel;
attribute float aBirth;
attribute float aLife;
attribute float aSize;
attribute float aType;
attribute float aRot;
attribute float aSpin;
uniform float uTime;
uniform float uScale;
varying float vT;
varying float vType;
varying float vRot;
void main() {
  float age = uTime - aBirth;
  float t = age / max(aLife, 0.001);
  vT = t; vType = aType; vRot = aRot + aSpin * age;
  vec3 p = position + aVel * age * (1.0 - 0.35 * clamp(t, 0.0, 1.0));
  p.y += 0.5 * age * clamp(t, 0.0, 1.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float size = aSize * (0.35 + clamp(t, 0.0, 1.0) * 2.1);
  gl_PointSize = (t < 0.0 || t > 1.0) ? 0.0 : size * uScale / max(1.0, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const SMOKE_FRAG = /* glsl */`
precision highp float;
uniform sampler2D uMap;
varying float vT;
varying float vType;
varying float vRot;
void main() {
  if (vT < 0.0 || vT > 1.0) discard;
  vec2 uv = gl_PointCoord - 0.5;
  float c = cos(vRot), s = sin(vRot);
  uv = mat2(c, -s, s, c) * uv + 0.5;
  vec3 col = vec3(0.34, 0.35, 0.38);                    // exhaust
  if (vType > 0.5 && vType < 1.5) col = vec3(0.93, 0.94, 0.96); // tyre smoke
  else if (vType > 1.5) col = vec3(0.80, 0.70, 0.54);   // dust
  float fade = smoothstep(0.0, 0.10, vT) * (1.0 - smoothstep(0.5, 1.0, vT));
  float a = texture2D(uMap, uv).a;
  gl_FragColor = vec4(col, a * fade * 0.5);
}`;

export class SmokeSystem {
  constructor(max = 1100) {
    this.max = max;
    this.cursor = 0;
    this.time = 0;
    const geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.birth = new Float32Array(max).fill(-100);
    this.life = new Float32Array(max).fill(1);
    this.size = new Float32Array(max);
    this.type = new Float32Array(max);
    this.rot = new Float32Array(max);
    this.spin = new Float32Array(max);
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aVel', new THREE.BufferAttribute(this.vel, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aBirth', new THREE.BufferAttribute(this.birth, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aType', new THREE.BufferAttribute(this.type, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSpin', new THREE.BufferAttribute(this.spin, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = geo;
    const tex = softSpriteTexture(128, 5);
    this.uniforms = { uTime: { value: 0 }, uScale: { value: 600 }, uMap: { value: tex } };
    const mat = new THREE.ShaderMaterial({
      vertexShader: SMOKE_VERT, fragmentShader: SMOKE_FRAG, uniforms: this.uniforms,
      transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
    this.dirty = false;
  }

  spawn(x, y, z, vx, vy, vz, life, size, type) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.positions[i * 3] = x; this.positions[i * 3 + 1] = y; this.positions[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.birth[i] = this.time;
    this.life[i] = life;
    this.size[i] = size;
    this.type[i] = type;
    this.rot[i] = Math.random() * Math.PI * 2;
    this.spin[i] = (Math.random() - 0.5) * 2.4;
    this.dirty = true;
  }

  update(dt, rendererHeightPx) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    this.uniforms.uScale.value = rendererHeightPx * 0.62;
    if (this.dirty) {
      for (const k of ['position', 'aVel', 'aBirth', 'aLife', 'aSize', 'aType', 'aRot', 'aSpin']) {
        this.geo.getAttribute(k).needsUpdate = true;
      }
      this.dirty = false;
    }
  }
}

export class SparkSystem {
  constructor(max = 320) {
    this.max = max;
    this.cursor = 0;
    this.positions = new Float32Array(max * 3).fill(-999);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({
      map: softSpriteTexture(64, 9), color: 0xffa63e, size: 0.16, sizeAttenuation: true,
      transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    this.geo = geo;
  }

  burst(x, y, z, n = 14, speed = 5) {
    for (let k = 0; k < n; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      this.positions[i * 3] = x; this.positions[i * 3 + 1] = y; this.positions[i * 3 + 2] = z;
      const a = Math.random() * Math.PI * 2, e = Math.random() * Math.PI * 0.6;
      this.vel[i * 3] = Math.cos(a) * Math.cos(e) * speed * (0.4 + Math.random());
      this.vel[i * 3 + 1] = Math.sin(e) * speed * 0.9 + 1.5;
      this.vel[i * 3 + 2] = Math.sin(a) * Math.cos(e) * speed * (0.4 + Math.random());
      this.life[i] = 0.35 + Math.random() * 0.5;
    }
  }

  update(dt) {
    let any = false;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.positions[i * 3 + 1] = -999; continue; }
      this.vel[i * 3 + 1] -= 12 * dt;
      this.positions[i * 3] += this.vel[i * 3] * dt;
      this.positions[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.positions[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    if (any) this.geo.getAttribute('position').needsUpdate = true;
  }
}

export class SkidMarks {
  constructor(max = 520) {
    this.max = max;
    this.cursor = 0;
    const geo = new THREE.PlaneGeometry(0.34, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x101013, transparent: true, opacity: 0.5, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    const dummy = new THREE.Object3D();
    dummy.scale.set(0, 0, 0);
    for (let i = 0; i < max; i++) { dummy.updateMatrix(); this.mesh.setMatrixAt(i, dummy.matrix); }
    this.dummy = dummy;
  }

  place(x, y, z, yaw, len = 1.6) {
    const d = this.dummy;
    d.position.set(x, y, z);
    d.rotation.set(0, yaw, 0);
    d.scale.set(1, 1, len);
    d.updateMatrix();
    this.mesh.setMatrixAt(this.cursor, d.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.cursor = (this.cursor + 1) % this.max;
  }
}
