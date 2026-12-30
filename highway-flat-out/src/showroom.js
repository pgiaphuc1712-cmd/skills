// Studio garage — a bright product-viewer scene in the visual language of the
// player's own Car Design Studio "Ignition Studio" HTML pages: light gray-blue
// cyclorama, neutral room IBL, soft key shadow, turntable, orbit/zoom camera,
// headlight + pop-up previews. Rendered instead of the world while in menu.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildCarInstance, setLights, setPopups } from './cars.js';

function studioBackground() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#c3cbd4'); g.addColorStop(0.26, '#d9e1ea');
  g.addColorStop(0.47, '#e4e9ee'); g.addColorStop(0.51, '#d9dfe5');
  g.addColorStop(1, '#bcc5cf');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
  const r = ctx.createRadialGradient(256, 232, 20, 256, 232, 330);
  r.addColorStop(0, 'rgba(255,255,255,0.62)');
  r.addColorStop(0.5, 'rgba(247,251,255,0.30)');
  r.addColorStop(1, 'rgba(185,195,208,0)');
  ctx.fillStyle = r; ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function contactShadowTex() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 126);
  g.addColorStop(0, 'rgba(16,26,40,0.50)');
  g.addColorStop(0.55, 'rgba(16,26,40,0.26)');
  g.addColorStop(1, 'rgba(16,26,40,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

const PRESETS = {
  front: { az: 0.55, pol: 1.12, dist: 7.6 },
  side: { az: Math.PI / 2, pol: 1.22, dist: 8.1 },
  rear: { az: Math.PI - 0.55, pol: 1.06, dist: 7.8 },
  low: { az: 0.3, pol: 1.44, dist: 6.3 },
};

export class Showroom {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.background = studioBackground();
    this.scene.fog = new THREE.Fog(0xd7dee6, 17, 44);

    const pmrem = new THREE.PMREMGenerator(renderer);
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.env;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
    this.lookAt = new THREE.Vector3(0, 0.62, 0);

    // seamless floor + subtle blue stage rings (studio floor marking)
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(60, 72).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xe2e7ee, roughness: 0.95, metalness: 0 })
    );
    floor.receiveShadow = true;
    this.scene.add(floor);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x065fe5, transparent: true, opacity: 0.30, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.42, 3.47, 96).rotateX(-Math.PI / 2), ringMat);
    ring.position.y = 0.008; ring.renderOrder = 1;
    const ring2 = new THREE.Mesh(new THREE.RingGeometry(3.62, 3.635, 96).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x065fe5, transparent: true, opacity: 0.12, depthWrite: false }));
    ring2.position.y = 0.008; ring2.renderOrder = 1;
    this.scene.add(ring, ring2);

    this.blob = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: contactShadowTex(), transparent: true, depthWrite: false })
    );
    this.blob.position.y = 0.012; this.blob.renderOrder = 2;
    this.scene.add(this.blob);

    // lighting: soft key with crisp shadow, cool rim, gentle fill
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(5, 9, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = key.shadow.camera.bottom = -7;
    key.shadow.camera.right = key.shadow.camera.top = 7;
    key.shadow.camera.near = 1; key.shadow.camera.far = 30;
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xdfe8ff, 1.0);
    rim.position.set(-7, 5, -6);
    this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight(0xf4f7fb, 0xcfd6df, 0.45));

    this.mount = new THREE.Group();
    this.scene.add(this.mount);
    this.inst = null;
    this.cfg = null;

    // orbit state (targets smoothed in update)
    this.az = 0.55; this.pol = 1.12; this.dist = 7.6;
    this.azT = this.az; this.polT = this.pol; this.distT = this.dist;
    this.spinOn = true; this.spinAngle = 0;
    this.lightsOn = false; this.popupsUp = true; this.popupT = 1;
    this.idle = 99;
    this._pointers = new Map();
    this._pinch = 0;
  }

  attach(canvas, isActive) {
    this.isActive = isActive;
    canvas.addEventListener('pointerdown', (e) => {
      if (!isActive()) return;
      canvas.setPointerCapture(e.pointerId);
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.idle = 0;
      if (this._pointers.size === 2) {
        const [a, b] = [...this._pointers.values()];
        this._pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!isActive() || !this._pointers.has(e.pointerId)) return;
      const p = this._pointers.get(e.pointerId);
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      this.idle = 0;
      if (this._pointers.size === 1) {
        this.azT -= dx * 0.0062;
        this.polT = Math.min(1.5, Math.max(0.3, this.polT - dy * 0.0045));
      } else if (this._pointers.size === 2) {
        const [a, b] = [...this._pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this._pinch > 0) this.distT = Math.min(14, Math.max(4.4, this.distT * (this._pinch / Math.max(d, 1))));
        this._pinch = d;
      }
    });
    const end = (e) => { this._pointers.delete(e.pointerId); this._pinch = 0; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', (e) => {
      if (!isActive()) return;
      e.preventDefault();
      this.idle = 0;
      this.distT = Math.min(14, Math.max(4.4, this.distT * Math.exp(e.deltaY * 0.0011)));
    }, { passive: false });
    canvas.addEventListener('dblclick', () => { if (isActive()) this.preset('front'); });
  }

  setCar(template, tint) {
    if (this.inst) {
      this.mount.remove(this.inst.group);
      this._disposeInstance(this.inst);
    }
    this.cfg = template.cfg;
    this.inst = buildCarInstance(template, tint, { spots: true });
    this.mount.add(this.inst.group);
    const len = this.cfg.len || 4.7, wid = this.cfg.wid || 2.1;
    // circular soft pool (orientation-independent as the car spins); the
    // directional key shadow provides the crisp, rotating grounding
    const pool = Math.max(len, wid) + 1.5;
    this.blob.scale.set(pool, 1, pool);
    setLights(this.inst, this.lightsOn);
    this.popupT = this.popupsUp ? 1 : 0;
    setPopups(this.inst, this.popupT);
    this.mount.rotation.y = this.cfg.orientY + this.spinAngle;
  }

  _disposeInstance(inst) {
    for (const m of [inst.paintMat, ...inst.brakeMats, ...inst.headMats]) if (m) m.dispose();
    for (const c of inst.lightCones) c.geometry.dispose();
    if (inst.lightCones[0]) inst.lightCones[0].material.dispose();
    for (const f of inst.flames) for (const m of f.children) m.geometry.dispose();
    if (inst.flames[0] && inst.flames[0].children[0]) {
      inst.flames[0].children[0].material.dispose();
      inst.flames[0].children[1].material.dispose();
    }
  }

  toggleSpin() { this.spinOn = !this.spinOn; return this.spinOn; }
  toggleLights() {
    this.lightsOn = !this.lightsOn;
    if (this.inst) setLights(this.inst, this.lightsOn);
    return this.lightsOn;
  }
  togglePopups() { this.popupsUp = !this.popupsUp; return this.popupsUp; }
  preset(name) {
    const p = PRESETS[name] || PRESETS.front;
    // unwrap azimuth to the nearest equivalent angle for a short tween
    const twoPi = Math.PI * 2;
    let az = p.az;
    while (az - this.azT > Math.PI) az -= twoPi;
    while (az - this.azT < -Math.PI) az += twoPi;
    this.azT = az; this.polT = p.pol; this.distT = p.dist;
    this.idle = 0;
  }
  resetView() { this.preset('front'); this.spinAngle = 0; }

  update(dt) {
    this.idle += dt;
    if (this.spinOn && this.idle > 2.2 && this._pointers.size === 0) this.spinAngle += dt * 0.32;
    const k = 1 - Math.exp(-dt * 7);
    this.az += (this.azT - this.az) * k;
    this.pol += (this.polT - this.pol) * k;
    this.dist += (this.distT - this.dist) * k;
    if (this.inst) {
      this.mount.rotation.y = (this.cfg ? this.cfg.orientY : 0) + this.spinAngle;
      const target = this.popupsUp ? 1 : 0;
      if (Math.abs(this.popupT - target) > 0.001) {
        this.popupT += Math.sign(target - this.popupT) * dt / 0.7;
        this.popupT = Math.min(1, Math.max(0, this.popupT));
        setPopups(this.inst, this.popupT);
      }
    }
    const h = Math.sin(this.pol) * this.dist;
    this.camera.position.set(
      this.lookAt.x + Math.sin(this.az) * h,
      this.lookAt.y + Math.cos(this.pol) * this.dist,
      this.lookAt.z + Math.cos(this.az) * h
    );
    this.camera.lookAt(this.lookAt);
  }

  render(renderer) { renderer.render(this.scene, this.camera); }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
}
