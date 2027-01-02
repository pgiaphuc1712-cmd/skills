// District seals and the hazards that live inside each district.

import * as THREE from 'three';
import { mulberry32, clamp, smoothstep } from './route.js';

const sealVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const sealFrag = /* glsl */ `
uniform float uTime;
uniform float uCharge;
uniform float uThreshold;
uniform vec3 uCold;
uniform vec3 uHot;
uniform float uBroken;
varying vec2 vUv;
void main() {
  float ready = step(uThreshold - 0.001, uCharge);
  vec3 col = mix(uCold, uHot, ready);
  // energy curtain: vertical scan + travelling bands
  float bands = sin((vUv.y * 26.0) - uTime * 5.0 + sin(vUv.x * 9.0 + uTime) * 1.4);
  bands = smoothstep(0.2, 1.0, bands);
  float grid = smoothstep(0.94, 1.0, sin(vUv.x * 42.0 + uTime * 2.0) * 0.5 + 0.5);
  float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
  float alpha = (0.18 + bands * 0.28 + grid * 0.22) * edge;
  alpha *= (1.0 - uBroken);
  // ready state pulses harder
  alpha *= ready > 0.5 ? 1.25 : 0.9;
  gl_FragColor = vec4(col * (1.1 + bands * 0.6), alpha);
  #include <colorspace_fragment>
}
`;

export class Hazards {
  constructor(scene, route, effects) {
    this.scene = scene;
    this.route = route;
    this.effects = effects;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.obstacles = [];
    this.seals = [];
    this.movers = [];
    this.rng = mulberry32(31337);
    this._v = new THREE.Vector3();
    this.build();
  }

  build() {
    this.route.districts.forEach((d) => {
      if (d.data.key !== 'spire') this._buildSeal(d);
      this._buildHazards(d);
    });
  }

