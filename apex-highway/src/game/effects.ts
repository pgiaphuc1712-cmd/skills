import * as T from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { U, clamp, rng } from "./shared";

// ---------- Precipitation: GPU-instanced streaks that wrap in a box around the camera ----------
export class Precipitation {
  mesh: T.Mesh;
  max = 16000;
  u = {
    uCam: { value: new T.Vector3() },
    uOffset: { value: new T.Vector3() },
    uVel: { value: new T.Vector3() },
    uColor: { value: new T.Color(1, 1, 1) },
    uSize: { value: new T.Vector2(0.01, 0.01) }, // width, streak seconds
    uTime: U.uTime,
    uTurb: { value: 0 },
    uAlpha: { value: 0.5 },
    uRound: { value: 0 },
  };
  private vel = new T.Vector3();

  constructor(seed = 1) {
    const r = rng(seed);
    const g = new T.InstancedBufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const seeds = new Float32Array(this.max * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = r();
    g.setAttribute("seed", new T.InstancedBufferAttribute(seeds, 4));
    g.instanceCount = 0;
    this.mesh = new T.Mesh(
      g,
      new T.ShaderMaterial({
        uniforms: this.u,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        vertexShader: `
          attribute vec4 seed; uniform vec3 uCam,uOffset,uVel; uniform vec2 uSize; uniform float uTime,uTurb,uRound; varying vec2 vP; varying float vA;
          void main(){
            vec3 box = vec3(56.0, 26.0, 40.0);
            vec3 p = seed.xyz*box + uOffset*(0.85+seed.w*0.3);
            p += vec3(sin(uTime*1.3+seed.w*40.0), sin(uTime*0.9+seed.w*17.0)*0.4, cos(uTime*1.1+seed.w*63.0))*uTurb;
            vec3 c = uCam + vec3(14.0, 5.0, 0.0);
            p = mod(p - c + box*0.5, box) + c - box*0.5;
            vec4 a = viewMatrix*vec4(p,1.0);
            vec4 b = viewMatrix*vec4(p - uVel*uSize.y, 1.0);
            vec2 d = b.xy/max(-b.z,0.1) - a.xy/max(-a.z,0.1);
            vec2 dir = length(d)>1e-5 ? normalize(d) : vec2(0.0,1.0);
            float w = uSize.x*(0.6+seed.w*0.8);
            vec4 v = mix(a, b, position.y);
            v.xy += vec2(-dir.y, dir.x)*position.x*w + dir*(position.y*2.0-1.0)*w;
            vP = vec2(position.x, position.y*2.0-1.0); vA = smoothstep(0.4,2.0,-a.z)*smoothstep(48.0,20.0,-a.z);
            if(a.z>-0.3||b.z>-0.3) v = vec4(0.0,0.0,10.0,1.0);
            gl_Position = projectionMatrix*v;
          }`,
        fragmentShader: `uniform vec3 uColor; uniform float uAlpha,uRound; varying vec2 vP; varying float vA;
          void main(){ float a = uRound>0.5 ? smoothstep(1.0,0.3,length(vP)) : (1.0-abs(vP.x))*(1.0-abs(vP.y)*0.6);
            gl_FragColor = vec4(uColor, a*uAlpha*vA); }`,
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  set(count: number, vx: number, vy: number, vz: number, width: number, streak: number, color: T.Color, alpha: number, turb: number, round: boolean) {
    (this.mesh.geometry as T.InstancedBufferGeometry).instanceCount = Math.min(this.max, Math.floor(count));
    this.mesh.visible = count > 1;
    this.vel.set(vx, vy, vz);
    this.u.uSize.value.set(width, streak);
    this.u.uColor.value.copy(color);
    this.u.uAlpha.value = alpha;
    this.u.uTurb.value = turb;
    this.u.uRound.value = round ? 1 : 0;
  }

  update(dt: number, camera: T.Camera, carSpeed: number) {
    const v = this.u.uVel.value.copy(this.vel);
    v.x -= carSpeed; // relative to the moving car
    const o = this.u.uOffset.value.addScaledVector(v, dt);
    o.set(o.x % 560, o.y % 260, o.z % 400);
    this.u.uCam.value.copy(camera.position);
  }
}

/** Little crown splashes where drops hit the tarmac. */
export function splashes() {
  const g = new T.InstancedBufferGeometry();
  const q = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  g.index = q.index;
  g.setAttribute("position", q.attributes.position);
  g.setAttribute("uv", q.attributes.uv);
  const r = rng(8), seeds = new Float32Array(1600 * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = r();
  g.setAttribute("seed", new T.InstancedBufferAttribute(seeds, 3));
  g.instanceCount = 0;
  const u = { uTime: U.uTime, uScroll: U.uScroll, uLight: { value: new T.Color(0.5, 0.55, 0.6) } };
  const mesh = new T.Mesh(
    g,
    new T.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      vertexShader: `attribute vec3 seed; uniform float uTime,uScroll; varying vec2 vUv; varying float vL;
        void main(){ float t = uTime*(2.2+seed.z)+seed.x*9.0; float cyc=floor(t); vL=fract(t);
          float rx = fract(sin(cyc*12.9898+seed.x*78.2)*43758.5), rz = fract(sin(cyc*39.3468+seed.y*11.1)*24634.6);
          float x = mod(rx*60.0 - uScroll, 60.0) - 14.0;
          vec3 p = position*(0.06+vL*0.28) + vec3(x, 0.03, rz*35.0-17.5);
          vUv=uv; gl_Position = projectionMatrix*viewMatrix*vec4(p,1.0); }`,
      fragmentShader: `uniform vec3 uLight; varying vec2 vUv; varying float vL;
        void main(){ float d=length(vUv-0.5)*2.0; float a=smoothstep(0.55,0.8,d)*smoothstep(1.0,0.8,d)*(1.0-vL); if(a<0.02) discard; gl_FragColor=vec4(uLight,a*0.55); }`,
    })
  );
  mesh.frustumCulled = false;
  return { mesh, u };
}

// ---------- Lightning ----------
export class Lightning {
  group = new T.Group();
  flash = 0;
  private next = 4;
  private age = 9;
  private mat = new T.MeshBasicMaterial({ color: new T.Color(14, 16, 26), transparent: true });
  onStrike: (distance: number) => void = () => {};

  strike(cam: T.Vector3) {
    this.group.clear();
    const x = cam.x + 160 + Math.random() * 420, z = (Math.random() - 0.5) * 500;
    const bolt = (from: T.Vector3, to: T.Vector3, radius: number, depth: number) => {
      const pts = [from];
      const n = 14;
      for (let i = 1; i <= n; i++) {
        const p = from.clone().lerp(to, i / n);
        if (i < n) p.add(new T.Vector3((Math.random() - 0.5) * 22, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 22));
        pts.push(p);
        if (depth > 0 && Math.random() < 0.18 && i < n - 2)
          bolt(p, p.clone().add(new T.Vector3((Math.random() - 0.5) * 80, -30 - Math.random() * 50, (Math.random() - 0.5) * 80)), radius * 0.45, depth - 1);
      }
      const curve = new T.CurvePath<T.Vector3>();
      for (let i = 0; i < pts.length - 1; i++) curve.add(new T.LineCurve3(pts[i], pts[i + 1]));
      this.group.add(new T.Mesh(new T.TubeGeometry(curve, pts.length * 3, radius, 3, false), this.mat));
    };
    bolt(new T.Vector3(x + (Math.random() - 0.5) * 80, 340, z), new T.Vector3(x, 0, z), 1.5, 2);
    this.age = 0;
    this.onStrike(Math.hypot(x - cam.x, z));
  }

  update(dt: number, rate: number, cam: T.Vector3) {
    this.next -= dt * rate;
    if (rate > 0 && this.next <= 0) {
      this.next = 2 + Math.random() * 7;
      this.strike(cam);
    }
    this.age += dt;
    const a = this.age;
    this.flash = a < 0.7 ? Math.exp(-a * 7) * (0.55 + 0.45 * Math.sign(Math.sin(a * 55))) : 0;
    this.group.visible = a < 0.35;
    this.mat.opacity = clamp(this.flash * 1.6);
    for (const m of this.group.children as T.Mesh[]) if (a >= 0.7) m.geometry.dispose();
    if (a >= 0.7) this.group.clear();
  }
}

// ---------- Ripple simulation: GPU wave equation on a grid that travels with the car ----------
export class Ripples {
  private a: T.WebGLRenderTarget;
  private b: T.WebGLRenderTarget;
  private u = {
    t: { value: null as T.Texture | null },
    move: { value: new T.Vector2() },
    hit: { value: Array.from({ length: 12 }, () => new T.Vector4()) },
  };
  private quad: FullScreenQuad;
  private rest = 0;
  private last = 0;
  private N = 256;
  private size = 40;

  constructor(private renderer: T.WebGLRenderer) {
    const o = { type: T.HalfFloatType, depthBuffer: false };
    this.a = new T.WebGLRenderTarget(this.N, this.N, o);
    this.b = this.a.clone();
    this.quad = new FullScreenQuad(
      new T.ShaderMaterial({
        uniforms: this.u,
        depthTest: false,
        depthWrite: false,
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`,
        fragmentShader: `uniform sampler2D t; uniform vec2 move; uniform vec4 hit[12]; varying vec2 vUv;
          float at(vec2 q){ return texture2D(t, vUv+move+q).r; }
          void main(){ vec2 e=vec2(1.0/${this.N}.0,0.0); vec2 o=texture2D(t,vUv+move).rg;
            float v=(o.r*2.0-o.g+(at(e)+at(-e)+at(e.yx)+at(-e.yx)-o.r*4.0)*0.3)*0.985;
            for(int i=0;i<12;i++){ vec2 d=(vUv-hit[i].xy)/max(hit[i].z,1e-4); v-=hit[i].w*exp(-dot(d,d)); }
            vec2 k=smoothstep(vec2(0.5),vec2(0.45),abs(vUv-0.5));
            gl_FragColor=vec4(vec2(v,o.r)*k.x*k.y,0.0,1.0); }`,
      })
    );
    U.uRippleWin.value.set(0, 0, this.size, 1 / this.N);
  }

  /** s: distance travelled; wheels: [x, z, strength] */
  update(dt: number, s: number, wheels: [number, number, number][], rain: number) {
    const win = U.uRippleWin.value, cell = this.size / this.N;
    this.rest = Math.min(this.rest + dt * 60, 3);
    if (this.rest >= 1) {
      let ds = s - this.last;
      if (Math.abs(ds) > this.size) ds = 0;
      // snap the window to whole texels so waves stay put on the road
      const texels = Math.round(ds / cell);
      this.last = Math.abs(s - this.last) > this.size ? s : this.last + texels * cell;
      win.x = this.last + 8;
      this.u.move.value.set(texels / this.N, 0);
      this.u.hit.value.forEach((h, i) => {
        const w = wheels[i];
        if (w) h.set((w[0] + s - win.x) / this.size + 0.5, w[1] / this.size + 0.5, 0.0075, w[2]);
        else if (Math.random() < rain) h.set(Math.random(), Math.random(), 0.006, 0.035 + Math.random() * 0.05);
        else h.set(0, 0, 0.001, 0);
      });
      const old = this.renderer.getRenderTarget();
      for (; this.rest >= 1; this.rest--) {
        this.u.t.value = this.a.texture;
        this.renderer.setRenderTarget(this.b);
        this.quad.render(this.renderer);
        [this.a, this.b] = [this.b, this.a];
        this.u.move.value.set(0, 0);
        for (const h of this.u.hit.value) h.w = 0;
      }
      this.renderer.setRenderTarget(old);
    }
    U.tRipple.value = this.a.texture;
  }
}

// ---------- Volumetric smoke: puffs are splatted into a 3D grid which the fog pass raymarches ----------
export const SMOKE = { X: 80, Y: 20, Z: 64, CELL: 0.36 };
export class Smoke {
  private S = new Float32Array(SMOKE.X * SMOKE.Y * SMOKE.Z);
  private D = new Uint8Array(SMOKE.X * SMOKE.Y * SMOKE.Z);
  private puffs: { p: T.Vector3; v: T.Vector3; size: number; life: number; age: number; road: number }[] = [];
  tex: T.Data3DTexture;
  origin = new T.Vector3();
  active = 0;
  private dirty = false;

  constructor() {
    this.tex = new T.Data3DTexture(this.D, SMOKE.X, SMOKE.Y, SMOKE.Z);
    this.tex.format = T.RedFormat;
    this.tex.minFilter = this.tex.magFilter = T.LinearFilter;
    this.tex.unpackAlignment = 1;
    this.tex.needsUpdate = true;
  }

  puff(at: T.Vector3, vx: number, size = 0.45, life = 1.8) {
    this.puffs.push({ p: at.clone(), v: new T.Vector3(vx, 0.5 + Math.random() * 1.4, (Math.random() - 0.5) * 2.4), size: size * (0.6 + 0.8 * Math.random()), life, age: 0, road: 0 });
    if (this.puffs.length > 110) this.puffs.shift();
  }

  update(dt: number, speed: number) {
    const { X, Y, Z, CELL } = SMOKE;
    this.puffs = this.puffs.filter((q) => (q.age += dt) < q.life);
    this.active = this.puffs.length;
    if (!this.active) {
      this.dirty = false;
      return;
    }
    const F = this.origin.set(0, 0, 0);
    for (const q of this.puffs) F.addScaledVector(q.p, 1 / this.active);
    const newest = this.puffs[this.active - 1].p;
    F.lerp(newest, 0.3);
    F.x -= (X * CELL) / 2;
    F.z -= (Z * CELL) / 2;
    F.y = -0.4;
    const S = this.S;
    S.fill(0);
    for (const q of this.puffs) {
      // air drag pulls the smoke from car speed towards the (receding) road speed
      q.v.x += (-speed - q.v.x) * (1 - Math.exp(-dt * 1.4));
      q.v.z *= Math.exp(-dt * 1.5);
      q.p.addScaledVector(q.v, dt);
      const t = q.age / q.life, R = (q.size + 1.5 * Math.sqrt(t)) / CELL, k = Math.min(1, q.age * 10) * (1 - t) ** 1.2;
      const x = (q.p.x - F.x) / CELL - 0.5, y = (q.p.y - F.y) / CELL - 0.5, z = (q.p.z - F.z) / CELL - 0.5;
      const i1 = Math.min(X, x + R), j1 = Math.min(Y, y + R), k1 = Math.min(Z, z + R), inv = 1 / (R * R);
      for (let c = Math.max(0, Math.ceil(z - R)); c < k1; c++)
        for (let b = Math.max(0, Math.ceil(y - R)); b < j1; b++) {
          const rest = 1 - ((b - y) ** 2 + (c - z) ** 2) * inv;
          if (rest <= 0) continue;
          for (let a = Math.max(0, Math.ceil(x - R)); a < i1; a++) {
            const d = rest - (a - x) * (a - x) * inv;
            if (d > 0) S[(c * Y + b) * X + a] += d * d * k;
          }
        }
    }
    const D = this.D;
    for (let i = 0; i < S.length; i++) D[i] = S[i] > 0 ? 255 * (1 - Math.exp(-S[i] * 0.8)) : 0;
    this.tex.needsUpdate = true;
    this.dirty = true;
  }

  get visible() {
    return this.dirty;
  }
}

// ---------- Sparks ----------
export class Sparks {
  points: T.Points;
  private n = 400;
  private pos = new Float32Array(this.n * 3);
  private vel = new Float32Array(this.n * 3);
  private life = new Float32Array(this.n);
  private next = 0;

  constructor() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(this.pos, 3));
    this.pos.fill(-999);
    this.points = new T.Points(g, new T.PointsMaterial({ color: new T.Color(9, 4, 0.8), size: 0.06, blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
    this.points.frustumCulled = false;
  }

  burst(at: T.Vector3, count: number, vx: number) {
    for (let k = 0; k < count; k++) {
      const i = (this.next = (this.next + 1) % this.n);
      this.pos.set([at.x, at.y, at.z], i * 3);
      this.vel.set([vx + (Math.random() - 0.5) * 12, Math.random() * 6, (Math.random() - 0.5) * 9], i * 3);
      this.life[i] = 0.3 + Math.random() * 0.6;
    }
  }

  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k + 1] -= 14 * dt;
      for (let a = 0; a < 3; a++) this.pos[k + a] += this.vel[k + a] * dt;
      if (this.pos[k + 1] < 0.02) {
        this.pos[k + 1] = 0.02;
        this.vel[k + 1] *= -0.4;
      }
      if (this.life[i] <= 0) this.pos[k + 1] = -999;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
