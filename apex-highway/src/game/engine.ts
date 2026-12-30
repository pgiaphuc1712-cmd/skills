import * as T from "three";
import { SunLight } from "three/addons/lights/SunLight.js";
import { flame, world as flameWorld } from "./lib/race.js";
import { PERIOD, U, clamp, lerp, patch, smooth, wrap } from "./shared";
import { makeHeightfield, makeNoise2D } from "./noise";
import { Sky } from "./sky";
import { World } from "./world";
import { Vehicle, animateWheels, headlightDecals, makeTraffic, PAINTS } from "./vehicles";
import { animatePlayer, makePlayerCar, type PlayerCar } from "./playerCar";
import { Lightning, Precipitation, Ripples, Smoke, Sparks, splashes } from "./effects";
import { GRADES, Post } from "./post";
import { PathTracer } from "./pathtracer";
import { Audio } from "./audio";
import { CAMERAS, PLAYER_CAR, QUALITY, Quality, QualityName, WEATHERS, Weather, WeatherName } from "./config";

export type State = "loading" | "menu" | "driving" | "paused" | "over" | "photo";

export type Hud = {
  state: State; speed: number; gear: number; rpm: number; score: number; distance: number; top: number; combo: number; best: number;
  damage: number; nitro: number; fps: number; tris: number; calls: number; scale: number; hour: number; weather: WeatherName;
  quality: QualityName; camera: string; grade: string; message: string; samples: number; overtakes: number;
};

export type Settings = {
  quality: QualityName; q: Quality; weather: WeatherName; hour: number; autoTime: boolean; autoWeather: boolean; grade: number;
  camera: number; muted: boolean; dynamicRes: boolean; color: string; car: string;
};

const tick = () => new Promise<void>((res) => setTimeout(res, 16));
const VMAX = 97, NITRO_VMAX = 118;
const laneZ = (lane: number) => 3.25 + 3.5 * lane;

