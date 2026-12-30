import * as THREE from 'three';
import { makeSmokeMaterial } from './shared.js';

// Pool of raymarched smoke volumes (tyre smoke, exhaust heat plumes).
export class SmokePool {
  constructor(scene, noiseTex, cap = 72) {
    this.cap = cap; this.items = []; this.count = 0;
    const g = new THREE.BoxGeometry(1, 1, 1);
    this.centre = new Float32Array(cap * 3), this.half = new Float32Array(cap * 3), this.alpha = new Float32Array(cap), this.seed = new Float32Array(cap);
    g.setAttribute('aCentre', new THREE.InstancedBufferAttribute(this.centre, 3));
    g.setAttribute('aHalf', new THREE.InstancedBufferAttribute(this.half, 3));
    g.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(this.alpha, 1));
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(this.seed, 1));
    this.mat = makeSmokeMaterial(noiseTex);
    this.mesh = new THREE.InstancedMesh(g, this.mat, cap);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.pos = Array.from({ length: cap }, () => new THREE.Vector3());
    this.vel = Array.from({ length: cap }, () => new THREE.Vector3());
    this.life = new Float32Array(cap); this.maxLife = new Float32Array(cap); this.pseed = new Float32Array(cap); this.size = new Float32Array(cap); this.a0 = new Float32Array(cap);
    this.free = Array.from({ length: cap }, (_, i) => i);
    this.m = new THREE.Matrix4();
  }
  emit(pos, vel, size, alpha, life) {
    let i;
    if (this.free.length) i = this.free.pop();
    else { i = 0; let best = Infinity; for (let k = 0; k < this.cap; k++) if (this.life[k] < best) { best = this.life[k]; i = k; } }
    this.pos[i].copy(pos); this.vel[i].copy(vel);
    this.size[i] = size; this.a0[i] = alpha; this.life[i] = life; this.maxLife[i] = life; this.pseed[i] = Math.random() * 10;
  }
  update(dt, time) {
    let n = 0;
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) { if (this.maxLife[i] > 0) { this.free.push(i); this.maxLife[i] = 0; } this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const t = 1 - this.life[i] / this.maxLife[i];
      this.pos[i].addScaledVector(this.vel[i], dt);
      this.vel[i].multiplyScalar(1 - dt * 0.8);
      this.vel[i].y += 0.6 * dt;
      const s = this.size[i] * (1 + t * 2.2);
      this.centre[n * 3] = this.pos[i].x; this.centre[n * 3 + 1] = this.pos[i].y; this.centre[n * 3 + 2] = this.pos[i].z;
      this.half[n * 3] = s; this.half[n * 3 + 1] = s * 0.7; this.half[n * 3 + 2] = s;
      this.alpha[n] = this.a0[i] * Math.sin(Math.min(1, t * 3) * Math.PI / 2) * (1 - t);
      this.seed[n] = this.pseed[i];
      n++;
    }
    this.mesh.count = n;
    this.mesh.geometry.attributes.aCentre.needsUpdate = true;
    this.mesh.geometry.attributes.aHalf.needsUpdate = true;
    this.mesh.geometry.attributes.aAlpha.needsUpdate = true;
    this.mesh.geometry.attributes.aSeed.needsUpdate = true;
    this.mat.uniforms.uTime.value = time;
  }
  setCamera(p) { this.mat.uniforms.uCam.value.copy(p); }
}
