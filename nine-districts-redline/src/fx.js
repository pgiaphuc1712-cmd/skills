// Effects: shader-driven rain, billboard particle pools (smoke / sparks /
// shards), skid marks and boost trails.

import * as THREE from 'three';
import { mulberry32, clamp } from './route.js';

const billboardVert = /* glsl */ `
attribute float aAlpha;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vColor;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
void main() {
  vUv = uv;
  vAlpha = aAlpha;
  vColor = vec3(1.0);
  vec3 center = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  float scale = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
  vec3 offset = (uCamRight * position.x + uCamUp * position.y) * scale;
  vec4 mv = viewMatrix * vec4(center + offset, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

const billboardFrag = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uTint;
uniform float uOpacity;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 t = texture2D(uMap, vUv);
  gl_FragColor = vec4(t.rgb * uTint * vColor, t.a * vAlpha * uOpacity);
  if (gl_FragColor.a < 0.01) discard;
}
`;

function softTexture(inner = 0.9) {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, `rgba(255,255,255,${inner})`);
  g.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function smokeTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const rng = mulberry32(7);
  for (let i = 0; i < 18; i++) {
    const x = 24 + rng() * 80;
    const y = 24 + rng() * 80;
    const r = 14 + rng() * 26;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

export class ParticlePool {
  constructor(scene, opts = {}) {
    this.count = opts.count || 200;
    this.gravity = opts.gravity ?? -9;
    this.drag = opts.drag ?? 1.8;
    this.growth = opts.growth ?? 1.6;
    this.tint = new THREE.Color(opts.tint ?? 0xffffff);
    this.opacity = opts.opacity ?? 1;
    this.blending = opts.blending ?? THREE.NormalBlending;
    this.texture = opts.texture || softTexture();
    this.depthWrite = opts.depthWrite ?? false;
    this.pos = new Float32Array(this.count * 3);
    this.vel = new Float32Array(this.count * 3);
    this.life = new Float32Array(this.count);
    this.maxLife = new Float32Array(this.count);
    this.size0 = new Float32Array(this.count);
    this.size1 = new Float32Array(this.count);
    this.alpha0 = new Float32Array(this.count);
    this.cursor = 0;
    this.alive = 0;

    const geo = new THREE.PlaneGeometry(1, 1);
    this.alphas = new Float32Array(this.count);
    geo.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(this.alphas, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: this.texture },
        uTint: { value: this.tint },
        uOpacity: { value: this.opacity },
        uCamRight: { value: new THREE.Vector3(1, 0, 0) },
        uCamUp: { value: new THREE.Vector3(0, 1, 0) },
      },
      vertexShader: billboardVert,
      fragmentShader: billboardFrag,
      transparent: true,
      depthWrite: this.depthWrite,
      blending: this.blending,
      toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.count);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = this.count;
    const m = new THREE.Matrix4();
    m.makeScale(0, 0, 0);
    for (let i = 0; i < this.count; i++) this.mesh.setMatrixAt(i, m);
    scene.add(this.mesh);
    this.mat = mat;
    this._m = new THREE.Matrix4();
    this._v = new THREE.Vector3();
  }

  spawn({ x, y, z, vx = 0, vy = 0, vz = 0, life = 0.8, size = 1, sizeEnd = 3, alpha = 1 }) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.count;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size0[i] = size;
    this.size1[i] = sizeEnd;
    this.alpha0[i] = alpha;
    return i;
  }

  update(dt, camera) {
    const right = camera.right || new THREE.Vector3(1, 0, 0);
    const up = camera.up || new THREE.Vector3(0, 1, 0);
    this.mat.uniforms.uCamRight.value.copy(right);
    this.mat.uniforms.uCamUp.value.copy(up);
    let alive = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) {
        if (this.alphas[i] !== 0) {
          this.alphas[i] = 0;
          this._m.makeScale(0, 0, 0);
          this.mesh.setMatrixAt(i, this._m);
        }
        continue;
      }
      alive++;
      this.life[i] -= dt;
      const k = 1 - this.life[i] / this.maxLife[i];
      const d = Math.exp(-this.drag * dt);
      this.vel[i * 3] *= d;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d + this.gravity * dt;
      this.vel[i * 3 + 2] *= d;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const size = this.size0[i] + (this.size1[i] - this.size0[i]) * k;
      this.alphas[i] = this.alpha0[i] * (1 - k) * (1 - k);
      this._v.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
      this._m.makeScale(size, size, size);
      this._m.setPosition(this._v);
      this.mesh.setMatrixAt(i, this._m);
    }
    this.alive = alive;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.geometry.attributes.aAlpha.needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
    this.alphas.fill(0);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class Rain {
  constructor(scene, count = 3200, color = 0x9fc4ff) {
    this.count = count;
    this.box = new THREE.Vector3(70, 46, 70);
    const positions = new Float32Array(count * 6);
    const offsets = new Float32Array(count * 6);
    const speeds = new Float32Array(count * 2);
    const rng = mulberry32(4242);
    for (let i = 0; i < count; i++) {
      const x = (rng() - 0.5) * this.box.x;
      const y = rng() * this.box.y;
      const z = (rng() - 0.5) * this.box.z;
      const len = 0.55 + rng() * 1.05;
      for (let v = 0; v < 2; v++) {
        const idx = (i * 2 + v) * 3;
        offsets[idx] = x;
        offsets[idx + 1] = y;
        offsets[idx + 2] = z;
        speeds[i * 2 + v] = 22 + rng() * 14;
        positions[idx] = 0;
        positions[idx + 1] = v === 0 ? 0 : -len;
        positions[idx + 2] = 0;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('aOffset', new THREE.Float32BufferAttribute(offsets, 3));
    geo.setAttribute('aSpeed', new THREE.Float32BufferAttribute(speeds, 1));
    this.uniforms = {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uBox: { value: this.box.clone() },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: 0.095 },
      uWind: { value: new THREE.Vector2(13, -4) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aOffset;
        attribute float aSpeed;
        uniform float uTime;
        uniform vec3 uCam;
        uniform vec3 uBox;
        uniform vec2 uWind;
        varying float vFade;
        void main() {
          vec3 p = aOffset;
          float fall = mod(aOffset.y - uTime * aSpeed, uBox.y);
          p.y = fall;
          p.x = mod(aOffset.x + uTime * uWind.x, uBox.x);
          p.z = mod(aOffset.z + uTime * uWind.y, uBox.z);
          vec3 base = vec3(uCam.x - uBox.x * 0.5, uCam.y - uBox.y * 0.25, uCam.z - uBox.z * 0.5);
          vec3 world = base + p + position;
          vFade = smoothstep(0.0, 6.0, fall) * smoothstep(uBox.y, uBox.y * 0.65, fall);
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vFade;
        void main() {
          gl_FragColor = vec4(uColor, uOpacity * vFade);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.LineSegments(geo, mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  update(time, cameraPos, strength = 1) {
    this.uniforms.uTime.value = time;
    this.uniforms.uCam.value.copy(cameraPos);
    this.uniforms.uOpacity.value = 0.095 * strength;
    this.mesh.visible = strength > 0.02;
  }
}

export class SkidMarks {
  constructor(scene, count = 240) {
    this.count = count;
    this.cursor = 0;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      map: softTexture(0.75),
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const m = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, m);
    scene.add(this.mesh);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._s = new THREE.Vector3();
  }

  emit(x, y, z, heading, width = 0.34) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.count;
    this._q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    this._v.set(x, y + 0.03, z);
    this._s.set(width, 1, 1.15);
    this._m.compose(this._v, this._q, this._s);
    this.mesh.setMatrixAt(i, this._m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    const m = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.count; i++) this.mesh.setMatrixAt(i, m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class Effects {
  constructor(scene, quality = { rain: 2600 }) {
    this.scene = scene;
    this.smoke = new ParticlePool(scene, {
      count: 160,
      texture: smokeTexture(),
      gravity: 0.9,
      drag: 2.2,
      tint: 0xdfe6f2,
      opacity: 0.5,
    });
    this.sparks = new ParticlePool(scene, {
      count: 220,
      texture: softTexture(),
      gravity: -26,
      drag: 0.6,
      tint: 0xffb060,
      blending: THREE.AdditiveBlending,
      opacity: 1.0,
    });
    this.shards = new ParticlePool(scene, {
      count: 180,
      texture: softTexture(),
      gravity: -18,
      drag: 0.5,
      tint: 0xffffff,
      blending: THREE.AdditiveBlending,
      opacity: 1.0,
    });
    this.dust = new ParticlePool(scene, {
      count: 120,
      texture: smokeTexture(),
      gravity: -0.4,
      drag: 2.6,
      tint: 0xffd7a0,
      opacity: 0.45,
    });
    this.rain = new Rain(scene, quality.rain ?? 2600);
    this.skids = new SkidMarks(scene);
    this._camData = { right: new THREE.Vector3(), up: new THREE.Vector3() };
  }

  burstSparks(pos, count = 12, speed = 12, color = null) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random());
      this.sparks.spawn({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        vx: Math.cos(a) * s,
        vy: 3 + Math.random() * 7,
        vz: Math.sin(a) * s,
        life: 0.3 + Math.random() * 0.45,
        size: 0.3,
        sizeEnd: 0.05,
        alpha: 1,
      });
    }
  }

  burstShards(pos, count = 40, spread = 14) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = spread * (0.25 + Math.random());
      this.shards.spawn({
        x: pos.x + (Math.random() - 0.5) * 3,
        y: pos.y + Math.random() * 3,
        z: pos.z + (Math.random() - 0.5) * 3,
        vx: Math.cos(a) * s,
        vy: 4 + Math.random() * 14,
        vz: Math.sin(a) * s,
        life: 0.7 + Math.random() * 0.9,
        size: 0.5 + Math.random() * 0.8,
        sizeEnd: 0.05,
        alpha: 1,
      });
    }
  }

  driftSmoke(pos, side, strength = 1) {
    this.smoke.spawn({
      x: pos.x,
      y: pos.y + 0.15,
      z: pos.z,
      vx: (Math.random() - 0.5) * 3 - side.x * 2,
      vy: 0.8 + Math.random() * 1.6,
      vz: (Math.random() - 0.5) * 3 - side.z * 2,
      life: 0.55 + Math.random() * 0.5,
      size: 0.7 + Math.random() * 0.5,
      sizeEnd: 3.2 + Math.random() * 1.6,
      alpha: 0.55 * strength,
    });
  }

  groundDust(pos, strength = 1) {
    this.dust.spawn({
      x: pos.x + (Math.random() - 0.5) * 2,
      y: pos.y + 0.2,
      z: pos.z + (Math.random() - 0.5) * 2,
      vx: (Math.random() - 0.5) * 4,
      vy: 1.5 + Math.random() * 2,
      vz: (Math.random() - 0.5) * 4,
      life: 0.7 + Math.random() * 0.6,
      size: 1.2,
      sizeEnd: 4.5,
      alpha: 0.4 * strength,
    });
  }

  update(dt, camera, time) {
    const cam = camera;
    this._camData.right.setFromMatrixColumn(cam.matrixWorld, 0);
    this._camData.up.setFromMatrixColumn(cam.matrixWorld, 1);
    [this.smoke, this.sparks, this.shards, this.dust].forEach((p) => p.update(dt, this._camData));
    this.rain.update(time, cam.position, 1);
  }

  reset() {
    [this.smoke, this.sparks, this.shards, this.dust].forEach((p) => p.clear());
    this.skids.clear();
  }
}
