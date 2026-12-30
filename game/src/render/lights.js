import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { U } from './shared.js';
import { TIMES } from '../config.js';

// Sun/moon key light with cascaded shadow maps, plus hemispheric fill for ambient sky bounce.
export class LightRig {
  constructor(scene, camera, quality) {
    this.scene = scene; this.camera = camera;
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.hemi = new THREE.HemisphereLight(0x6f8cc0, 0x0b0d12, 0.35);
    scene.add(this.hemi);
    this.csmMaterials = new Set();
    this.quality = quality;
    this.dir = new THREE.Vector3(0.4, 0.8, 0.3).normalize();
    this.csm = null;
    this.buildCSM(quality);
  }
  buildCSM(q) {
    if (this.csm) this.csm.remove();
    this.csm = new CSM({
      maxFar: q.renderDistance * 0.6, cascades: q.cascades, mode: 'practical', shadowMapSize: q.shadowSize,
      lightDirection: this.dir.clone(), camera: this.camera, parent: this.scene, lightIntensity: 3.0, fade: true,
    });
    this.csm.lights.forEach(l => { l.shadow.bias = -0.00025; l.shadow.normalBias = 0.6; });
    for (const m of this.csmMaterials) this.csm.setupMaterial(m);
  }
  // Wrap a material so CSM and our own onBeforeCompile hook both run.
  register(material) {
    const mine = material.onBeforeCompile;
    if (!this.csmMaterials.has(material)) {
      this.csmMaterials.add(material);
      this.csm.setupMaterial(material);
    }
    const csmHook = material.onBeforeCompile;
    material.onBeforeCompile = (shader, r) => {
      csmHook(shader, r);
      if (mine && mine !== csmHook) mine(shader, r);
    };
    material.needsUpdate = true;
    return material;
  }
  setTimeOfDay(name) {
    const t = TIMES[name];
    const e = THREE.MathUtils.degToRad(t.elev), a = THREE.MathUtils.degToRad(t.azim);
    const sunDir = new THREE.Vector3(Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a));
    const moonDir = new THREE.Vector3(-sunDir.x * 0.6, -sunDir.y - 0.25, -sunDir.z * 0.6).normalize();
    const day = THREE.MathUtils.smoothstep(t.elev, -6, 14);
    this.day = day; this.preset = t;
    const key = day > 0.5 ? sunDir : moonDir;
    const col = new THREE.Color().lerpColors(new THREE.Color(0.55, 0.7, 1.0), new THREE.Color(1.0, 0.94, 0.84), day);
    if (t.elev < 0) col.lerp(new THREE.Color(0.55, 0.62, 1.0), 1 - day);
    this.sun.color.copy(col);
    this.sun.intensity = 0.1 + 3.0 * day + 0.25 * (1 - day);
    this.dir.copy(key.y > 0 ? key : sunDir);
    this.sunDir = sunDir; this.moonDir = moonDir;
    this.hemi.intensity = (0.15 + 0.4 * day) * t.ambient;
    U.uSunDir.value.copy(sunDir.y > -0.2 ? sunDir : moonDir);
    U.uSunCol.value.copy(col);
    U.uWindowLevel.value = 0.25 + 0.5 * (1 - day);
    U.uNeon.value = t.neon;
    U.uStreet.value = t.street;
  }
  update() {
    if (this.csm) {
      // CSM expects the direction light TRAVELS (from the sun toward the scene)
      this.csm.lightDirection.copy(this.dir).negate();
      this.csm.lights.forEach(l => { l.intensity = this.sun.intensity; l.color.copy(this.sun.color); });
      this.csm.update();
    }
  }
}