  // ---------- seals ----------
  _buildSeal(d) {
    const s = d.endS - 26;
    const smp = this.route.sampleAt(s);
    const g = new THREE.Group();
    g.position.copy(smp.p);
    g.rotation.y = smp.heading;
    const w = smp.halfWidth * 2;
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x0b0d13,
      metalness: 0.85,
      roughness: 0.3,
    });
    const hotMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(d.data.neon[0]).multiplyScalar(2.0),
      toneMapped: false,
    });
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(1.5, 10.5, 1.5), postMat);
      post.position.set((side * (w + 3)) / 2, 5.25, 0);
      post.castShadow = true;
      g.add(post);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.3, 9.4, 0.12), hotMat);
      strip.position.set((side * (w + 3)) / 2 - (side * 0.78), 5.1, 0.78);
      g.add(strip);
      // stacked chevrons on the post, angled to point at the arch
      for (let i = 0; i < 4; i++) {
        const ch = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.24), hotMat);
        ch.position.set((side * (w + 3)) / 2 - side * 1.0, 2.2 + i * 1.5, 0.9);
        g.add(ch);
      }
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w + 4.5, 1.5, 1.6), postMat);
    beam.position.set(0, 10.2, 0);
    beam.castShadow = true;
    g.add(beam);

    const curtainMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCharge: { value: 0 },
        uThreshold: { value: d.data.seal },
        uCold: { value: new THREE.Color(0xff2a3a) },
        uHot: { value: new THREE.Color(d.data.neon[0]) },
        uBroken: { value: 0 },
      },
      vertexShader: sealVert,
      fragmentShader: sealFrag,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const curtain = new THREE.Mesh(new THREE.PlaneGeometry(w + 4, 10), curtainMat);
    curtain.position.set(0, 5, 0);
    g.add(curtain);

    // threshold pylons on the road surface: a lit strip that fills with charge
    const barMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(d.data.neon[1]).multiplyScalar(1.4),
      toneMapped: false,
    });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w + 2, 0.06, 0.5), barMat);
    bar.position.set(0, 0.08, 0);
    g.add(bar);

    this.group.add(g);
    this.seals.push({
      index: d.index,
      s,
      threshold: d.data.seal,
      group: g,
      curtain,
      mat: curtainMat,
      beam,
      broken: false,
      passed: false,
      position: smp.p.clone(),
      hotColor: new THREE.Color(d.data.neon[0]),
      name: d.data.name,
    });
  }

  // ---------- hazards ----------
  _buildHazards(d) {
    const rng = this.rng;
    const samples = this.route.samples.filter((s) => s.district === d.index);
    const start = 90;
    const end = samples.length - 110;
    const kind = d.data.hazard;
    const addStatic = (smp, lateral, mesh, radius, kindTag) => {
      mesh.position.copy(smp.p).addScaledVector(smp.right, lateral);
      mesh.position.y = smp.p.y;
      mesh.rotation.y = smp.heading;
      this.group.add(mesh);
      this.obstacles.push({ s: smp.s, mesh, radius, kind: kindTag, base: mesh.position.clone(), passable: true });
    };

    if (kind === 'trucks') {
      const mat = new THREE.MeshStandardMaterial({ color: 0x2a2620, metalness: 0.5, roughness: 0.55 });
      const boxMat = new THREE.MeshStandardMaterial({ color: 0x39404a, metalness: 0.3, roughness: 0.7 });
      const lightMat = new THREE.MeshBasicMaterial({ color: 0xff3a20, toneMapped: false });
      for (let i = 0; i < 7; i++) {
        const idx = start + Math.round((i / 7) * (end - start) + rng() * 40);
        const smp = samples[clamp(idx, 0, samples.length - 1)];
        const g = new THREE.Group();
        const cab = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.2, 2.6), mat);
        cab.position.set(0, 1.5, 2.6);
        g.add(cab);
        const bed = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.6, 6.4), boxMat);
        bed.position.set(0, 1.7, -1.4);
        g.add(bed);
        for (const side of [-1, 1]) {
          const tail = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.25, 0.1), lightMat);
          tail.position.set(side * 0.9, 1.0, -4.6);
          g.add(tail);
        }
        const lane = rng() > 0.5 ? 1 : -1;
        g.position.copy(smp.p).addScaledVector(smp.right, lane * (smp.halfWidth * 0.45));
        g.position.y = smp.p.y;
        g.rotation.y = smp.heading;
        this.group.add(g);
        const obstacle = {
          s: smp.s,
          mesh: g,
          radius: 3.1,
          kind: 'truck',
          speed: 9 + rng() * 7,
          lateral: lane * (smp.halfWidth * 0.45),
        };
        this.obstacles.push(obstacle);
        this.movers.push(obstacle);
      }
    }

    if (kind === 'bollards') {
      const mat = new THREE.MeshStandardMaterial({ color: 0x1a1c22, metalness: 0.6, roughness: 0.4 });
      const glowMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(d.data.neon[2]).multiplyScalar(1.8),
        toneMapped: false,
      });
      for (let i = 0; i < 26; i++) {
        const idx = start + Math.round(rng() * (end - start));
        const smp = samples[clamp(idx, 0, samples.length - 1)];
        const side = rng() > 0.5 ? 1 : -1;
        const lateral = side * (smp.halfWidth - 0.5 - rng() * 0.7);
        const g = new THREE.Group();
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.1, 8), mat);
        post.position.y = 0.55;
        g.add(post);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), glowMat);
        cap.position.y = 1.14;
        g.add(cap);
        addStatic(smp, lateral, g, 0.4, 'bollard');
      }
    }

    if (kind === 'ferries') {
      const hullMat = new THREE.MeshStandardMaterial({ color: 0x101820, metalness: 0.55, roughness: 0.45 });
      const cabinMat = new THREE.MeshStandardMaterial({ color: 0xc9d6e2, metalness: 0.2, roughness: 0.6 });
      const glassMat = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, toneMapped: false });
      for (let i = 0; i < 5; i++) {
        const idx = start + Math.round((i / 5) * (end - start) + 60 + rng() * 40);
        const smp = samples[clamp(idx, 0, samples.length - 1)];
        const g = new THREE.Group();
        const hull = new THREE.Mesh(new THREE.BoxGeometry(26, 2.6, 7), hullMat);
        hull.position.y = 1.1;
        g.add(hull);
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(11, 2.4, 5.4), cabinMat);
        cabin.position.set(2, 3.2, 0);
        g.add(cabin);
        const windows = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.9, 5.5), glassMat);
        windows.position.set(2, 3.6, 0);
        g.add(windows);
        g.position.copy(smp.p);
        g.position.y = smp.p.y - 3.4;
        g.rotation.y = smp.heading;
        this.group.add(g);
        const obstacle = {
          s: smp.s,
          mesh: g,
          radius: 5.5,
          kind: 'ferry',
          phase: rng() * Math.PI * 2,
          speed: 0.55 + rng() * 0.35,
          amp: smp.halfWidth + 20,
          smp,
        };
        this.obstacles.push(obstacle);
        this.movers.push(obstacle);
      }
    }

    if (kind === 'rocks') {
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x2b2620, roughness: 0.95, metalness: 0.05 });
      for (let i = 0; i < 22; i++) {
        const idx = start + Math.round(rng() * (end - start));
        const smp = samples[clamp(idx, 0, samples.length - 1)];
        const lateral = (rng() * 2 - 1) * (smp.halfWidth - 4);
        const geo = new THREE.IcosahedronGeometry(0.9 + rng() * 1.3, 0);
        const m = new THREE.Mesh(geo, rockMat);
        m.scale.set(1, 0.75, 1);
        m.position.y = 0.6;
        m.rotation.set(rng(), rng(), rng());
        m.castShadow = true;
        addStatic(smp, lateral, m, 1.5, 'rock');
      }
      // slope berms on the outside for a quarry feel
      const bermMat = new THREE.MeshStandardMaterial({ color: 0x2a241c, roughness: 1, metalness: 0 });
      for (let i = start; i < end; i += 14) {
        const smp = samples[i];
        for (const side of [-1, 1]) {
          const m = new THREE.Mesh(new THREE.BoxGeometry(9, 2.4 + rng() * 2, 5), bermMat);
          m.position.copy(smp.p).addScaledVector(smp.right, side * (smp.halfWidth + 6));
          m.position.y = smp.p.y - 0.6;
          m.rotation.y = smp.heading + (rng() - 0.5) * 0.2;
          this.group.add(m);
        }
      }
    }

    if (kind === 'arches') {
      const mat = new THREE.MeshStandardMaterial({ color: 0x14121c, roughness: 0.7, metalness: 0.3 });
      const glowMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(d.data.neon[0]).multiplyScalar(1.6),
        toneMapped: false,
      });
      for (let i = 0; i < 6; i++) {
        const idx = start + Math.round((i / 6) * (end - start) + 50);
        const smp = samples[clamp(idx, 0, samples.length - 1)];
        const side = i % 2 === 0 ? 1 : -1;
        const lateral = side * (smp.halfWidth - 3.4 - rng() * 1.2);
        const g = new THREE.Group();
        const col = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.8, 16, 12), mat);
        col.position.y = 8;
        col.castShadow = true;
        g.add(col);
        const capital = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.8, 3.4), mat);
        capital.position.y = 16.2;
        g.add(capital);
        const band = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.24, 3.5), glowMat);
        band.position.y = 15.4;
        g.add(band);
        addStatic(smp, lateral, g, 2.1, 'pillar');
        // second arch pillar on the far side, offset so the line snakes
        if (i % 2 === 0) {
          const idx2 = clamp(idx + 18, 0, samples.length - 1);
          const smp2 = samples[idx2];
          const g2 = g.clone();
          addStatic(smp2, -side * (smp2.halfWidth - 2.6), g2, 2.1, 'pillar');
        }
      }
    }

    if (kind === 'cones' || kind === 'ramp') {
      const coneMat = new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.7, metalness: 0.1 });
      const whiteMat = new THREE.MeshBasicMaterial({ color: 0xfff2e0, toneMapped: false });
      const positions = [];
      const n = kind === 'ramp' ? 6 : 34;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const idx = start + Math.round(t * (end - start));
        const smp = samples[clamp(idx, 0, samples.length - 1)];
        const side = Math.sin(t * 9) > 0 ? 1 : -1;
        positions.push({ smp, lateral: side * (smp.halfWidth - 3 - rng() * 3) });
      }
      positions.forEach((p) => {
        const g = new THREE.Group();
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.15, 10), coneMat);
        cone.position.y = 0.58;
        g.add(cone);
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.16, 10), whiteMat);
        ring.position.y = 0.66;
        g.add(ring);
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.9), coneMat);
        base.position.y = 0.04;
        g.add(base);
        addStatic(p.smp, p.lateral, g, 0.55, 'cone');
      });
    }

    if (kind === 'crosswind' || kind === 'tunnel') {
      // no obstacles of their own: the hazard is the force / the walls
      const barrierMat = new THREE.MeshStandardMaterial({
        color: 0x1b2531,
        metalness: 0.6,
        roughness: 0.45,
      });
      const glowMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(d.data.neon[0]).multiplyScalar(1.5),
        toneMapped: false,
      });
      for (let i = start; i < end; i += 60) {
        const smp = samples[i];
        const side = (i / 60) % 2 === 0 ? -1 : 1;
        const g = new THREE.Group();
        const b = new THREE.Mesh(new THREE.BoxGeometry(4.5, 2.4, 1.2), barrierMat);
        b.position.y = 1.2;
        g.add(b);
        const l = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.18, 1.3), glowMat);
        l.position.y = 2.3;
        g.add(l);
        addStatic(smp, side * (smp.halfWidth - 2.6), g, 2.2, 'barrier');
      }
    }
  }

  update(dt, time, playerS) {
    this.seals.forEach((seal) => {
      seal.mat.uniforms.uTime.value = time;
      const visible = Math.abs(seal.s - playerS) < 700 && !seal.broken;
      seal.group.visible = Math.abs(seal.s - playerS) < 900;
      if (seal.broken) {
        seal.mat.uniforms.uBroken.value = Math.min(1, seal.mat.uniforms.uBroken.value + dt * 1.6);
      }
      seal.curtain.visible = seal.mat.uniforms.uBroken.value < 0.99;
      void visible;
    });

    // movers
    this.movers.forEach((ob) => {
      const far = Math.abs(ob.s - playerS) > 900;
      ob.mesh.visible = !far;
      if (far) return;
      if (ob.kind === 'truck') {
        ob.s += ob.speed * dt;
        const smp = this.route.sampleAt(ob.s);
        ob.mesh.position.copy(smp.p).addScaledVector(smp.right, ob.lateral);
        ob.mesh.rotation.y = smp.heading;
      } else if (ob.kind === 'ferry') {
        const smp = ob.smp;
        const lateral = Math.sin(time * ob.speed + ob.phase) * ob.amp;
        ob.mesh.position.copy(smp.p).addScaledVector(smp.right, lateral);
        ob.mesh.rotation.y = smp.heading + (Math.cos(time * ob.speed + ob.phase) > 0 ? 0 : Math.PI);
        ob.currentLateral = lateral;
      }
    });
  }

  // collision test against the car; returns the obstacle that was hit
  collide(pos, carRadius, playerS) {
    for (const ob of this.obstacles) {
      if (Math.abs(ob.s - playerS) > 26) continue;
      const dx = pos.x - ob.mesh.position.x;
      const dz = pos.z - ob.mesh.position.z;
      const r = ob.radius + carRadius;
      if (dx * dx + dz * dz < r * r) return ob;
    }
    return null;
  }

  reset() {
    this.seals.forEach((seal) => {
      seal.broken = false;
      seal.passed = false;
      seal.mat.uniforms.uBroken.value = 0;
      seal.curtain.visible = true;
    });
  }
}