export class Game {
  state: State = "loading";
  settings: Settings = {
    quality: "High", q: { ...QUALITY.High }, weather: "Partly Cloudy", hour: 16.8, autoTime: false, autoWeather: false, grade: 1,
    camera: 0, muted: false, dynamicRes: true, color: PAINTS[0], car: PLAYER_CAR,
  };
  onHud: (h: Hud) => void = () => {};
  onSettings: (s: Settings) => void = () => {};
  audio = new Audio();

  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.PerspectiveCamera(62, 1, 0.3, 4000);
  private sun = new SunLight(0xffffff, 3);
  private flashLight = new T.HemisphereLight(0xc8d4ff, 0x333844, 0);
  private sky!: Sky;
  private world!: World;
  private post = new Post();
  private rain = new Precipitation(1);
  private flakes = new Precipitation(2);
  private splash = splashes();
  private lightning = new Lightning();
  private ripples!: Ripples;
  private smoke = new Smoke();
  private sparks = new Sparks();
  private player!: PlayerCar;
  private traffic: Vehicle[] = [];
  private decals!: T.InstancedMesh;
  private headlight = new T.SpotLight(0xf1f5ff, 0, 140, 0.48, 0.7, 1.4);
  private lampLights = [new T.PointLight(0xffbb70, 0, 34, 1.6), new T.PointLight(0xffbb70, 0, 34, 1.6)];
  private flames: any[] = [];
  private carBusy = false;
  private bg!: T.Mesh;
  private cube = new T.CubeCamera(0.5, 250, new T.WebGLCubeRenderTarget(128, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }));
  private face = 0;
  private liveOn = { value: 1 };
  private tracer: PathTracer | null = null;
  private orbit = { yaw: 0.75, pitch: 0.16, dist: 6.6, drag: false, x: 0, y: 0 };
  private wx: Weather = { ...WEATHERS["Partly Cloudy"] };
  private skyJob: Generator | null = null;
  private skyKey = "";
  private skyTimer = 0;
  private weatherTimer = 40;

  // car state
  private s = 0;
  private v = 40;
  private z = laneZ(1);
  private vz = 0;
  private steer = 0;
  private nitro = 1;
  private boosting = false;
  private damage = 0;
  private invuln = 0;
  private shake = 0;
  private score = 0;
  private dist = 0;
  private top = 0;
  private combo = 0;
  private comboTime = 0;
  private overtakes = 0;
  private best = +(localStorage.getItem("apex-best") ?? 0);
  private message = "";
  private messageTime = 0;
  private gear = 1;
  private rpm = 0.3;
  private autoLane = 1;
  private keys = new Set<string>();
  private touch = new Set<string>();

  private time = 0;
  private last = 0;
  private raf = 0;
  private hudTimer = 0;
  private frames = 0;
  private fpsTime = 0;
  private fps = 60;
  private autoScale = 1;
  private slow = 0;
  private info = { tris: 0, calls: 0 };
  private disposers: (() => void)[] = [];
  private dead = false;

  constructor(private container: HTMLElement) {
    this.renderer = new T.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);
    // start light on software or old integrated GPUs
    const gl = this.renderer.getContext();
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
    const coarse = matchMedia("(pointer: coarse)").matches;
    const start: QualityName = /swiftshader|llvmpipe|software/i.test(gpu) ? "Low" : coarse || /intel.*(hd|uhd) graphics/i.test(gpu) ? "Medium" : "High";
    this.settings.quality = start;
    this.settings.q = { ...QUALITY[start] };
    this.renderer.domElement.style.cssText = "width:100%;height:100%;display:block;touch-action:none";
  }

  async init(progress: (p: number, label: string) => void) {
    const step = async (p: number, label: string) => {
      progress(p, label);
      await tick();
    };
    await step(0.05, "Eroding terrain");
    U.tNoise.value = makeNoise2D();
    U.tHeight.value = makeHeightfield();
    await step(0.12, "Scattering the atmosphere");
    this.sky = new Sky(this.renderer);
    this.ripples = new Ripples(this.renderer);
    await step(0.22, "Growing forests & building the highway");
    this.world = new World();
    this.scene.add(this.world.group);
    await step(0.4, "Sculpting your car");
    this.player = await makePlayerCar(this.settings.car);
    this.scene.add(this.player.obj);
    this.reflective(this.player.obj);
    await step(0.55, "Filling the road with traffic");
    this.traffic = await makeTraffic(async (f) => step(0.55 + f * 0.32, "Filling the road with traffic"));
    for (const t of this.traffic) {
      this.scene.add(t.obj);
      this.post.addDynamic(t.obj);
    }
    this.post.addDynamic(this.player.obj);
    this.resetTraffic();

    this.decals = headlightDecals(this.traffic.length);
    this.sun.castShadow = true;
    this.sun.shadow.radius = 2.2;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.camera.far = 150;
    this.scene.add(this.sun, this.flashLight, this.decals, this.rain.mesh, this.flakes.mesh, this.splash.mesh, this.lightning.group, this.sparks.points, ...this.lampLights);
    this.headlight.position.set(2.1, 0.75, 0);
    this.headlight.target.position.set(30, -0.5, 0);
    this.player.obj.add(this.headlight, this.headlight.target);
    for (const p of this.player.pipes) {
      const f = flame({ length: 1.4, radius: 0.13 });
      f.position.set(p[0], p[1], p[2]);
      this.player.obj.add(f);
      this.flames.push(f);
    }
    // sky background drawn from the cloud pass
    this.bg = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        uniforms: { tSky: { value: this.sky.rt.texture } },
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,1.0,1.0); }`,
        fragmentShader: `uniform sampler2D tSky; varying vec2 vUv; void main(){ gl_FragColor=vec4(texture2D(tSky,vUv).rgb,1.0); }`,
        depthWrite: false,
      })
    );
    this.bg.frustumCulled = false;
    this.bg.renderOrder = -1000;
    this.scene.add(this.bg);
    this.lightning.onStrike = (d) => this.audio.thunder(d);

    await step(0.9, "Lighting the sky");
    this.wx = { ...WEATHERS[this.settings.weather] };
    U.uWet.value = this.wx.wet;
    this.startSky();
    while (!this.skyJob!.next().done) {}
    this.skyJob = null;
    this.sky.buildEnvironment(this.scene);
    this.bindInput();
    this.applyQuality();
    this.resize();
    await step(0.95, "Compiling shaders");
    this.updateCamera(0.016);
    await this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
    if (this.dead) return;
    this.state = "menu";
    progress(1, "Ready");
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  // ---------------- public controls ----------------
  set(patchSettings: Partial<Settings>) {
    const st = this.settings;
    const before = st.quality, colour = st.color;
    Object.assign(st, patchSettings);
    if (patchSettings.quality && patchSettings.quality !== before) st.q = { ...QUALITY[st.quality] };
    if (patchSettings.quality || patchSettings.q) this.applyQuality();
    if (st.color !== colour) this.repaint(st.color);
    if (patchSettings.muted !== undefined) this.audio.mute(st.muted);
    if (patchSettings.weather) this.weatherTimer = 45;
    this.tracer?.reset();
    this.onSettings({ ...st, q: { ...st.q } });
  }

  drive() {
    this.audio.start();
    this.audio.mute(this.settings.muted);
    this.exitPhoto();
    this.s = this.s % PERIOD;
    this.v = 45;
    this.z = laneZ(1);
    this.vz = 0;
    this.damage = 0;
    this.nitro = 1;
    this.score = this.dist = this.top = this.combo = this.overtakes = 0;
    this.invuln = 2;
    this.resetTraffic();
    this.state = "driving";
    this.say("GO FLAT OUT!");
  }

  pause(p?: boolean) {
    if (this.state === "driving" && p !== false) this.state = "paused";
    else if (this.state === "paused" && p !== true) this.state = "driving";
    this.keys.clear();
    this.touch.clear();
  }

  toMenu() {
    this.exitPhoto();
    this.state = "menu";
    this.damage = 0;
  }

  photo() {
    if (this.state === "photo") {
      this.state = this.returnTo;
      this.exitPhoto();
      return;
    }
    if (this.state === "loading") return;
    this.returnTo = this.state === "driving" ? "paused" : this.state;
    this.state = "photo";
    this.tracer = new PathTracer(this.player.obj, this.sky.lut);
  }
  private returnTo: State = "menu";

  private exitPhoto() {
    this.tracer?.dispose();
    this.tracer = null;
  }

  press(key: string, down: boolean) {
    if (down) this.touch.add(key);
    else this.touch.delete(key);
  }

  private say(m: string) {
    this.message = m;
    this.messageTime = 1.6;
  }

  /** Swaps the hero car (menu or driving). Removes the old model, attaches the new one with its headlights and exhausts. */
  async setCar(id: string) {
    if (this.carBusy || !this.player || id === this.settings.car) return;
    this.carBusy = true;
    try {
      const next = await makePlayerCar(id);
      const old = this.player;
      old.obj.remove(this.headlight, this.headlight.target);
      this.post.removeDynamic(old.obj);
      this.scene.remove(old.obj);
      for (const f of this.flames) f.removeFromParent();
      this.flames = [];
      this.player = next;
      this.scene.add(next.obj);
      this.reflective(next.obj);
      this.post.addDynamic(next.obj);
      next.obj.add(this.headlight, this.headlight.target);
      for (const p of next.pipes) {
        const f = flame({ length: 1.4, radius: 0.13 });
        f.position.set(p[0], p[1], p[2]);
        next.obj.add(f);
        this.flames.push(f);
      }
      this.set({ car: id });
    } finally {
      this.carBusy = false;
    }
  }

  private repaint(color: string) {
    this.player.obj.traverse((o) => {
      const m = (o as T.Mesh).material as T.MeshPhysicalMaterial;
      if (m && (o as T.Mesh).geometry.getAttribute("tag")) m.color.set(color);
    });
  }

  /** Live cube-map reflections for the hero car (one face per frame). */
  private reflective(root: T.Object3D) {
    const cubeTex = { value: this.cube.renderTarget.texture };
    root.traverse((o) => {
      const m = (o as T.Mesh).material as T.MeshStandardMaterial;
      if (!m?.isMeshStandardMaterial || m.userData.live || m.roughness > 0.5) return;
      m.userData.live = true;
      patch(m, "live", (s) => {
        s.uniforms.rcLive = cubeTex;
        s.uniforms.uLive = this.liveOn;
        s.fragmentShader = s.fragmentShader.replace(
          "#include <envmap_physical_pars_fragment>",
          `#include <envmap_physical_pars_fragment>
          uniform samplerCube rcLive; uniform float uLive;
          vec3 rcRadiance(vec3 v, vec3 n, float r){ vec3 d = transformDirectionByInverseViewMatrix(reflect(-v,n), viewMatrix);
            return mix(getIBLRadiance(v,n,r), min(textureLod(rcLive, d, r*(1.7-0.7*r)*7.0).rgb, 6.0), uLive); }
          #define getIBLRadiance rcRadiance`
        );
      });
      m.needsUpdate = true;
    });
  }

  private renderReflection() {
    const c = this.cube;
    if (c.coordinateSystem !== this.renderer.coordinateSystem) {
      c.coordinateSystem = this.renderer.coordinateSystem;
      c.updateCoordinateSystem();
    }
    c.position.set(0, 0.9, this.z);
    c.updateMatrixWorld(true);
    const far = this.traffic.filter((t) => Math.abs(t.s - this.s) > 45).map((t) => t.obj);
    const hide = [this.player.obj, this.bg, this.rain.mesh, this.flakes.mesh, this.splash.mesh, ...far];
    const was = hide.map((o) => o.visible);
    hide.forEach((o) => (o.visible = false));
    this.scene.background = this.scene.environment;
    this.renderer.setRenderTarget(c.renderTarget as any, this.face);
    this.renderer.render(this.scene, c.children[this.face] as T.Camera);
    this.scene.background = null;
    hide.forEach((o, i) => (o.visible = was[i]));
    this.face = (this.face + 1) % 6;
  }

  private applyQuality() {
    const q = this.settings.q;
    if (!this.world) return;
    this.world.setQuality(q);
    if (this.sun.shadow.mapSize.x !== q.shadow) {
      this.sun.shadow.mapSize.setScalar(q.shadow);
      this.sun.shadow.map?.dispose();
      (this.sun.shadow as any).map = null;
    }
    this.liveOn.value = q.reflections ? 1 : 0;
    U.uPOM.value = q.pom ? 1 : 0;
    this.sky.u.uSteps.value = q.cloudSteps;
    this.autoScale = 1;
    this.resize();
  }

  private resize = () => {
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    const q = this.settings.q;
    // cap total pixels so 4K screens stay playable
    const cap = this.settings.quality === "Ultra" ? 4.2e6 : 2.3e6;
    const ratio = Math.min(Math.min(devicePixelRatio, 2) * q.scale, Math.sqrt(cap / (w * h))) * this.autoScale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.setSize(Math.floor(w * ratio), Math.floor(h * ratio), q.msaa);
  };

  private bindInput() {
    const on = (t: Window | HTMLElement, type: string, fn: (e: any) => void) => {
      t.addEventListener(type, fn);
      this.disposers.push(() => t.removeEventListener(type, fn));
    };
    on(window, "resize", this.resize);
    on(window, "keydown", (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "SELECT") return;
      if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
      this.keys.add(e.code);
      if (e.repeat) return;
      const st = this.settings;
      if (e.code === "KeyC") this.set({ camera: (st.camera + 1) % CAMERAS.length });
      if (e.code === "KeyT") this.set({ hour: (Math.floor(st.hour / 3) * 3 + 3) % 24 });
      if (e.code === "KeyY") {
        const names = Object.keys(WEATHERS) as WeatherName[];
        this.set({ weather: names[(names.indexOf(st.weather) + 1) % names.length] });
      }
      if (e.code === "KeyG") {
        const names = Object.keys(QUALITY) as QualityName[];
        this.set({ quality: names[(names.indexOf(st.quality) + 1) % names.length] });
      }
      if (e.code === "KeyV") this.set({ grade: (st.grade + 1) % GRADES.length });
      if (e.code === "KeyP") this.photo();
      if (e.code === "KeyM") this.set({ muted: !st.muted });
      if (e.code === "KeyL") this.lightning.strike(this.camera.position);
      if (e.code === "Escape") {
        if (this.state === "photo") this.photo();
        else this.pause();
      }
      if (e.code === "Enter" && (this.state === "menu" || this.state === "over")) this.drive();
    });
    on(window, "keyup", (e: KeyboardEvent) => this.keys.delete(e.code));
    on(window, "blur", () => this.keys.clear());
    const el = this.renderer.domElement, o = this.orbit;
    on(el, "pointerdown", (e: PointerEvent) => {
      o.drag = true;
      o.x = e.clientX;
      o.y = e.clientY;
    });
    on(window, "pointerup", () => (o.drag = false));
    on(window, "pointermove", (e: PointerEvent) => {
      if (!o.drag || this.state !== "photo") return;
      o.yaw += (e.clientX - o.x) * 0.006;
      o.pitch = clamp(o.pitch + (e.clientY - o.y) * 0.004, 0.02, 1.3);
      o.x = e.clientX;
      o.y = e.clientY;
      this.tracer?.reset();
    });
    on(el, "wheel", (e: WheelEvent) => {
      if (this.state !== "photo") return;
      e.preventDefault();
      o.dist = clamp(o.dist * (1 + e.deltaY * 0.001), 3.5, 14);
      this.tracer?.reset();
    });
  }

  private held(...k: string[]) {
    return k.some((c) => this.keys.has(c) || this.touch.has(c));
  }

  // ---------------- simulation ----------------
  private resetTraffic() {
    const n = this.traffic.length;
    this.traffic
      .map((t, i) => [t, (i * 7) % n] as const)
      .forEach(([t, k]) => {
        t.oncoming = k % 3 === 2;
        t.lane = (k * 5) % 4;
        const x = 45 + k * (620 / n) + Math.random() * 14;
        t.s = this.s + x * (t.oncoming ? 1 : 1);
        this.setupVehicle(t);
      });
  }

  private setupVehicle(t: Vehicle) {
    const truck = t.length > 8;
    if (truck && !t.oncoming) t.lane = 2 + Math.floor(Math.random() * 2);
    t.base = t.oncoming ? -(24 + Math.random() * 12) : truck ? 22 + Math.random() * 4 : 40 - t.lane * 4 + Math.random() * 6;
    t.speed = t.base;
    t.z = (t.oncoming ? -1 : 1) * laneZ(t.lane);
    t.passed = t.s < this.s;
    t.changeIn = 4 + Math.random() * 12;
    t.obj.rotation.set(0, t.oncoming ? Math.PI : 0, 0);
  }

  private free(lane: number, s: number, oncoming: boolean, self: Vehicle, gap: number) {
    return !this.traffic.some((o) => o !== self && o.oncoming === oncoming && o.lane === lane && Math.abs(o.s - s) < gap + (o.length + self.length) / 2);
  }

  private updateTraffic(dt: number) {
    const m = new T.Matrix4(), q = new T.Quaternion(), one = new T.Vector3(1, 1, 1), pos = new T.Vector3(), up = new T.Vector3(0, 1, 0);
    this.traffic.forEach((t, i) => {
      let x = t.s - this.s;
      // recycle
      const behind = x < -70, ahead = x > 720;
      if (behind || ahead) {
        t.lane = Math.floor(Math.random() * 4);
        const fromBehind = !t.oncoming && ahead && this.v < 30;
        for (let tries = 0; tries < 6; tries++) {
          x = fromBehind ? -55 - Math.random() * 12 : 280 + Math.random() * 420;
          if (t.length > 8 && !t.oncoming) t.lane = 2 + Math.floor(Math.random() * 2);
          if (this.free(t.lane, this.s + x, t.oncoming, t, 30)) break;
          t.lane = (t.lane + 1) % 4;
        }
        t.s = this.s + x;
        this.setupVehicle(t);
        if (fromBehind) t.passed = true;
      }
      if (!t.oncoming) {
        // follow the leader, respect the player
        let target = t.base;
        for (const o of this.traffic) {
          if (o === t || o.oncoming || Math.abs(o.z - t.z) > 2.2) continue;
          const gap = o.s - t.s - (o.length + t.length) / 2;
          if (o.s > t.s && gap < 28) target = Math.min(target, gap < 6 ? o.speed * 0.85 : o.speed);
        }
        if (x < 0 && x > -35 && Math.abs(this.z - t.z) < 2.3) target = Math.min(target, Math.max(0, this.v - (x > -12 ? 6 : 0)));
        t.speed += clamp(target - t.speed, -18 * dt, 4 * dt);
        t.changeIn -= dt;
        if (t.changeIn < 0) {
          t.changeIn = 5 + Math.random() * 10;
          const next = clamp(t.lane + (Math.random() < 0.5 ? -1 : 1), t.length > 8 ? 2 : 0, 3);
          const nearPlayer = x > -40 && x < 45;
          if (next !== t.lane && !nearPlayer && this.free(next, t.s, false, t, 18)) t.lane = next;
        }
      }
      const tz = (t.oncoming ? -1 : 1) * laneZ(t.lane);
      const dz = clamp(tz - t.z, -1.7 * dt, 1.7 * dt);
      t.z += dz;
      t.s += t.speed * dt;
      x = t.s - this.s;
      t.obj.position.set(x, 0, t.z);
      t.obj.rotation.y = (t.oncoming ? Math.PI : 0) - (dt > 0 ? Math.atan2(dz / dt, Math.max(8, Math.abs(t.speed))) : 0);
      t.obj.visible = x < 480 && x > -60;
      this.detail(t, x);
      animateWheels(t, Math.abs(t.speed) * dt, 0);
      const front = t.oncoming ? -t.length / 2 : t.length / 2;
      this.decals.setMatrixAt(i, m.compose(pos.set(x + front, 0.035, t.z), q.setFromAxisAngle(up, t.oncoming ? Math.PI : 0), one));
      if (this.state === "driving" && !t.oncoming) this.interact(t, x);
    });
    this.decals.instanceMatrix.needsUpdate = true;
  }

  /** Level of detail for traffic: coarse bodies far away, shadows only nearby. */
  private detail(t: Vehicle, x: number) {
    if (!t.meshes) {
      t.meshes = [];
      t.obj.traverse((o) => (o as T.Mesh).isMesh && t.meshes!.push(o as T.Mesh));
    }
    const d = Math.abs(x);
    if (t.lod) {
      t.lod.body.geometry = d < 55 ? t.lod.near : t.lod.far;
      for (const w of t.lod.wheelsOnly) w.visible = d < 170;
    }
    const cast = x > -25 && x < 75;
    for (const m of t.meshes) m.castShadow = cast;
  }

  private interact(t: Vehicle, x: number) {
    const dz = this.z - t.z, lx = (4.5 + t.length) / 2, lz = (1.95 + t.width) / 2;
    if (Math.abs(x) < lx && Math.abs(dz) < lz) {
      const closing = Math.abs(this.v - t.speed);
      const sideSwipe = lx - Math.abs(x) > (lz - Math.abs(dz)) * 2.2;
      if (sideSwipe) {
        this.z = t.z + Math.sign(dz || 1) * lz;
        this.vz = Math.sign(dz || 1) * 3;
      } else if (x > 0) {
        t.s = this.s + lx + 0.15;
        t.speed = Math.max(t.speed, this.v * 0.75);
        this.v = Math.min(this.v, t.speed * 0.8);
      } else {
        t.s = this.s - lx - 0.15;
        t.speed = Math.min(t.speed, this.v);
      }
      if (this.invuln <= 0) {
        const force = clamp(closing / 45 + (sideSwipe ? 0.12 : 0.15));
        this.damage = Math.min(100, this.damage + 6 + force * 26);
        this.invuln = 0.7;
        this.shake = 0.4 + force;
        this.combo = 0;
        this.audio.crash(force);
        this.say("CRASH!");
        const at = new T.Vector3(Math.sign(x) * 2.1, 0.6, (this.z + t.z) / 2);
        this.sparks.burst(at, 60, -this.v * 0.3);
        for (let i = 0; i < 14; i++) this.smoke.puff(at, -this.v * 0.4, 0.6, 2.2);
      }
    }
    if (!t.passed && x < -lx * 0.5) {
      t.passed = true;
      this.overtakes++;
      const gap = Math.abs(dz) - lz, rel = this.v - t.speed;
      if (gap < 1.7 && gap > 0 && rel > 14 && this.invuln <= 0) {
        this.combo++;
        this.comboTime = 4;
        const pts = Math.round((100 + rel * 4 + (gap < 0.7 ? 150 : 0)) * this.combo);
        this.score += pts;
        this.nitro = Math.min(1, this.nitro + 0.2);
        this.say(`${gap < 0.7 ? "INSANE" : "NEAR MISS"} +${pts}`);
        this.audio.whoosh();
      } else this.score += 40;
    }
  }

  private updateCar(dt: number) {
    const driving = this.state === "driving", over = this.state === "over";
    let throttle = 0, brake = 0, want = 0, boost = false, hand = false;
    if (driving) {
      throttle = this.held("KeyW", "ArrowUp") ? 1 : 0;
      brake = this.held("KeyS", "ArrowDown") ? 1 : 0;
      want = (this.held("KeyD", "ArrowRight") ? 1 : 0) - (this.held("KeyA", "ArrowLeft") ? 1 : 0);
      boost = this.held("ShiftLeft", "ShiftRight") && this.nitro > 0.02;
      hand = this.held("Space");
    } else if (!over) {
      // attract mode: weave through traffic
      const blocked = (lane: number) => this.traffic.reduce((m, t) => (!t.oncoming && Math.abs(t.z - laneZ(lane)) < 2.4 && t.s - this.s > -10 ? Math.min(m, t.s - this.s - t.length / 2) : m), 999);
      if (blocked(this.autoLane) < 60) {
        const options = [this.autoLane - 1, this.autoLane + 1].filter((l) => l >= 0 && l < 4).sort((a, b) => blocked(b) - blocked(a));
        if (options.length && blocked(options[0]) > blocked(this.autoLane)) this.autoLane = options[0];
      }
      const target = blocked(this.autoLane) < 14 ? 18 : blocked(this.autoLane) < 35 ? 34 : 52;
      throttle = this.v < target ? 0.7 : 0;
      brake = this.v > target + 4 ? 0.7 : 0;
      want = clamp((laneZ(this.autoLane) - this.z) * 0.35 - this.vz * 0.2, -0.6, 0.6);
    } else brake = 0.6;

    this.boosting = boost;
    const wet = U.uWet.value, snow = U.uSnow.value;
    const grip = lerp(lerp(8.5, 5, wet), 2.8, snow) * (hand ? 0.3 : 1);
    const broken = 1 - this.damage * 0.0022;
    const vmax = (boost ? NITRO_VMAX : VMAX) * broken;
    const acc = throttle * (17 * Math.max(0, 1 - (this.v / vmax) ** 2) + 1.2) * (1 - snow * 0.25) + (boost ? 13 * Math.max(0, 1 - this.v / vmax) + 4 : 0);
    const drag = 0.6 + this.v * 0.012 + (this.v > vmax ? 6 : 0) + (hand ? 9 : 0);
    this.v = Math.max(0, this.v + (acc - brake * (30 - snow * 14 - wet * 6) - drag) * dt);
    this.nitro = clamp(this.nitro + (boost ? -dt / 4.5 : dt / 30));

    this.steer += (want - this.steer) * Math.min(1, dt * (want ? 7 : 10));
    const lateral = this.steer * Math.min(this.v, 45) * (0.27 - smooth(40, 100, this.v) * 0.04);
    this.vz += (lateral - this.vz) * Math.min(1, dt * grip);
    this.vz -= U.uBend.value.x * this.v * this.v * dt * 0.8; // centrifugal drift in bends
    this.z += this.vz * dt;
    const lo = 1.72, hi = 17.35;
    if (this.z < lo || this.z > hi) {
      this.z = clamp(this.z, lo, hi);
      if (this.v > 8) {
        const at = new T.Vector3(Math.random() * 2 - 1, 0.45, this.z < 9 ? this.z - 1 : this.z + 1);
        this.sparks.burst(at, 3, -this.v * 0.35);
        if (driving) {
          this.damage = Math.min(100, this.damage + dt * (3 + Math.abs(this.vz) * 6));
          this.combo = 0;
          this.shake = Math.max(this.shake, 0.18);
        }
        this.v *= 1 - dt * 0.35;
      }
      this.vz *= -0.25;
    }
    this.s += this.v * dt;

    // gearbox
    const kmh = this.v * 3.6;
    const gears = [0, 70, 115, 165, 215, 270, 325, 440];
    while (this.gear < 7 && kmh > gears[this.gear]) this.gear++;
    while (this.gear > 1 && kmh < gears[this.gear - 1] - 12) this.gear--;
    const lowG = this.gear === 1 ? 0 : gears[this.gear - 1] - 30;
    this.rpm += (clamp(0.18 + ((kmh - lowG) / (gears[this.gear] - lowG)) * 0.8 + throttle * 0.04) - this.rpm) * Math.min(1, dt * 12);

    // pose
    const car = this.player.obj;
    car.position.set(0, 0, this.z);
    const slip = hand ? this.steer * 0.3 : 0;
    car.rotation.set(this.steer * clamp(this.v / 60) * 0.028, -Math.atan2(this.vz, Math.max(this.v, 16)) - slip, (throttle * 0.006 - brake * 0.012) * clamp(this.v / 20), "YXZ");
    animatePlayer(this.player, this.v * dt, -this.steer * 0.3 * (1 - smooth(10, 80, this.v) * 0.75));
    for (const f of this.flames) f.power.value = boost ? 1 : 0;

    // tyre smoke and spray
    const skidding = this.v > 14 && (hand || (brake > 0.5 && this.v > 40) || Math.abs(this.vz) > 9.5);
    const launch = throttle > 0.5 && this.v < 14 && driving;
    if ((skidding || launch) && wet < 0.4 && snow < 0.3) for (const side of [-0.82, 0.82]) this.smoke.puff(new T.Vector3(-1.4, 0.25, this.z + side), -this.v * 0.55, 0.4, 1.6);
    if (this.v > 18 && (wet > 0.6 || snow > 0.5) && Math.random() < dt * 34) this.smoke.puff(new T.Vector3(-2.4, 0.3, this.z + (Math.random() - 0.5) * 1.6), -this.v * 0.6, 0.35, 0.75);
    if (this.damage > 55 && Math.random() < dt * (this.damage - 40) * 0.5) this.smoke.puff(new T.Vector3(1.7, 0.8, this.z), -this.v * 0.5, 0.3, 1.5);

    if (driving) {
      this.dist += this.v * dt;
      this.score += this.v * dt * (this.v > 55 ? (this.v > 80 ? 3 : 1.8) : 0.6) * (boost ? 1.5 : 1);
      this.top = Math.max(this.top, kmh);
      this.comboTime -= dt;
      if (this.comboTime < 0) this.combo = 0;
      if (this.damage >= 100) {
        this.state = "over";
        this.best = Math.max(this.best, Math.round(this.score));
        localStorage.setItem("apex-best", String(this.best));
      }
    }
    return { throttle, skid: skidding ? 1 : 0 };
  }

  // ---------------- weather & sky ----------------
  private startSky() {
    const w = this.wx;
    this.skyJob = this.sky.compute(this.settings.hour, w.cover, w.dark, clamp(w.fog * 55), w.turbidity, w.sand > 0.02 ? new T.Color(0.72, 0.45, 0.2) : null, w.sand * 0.85);
    this.skyKey = this.key();
  }
  private key() {
    const w = this.wx;
    return [this.settings.hour.toFixed(1), w.cover.toFixed(2), w.dark.toFixed(2), w.fog.toFixed(4), w.turbidity.toFixed(1), w.sand.toFixed(1)].join();
  }

  private updateWeather(dt: number) {
    const st = this.settings;
    if (st.autoTime) {
      st.hour = (st.hour + dt / 18) % 24;
    }
    if (st.autoWeather && this.state !== "photo") {
      this.weatherTimer -= dt;
      if (this.weatherTimer < 0) {
        const names = Object.keys(WEATHERS) as WeatherName[];
        this.set({ weather: names[Math.floor(Math.random() * names.length)] });
      }
    }
    const target = WEATHERS[st.weather] as Weather;
    const k = 1 - Math.exp(-dt * 0.9);
    for (const key of Object.keys(target) as (keyof Weather)[]) if (key !== "icon") (this.wx[key] as number) = lerp(this.wx[key] as number, target[key] as number, k);
    const w = this.wx;
    U.uWet.value = lerp(U.uWet.value, w.wet, 1 - Math.exp(-dt * 0.7));
    U.uSnow.value = lerp(U.uSnow.value, w.snowCover, 1 - Math.exp(-dt * 0.55));
    U.uRain.value = w.rain;
    U.uWind.value = w.wind;

    this.skyTimer -= dt;
    if (!this.skyJob && this.skyTimer <= 0 && this.key() !== this.skyKey) this.startSky();
    if (this.skyJob && this.skyJob.next().done) {
      this.skyJob = null;
      this.sky.buildEnvironment(this.scene);
      this.skyTimer = 0.15;
    }

    this.lightning.update(dt, w.lightning, this.camera.position);
    U.uFlash.value = this.lightning.flash;
    this.flashLight.intensity = this.lightning.flash * 2.2;

    const night = U.uNight.value;
    this.sun.position.copy(U.uSunDir.value);
    this.sun.color.copy(U.uSunColor.value);
    this.sun.intensity = 1;
    this.scene.environmentIntensity = 1;

    const q = this.settings.q.particles;
    const day = 1 - night;
    const lum = 0.25 + day * 0.75;
    const col = new T.Color();
    // rain
    this.rain.set(w.rain * 14000 * q, -w.wind * 3, -22, w.wind * 4, 0.0085, 0.016, col.setRGB(0.55 * lum, 0.62 * lum, 0.75 * lum).multiplyScalar(1 + this.lightning.flash * 4), 0.42, 0, false);
    // snow / hail / sand share the second system
    if (w.hail > 0.05) this.flakes.set(w.hail * 2600 * q, -w.wind * 4, -28, 2, 0.028, 0.004, col.setRGB(0.85 * lum, 0.9 * lum, lum), 0.95, 0.05, true);
    else if (w.sand > 0.05) this.flakes.set(w.sand * 9000 * q, -18, -1, 9, 0.014, 0.012, col.setRGB(0.62 * lum, 0.4 * lum, 0.18 * lum), 0.5, 0.8, false);
    else this.flakes.set(w.snow * 13000 * q, -w.wind * 9, -2.2 - w.wind, w.wind * 3, 0.032, 0.0015, col.setRGB(0.85 * lum + 0.05, 0.88 * lum + 0.05, 0.95 * lum + 0.07), 0.85, 0.7, true);
    this.rain.update(dt, this.camera, this.v);
    this.flakes.update(dt, this.camera, this.v);
    (this.splash.mesh.geometry as T.InstancedBufferGeometry).instanceCount = Math.floor(Math.max(w.rain, w.hail * 0.5) * 900 * q);
    this.splash.u.uLight.value.setRGB(0.45 * lum, 0.52 * lum, 0.62 * lum);
  }

  private updateCamera(dt: number) {
    const cam = this.camera, st = this.settings;
    const speed = this.v / NITRO_VMAX;
    this.shake *= Math.exp(-dt * 5);
    const jit = (this.shake * 0.12 + speed * speed * 0.012) * (this.state === "paused" ? 0 : 1);
    const sx = (Math.sin(this.time * 47) + Math.sin(this.time * 31)) * 0.5 * jit, sy = Math.sin(this.time * 59) * jit;
    let fov = 58 + speed * 16 + (this.boosting ? 7 : 0);
    const mode = this.state === "menu" || this.state === "over" ? 4 : st.camera;
    const look = new T.Vector3();
    if (mode === 0 || mode === 1) {
      const low = mode === 1;
      cam.position.set(low ? -5.6 : -6.8 - speed * 0.6, low ? 1.15 : 2.15, lerp(cam.position.z, this.z - this.vz * 0.06, Math.min(1, dt * 9)));
      look.set(8, low ? 0.85 : 0.85, this.z);
    } else if (mode === 2) {
      cam.position.set(0.62, 1.14, this.z);
      look.set(20, 0.7, this.z + this.vz * 0.35);
    } else if (mode === 3) {
      cam.position.set(2.35, 0.55, this.z);
      look.set(22, 0.55, this.z + this.vz * 0.35);
      fov += 8;
    } else {
      const shot = Math.floor(this.time / 9) % 3, t = (this.time % 9) / 9;
      if (shot === 0) cam.position.set(6.8 - t * 3, 0.75 + t * 0.3, this.z + (this.z > 9 ? -1 : 1) * (4.2 - t));
      else if (shot === 1) cam.position.set(-5 - t * 2, 1.5 + t * 1.6, this.z + (this.z > 9 ? -1 : 1) * 3.2);
      else {
        const a = 0.4 + t * 1.2;
        cam.position.set(Math.cos(a) * 7, 1.3, this.z + (this.z > 9 ? -1 : 1) * Math.sin(a) * 6);
      }
      cam.position.z = clamp(cam.position.z, 0.9, 18);
      look.set(0.2, 0.65, this.z);
      fov = 42;
    }
    cam.position.y += sy;
    cam.position.z += sx;
    cam.fov = cam.aspect < 1 ? fov + 18 : fov;
    // on the title screen, frame the car to the right of the headline
    const W = 1000, H = 1000 / cam.aspect;
    if (this.state === "menu" && cam.aspect > 1.2) cam.setViewOffset(W, H, -W * 0.17, H * 0.09, W, H);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    cam.lookAt(look);
    cam.updateMatrixWorld();
    return mode;
  }

  // ---------------- main loop ----------------
  private loop = (now: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.loop);
    const raw = Math.max(0.001, (now - this.last) / 1000);
    this.last = now;
    const dt = Math.min(0.05, raw);
    this.frame(dt, raw);
  };

  private frame(dt: number, raw: number) {
    const st = this.settings, q = st.q, r = this.renderer;
    this.frames++;
    this.fpsTime += raw;
    if (this.fpsTime > 1.5) {
      this.fps = this.frames / this.fpsTime;
      this.frames = 0;
      this.fpsTime = 0;
      // dynamic resolution keeps the game smooth
      if (st.dynamicRes && (this.state === "driving" || this.state === "menu")) {
        // still too slow at the lowest resolution: step the whole preset down
        this.slow = this.fps < 32 && this.autoScale <= 0.66 ? this.slow + 1 : 0;
        if (this.slow >= 3 && st.quality !== "Low") {
          this.slow = 0;
          const names = Object.keys(QUALITY) as QualityName[];
          this.set({ quality: names[names.indexOf(st.quality) - 1] });
          this.say("Graphics lowered for smoothness");
        }
        const next = this.fps < 44 ? Math.max(0.55, this.autoScale - 0.1) : this.fps > 57 ? Math.min(1, this.autoScale + 0.05) : this.autoScale;
        if (next !== this.autoScale) {
          this.autoScale = next;
          this.resize();
        }
      }
    }
    r.info.reset();

    if (this.state === "photo" && this.tracer) {
      const o = this.orbit;
      const cam = this.camera;
      cam.fov = 36;
      cam.clearViewOffset();
      cam.position.set(Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist, Math.sin(o.pitch) * o.dist + 0.55, Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist);
      cam.lookAt(0, 0.6, 0);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      const size = r.getDrawingBufferSize(new T.Vector2());
      const k = Math.min(1, Math.sqrt(9e5 / (size.x * size.y)));
      const night = U.uNight.value;
      this.tracer.render(r, cam, Math.floor(size.x * k), Math.floor(size.y * k), U.uSunDir.value, U.uSunColor.value, o.dist - 1.1, 0.045, 1 + night * 0.5);
      this.emit(dt);
      return;
    }

    const paused = this.state === "paused";
    const sim = paused ? 0 : dt;
    this.time += sim;
    U.uTime.value = this.time % 3600;
    flameWorld.time.value = U.uTime.value;
    const before = this.s;
    let input = { throttle: 0, skid: 0 };
    if (!paused) {
      this.invuln -= dt;
      this.messageTime -= dt;
      input = this.updateCar(dt);
      this.updateTraffic(dt);
    }
    this.updateWeather(dt); // weather keeps evolving while paused so changes preview live
    const scroll = wrap(this.s, 0, PERIOD);
    U.uScroll.value = scroll;
    // road curvature drifts slowly
    U.uBend.value.set(0.00009 * Math.sin(this.s / 720) + 0.00005 * Math.sin(this.s / 291 + 1.7), 0.000022 * Math.sin(this.s / 533));
    const mode = this.updateCamera(sim);
    this.world.update(scroll, this.camera);

    const night = U.uNight.value;
    const gloom = clamp(this.wx.dark + this.wx.fog * 30);
    this.headlight.intensity = Math.max(night, gloom * 0.5) * 260;
    const lampS = Math.round((this.s + 12) / 40) * 40;
    this.lampLights.forEach((l, i) => {
      l.position.set(lampS - i * 40 - this.s, 8.8, 4.3);
      l.intensity = night * 40;
    });

    this.smoke.update(sim, this.v);
    this.sparks.update(sim);
    if (sim > 0) {
      const wheels: [number, number, number][] = [];
      if (this.v > 4 && U.uWet.value > 0.2) for (const x of [1.35, -1.36]) for (const z of [-0.82, 0.82]) wheels.push([x, this.z + z, 0.18]);
      this.ripples.update(sim, scroll, wheels, this.wx.rain);
    }

    // shadows once per frame, then clouds, live reflection, scene and post
    r.shadowMap.needsUpdate = true;
    this.sky.render(this.camera, Math.max(64, Math.floor(this.post.scene.width * q.cloudRes)), Math.max(36, Math.floor(this.post.scene.height * q.cloudRes)));
    this.bg.visible = true;
    r.setRenderTarget(this.post.scene);
    r.render(this.scene, this.camera);
    if (q.reflections && sim > 0) this.renderReflection();

    const w = this.wx;
    const fogColor = this.sky.horizon.clone();
    const lum = fogColor.r * 0.25 + fogColor.g * 0.6 + fogColor.b * 0.15;
    fogColor.lerp(new T.Color(lum, lum * 1.02, lum * 1.06), smooth(0.5, 0.95, w.cover) * (1 - w.sand)).multiplyScalar(1 - w.dark * 0.45);
    if (w.sand > 0.05) fogColor.lerp(new T.Color(0.55, 0.32, 0.13).multiplyScalar(0.15 + (1 - night) * 0.85), w.sand * 0.8);
    const car = this.player.obj;
    this.post.render(
      r, this.camera, this.sun, this.smoke,
      { ao: q.ao, volumetrics: q.volumetrics, volSteps: q.volSteps, motionBlur: q.motionBlur, dof: q.dof, bloom: q.bloom, ssr: q.ssr, haze: q.haze, msaa: q.msaa },
      {
        dt, scrollDelta: this.s - before, fogDensity: w.fog, fogColor, sunDir: U.uSunDir.value, sunColor: U.uSunColor.value,
        heat: w.heat * (1 - night), rainLens: mode === 2 || mode === 3 ? w.rain : w.rain * 0.45,
        exposure: 1 + night * 0.55 + gloom * 0.15 - U.uSnow.value * (1 - night) * 0.22, grade: st.grade,
        focus: this.camera.position.distanceTo(car.position),
        aperture: mode === 4 ? 0.02 : this.state === "over" ? 0.02 : 0,
        speed: paused ? 0 : smooth(50, 115, this.v) * (this.boosting ? 1 : 0.55),
        headPos: new T.Vector3(2.2, 0.75, this.z), headOn: Math.max(night, gloom * 0.4) > 0.05 ? 1 : 0,
        exhaust: new T.Vector3(-2.7, 0.45, this.z), nitro: this.boosting ? 1 : 0, damage: this.state === "driving" ? smooth(55, 100, this.damage) * 0.6 : 0,
      }
    );
    this.info = { tris: r.info.render.triangles, calls: r.info.render.calls };
    this.audio.update(this.rpm, input.throttle, this.v, w.rain, w.wind, input.skid, this.state === "driving" || this.state === "menu");
    this.emit(dt);
  }

  private emit(dt: number) {
    this.hudTimer -= dt;
    if (this.hudTimer > 0) return;
    this.hudTimer = 0.08;
    const st = this.settings;
    this.onHud({
      state: this.state, speed: this.v * 3.6, gear: this.gear, rpm: this.rpm, score: Math.round(this.score), distance: this.dist, top: this.top, combo: this.combo, best: this.best,
      damage: this.damage, nitro: this.nitro, fps: Math.round(this.fps), tris: this.info.tris, calls: this.info.calls, scale: this.autoScale, hour: st.hour, weather: st.weather,
      quality: st.quality, camera: CAMERAS[st.camera], grade: GRADES[st.grade], message: this.messageTime > 0 ? this.message : "", samples: this.tracer?.samples ?? 0, overtakes: this.overtakes,
    });
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.disposers.forEach((d) => d());
    this.exitPhoto();
    this.audio.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
