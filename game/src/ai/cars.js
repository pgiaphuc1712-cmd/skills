import * as THREE from 'three';
import { makeGlowMaterial } from '../render/shared.js';

// Lightweight instanced car bodies for traffic, the wingman and the canyon rival (GPU-instanced, 1 draw call per type).
export class BoxCars {
  constructor(scene, capacity, { color = 0x8a8f9a, emissive = 0.0 } = {}) {
    this.cap = capacity;
    const body = new THREE.BoxGeometry(1.9, 0.9, 4.6); body.translate(0, 0.65, 0);
    const cab = new THREE.BoxGeometry(1.6, 0.6, 2.4); cab.translate(0, 1.3, -0.2);
    const { mergeGeometries } = { mergeGeometries: null };
    this.geo = body;
    this.mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.5, envMapIntensity: 1.2 });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, capacity);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.cab = new THREE.InstancedMesh(cab, this.mat, capacity);
    this.cab.castShadow = true; this.cab.frustumCulled = false;
    this.glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.5, 0.45), makeGlowMaterial({ vertical: false }), capacity * 2);
    this.glow.frustumCulled = false;
    this.count = 0;
    scene.add(this.mesh, this.cab, this.glow);
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.p = new THREE.Vector3();
    this.s = new THREE.Vector3(1, 1, 1);
    this.tail = new THREE.Vector3();
    this.cols = Array.from({ length: capacity }, () => new THREE.Color(color));
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.glow.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 6), 3);
    this.gl = new THREE.Color(1, 0.08, 0.05);
    this.setCount(0);
  }
  setCount(n) { this.count = n; this.mesh.count = n; this.cab.count = n; this.glow.count = n * 2; }
  // place car i at (x,y,z) with heading (three.js rotation.y)
  place(i, x, y, z, heading, color = null, pitch = 0, roll = 0) {
    this.q.setFromEuler(new THREE.Euler(pitch, heading, roll, 'YXZ'));
    this.p.set(x, y, z);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(i, this.m);
    this.cab.setMatrixAt(i, this.m);
    if (color) { this.mesh.setColorAt(i, color); }
    // tail lights at local z=-2.3 (heading aligned)
    const fx = Math.sin(heading), fz = Math.cos(heading);
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? -0.7 : 0.7;
      const lx = x - fx * 2.33 + fz * side, lz = z - fz * 2.33 - fx * side;
      this.tail.set(lx, y + 0.75, lz);
      const gm = new THREE.Matrix4().compose(this.tail, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, heading + Math.PI, 0)), new THREE.Vector3(1, 1, 1));
      this.glow.setMatrixAt(i * 2 + k, gm);
      this.glow.setColorAt(i * 2 + k, this.gl);
    }
  }
  commit() {
    this.mesh.instanceMatrix.needsUpdate = true; this.cab.instanceMatrix.needsUpdate = true; this.glow.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    if (this.glow.instanceColor) this.glow.instanceColor.needsUpdate = true;
  }
  dispose() { this.mesh.removeFromParent(); this.cab.removeFromParent(); this.glow.removeFromParent(); }
}
