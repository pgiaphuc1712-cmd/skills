import * as T from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { U, clamp, smooth } from "./shared";
import { makeNoise3D } from "./noise";

// ---------- Atmospheric scattering (Rayleigh + Mie single scattering, evaluated on the CPU into a sky LUT) ----------
const RE = 6360e3, RA = 6420e3, HR = 8000, HM = 1200;
const BR = [5.8e-6, 13.5e-6, 33.1e-6], BM = 12e-6;

function raySphere(oy: number, dy: number, r: number) {
  const b = oy * dy, c = oy * oy - r * r;
  return -b + Math.sqrt(Math.max(0, b * b - c));
}

function scatter(dx: number, dy: number, dz: number, sx: number, sy: number, sz: number, turbidity: number, out: number[]) {
  const oy = RE + 500, N = 12, M = 5;
  const tMax = raySphere(oy, dy, RA);
  let odR = 0, odM = 0;
  const sr = [0, 0, 0], sm = [0, 0, 0];
  let t0 = 0;
  for (let i = 0; i < N; i++) {
    const t1 = tMax * ((i + 1) / N) ** 2, ds = t1 - t0, t = t0 + ds * 0.5;
    t0 = t1;
    const px = dx * t, py = oy + dy * t, pz = dz * t;
    const h = Math.sqrt(px * px + py * py + pz * pz) - RE;
    const dr = Math.exp(-h / HR) * ds, dm = Math.exp(-h / HM) * ds * turbidity;
    odR += dr;
    odM += dm;
    // optical depth towards the sun
    const b = px * sx + py * sy + pz * sz, c = px * px + py * py + pz * pz - RA * RA;
    const len = -b + Math.sqrt(Math.max(0, b * b - c));
    let lr = 0, lm = 0, shadow = false;
    for (let j = 0; j < M; j++) {
      const u = (len * (j + 0.5)) / M;
      const qx = px + sx * u, qy = py + sy * u, qz = pz + sz * u;
      const hh = Math.sqrt(qx * qx + qy * qy + qz * qz) - RE;
      if (hh < -2000) { shadow = true; break; }
      lr += Math.exp(-hh / HR) * (len / M);
      lm += Math.exp(-hh / HM) * (len / M) * turbidity;
    }
    if (shadow) continue;
    for (let k = 0; k < 3; k++) {
      const a = Math.exp(-(BR[k] * (odR + lr) + BM * 1.1 * (odM + lm)));
      sr[k] += dr * a;
      sm[k] += dm * a;
    }
  }
  const mu = dx * sx + dy * sy + dz * sz, g = 0.76;
  const pr = (3 / (16 * Math.PI)) * (1 + mu * mu);
  const pm = ((3 / (8 * Math.PI)) * ((1 - g * g) * (1 + mu * mu))) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * mu, 1.5));
  for (let k = 0; k < 3; k++) out[k] = 20 * (sr[k] * BR[k] * pr + sm[k] * BM * pm);
}

const LW = 96, LH = 64;

export class Sky {
  lut = new T.DataTexture(new Float32Array(LW * LH * 4), LW, LH, T.RGBAFormat, T.FloatType);
  sunDir = new T.Vector3();
  private next = new Float32Array(LW * LH * 4);
  lightDir = new T.Vector3();
  sunColor = new T.Color();
  zenith = new T.Color();
  horizon = new T.Color();
  night = 0;
  rt = new T.WebGLRenderTarget(16, 16, { type: T.HalfFloatType, depthBuffer: false });
  envTarget: T.WebGLRenderTarget | null = null;
  pmrem: T.PMREMGenerator;
  u = {
    tLut: { value: this.lut },
    tNoise3: { value: makeNoise3D() },
    uInvProj: { value: new T.Matrix4() },
    uCamWorld: { value: new T.Matrix4() },
    uSun: { value: new T.Vector3() },
    uSunCol: { value: new T.Color() },
    uZenith: { value: new T.Color() },
    uHorizon: { value: new T.Color() },
    uNight: U.uNight,
    uCover: { value: 0.35 },
    uDark: { value: 0 },
    uFog: { value: 0 },
    uTime: U.uTime,
    uScroll: U.uScroll,
    uFlash: U.uFlash,
    uSteps: { value: 32 },
    uClouds: { value: 1 },
  };
  quad: FullScreenQuad;
  envScene = new T.Scene();

  constructor(private renderer: T.WebGLRenderer) {
    this.lut.wrapS = T.RepeatWrapping;
    this.lut.magFilter = this.lut.minFilter = T.LinearFilter;
    this.pmrem = new T.PMREMGenerator(renderer);
    const common = `
      uniform sampler2D tLut; uniform vec3 uSun,uSunCol,uZenith,uHorizon; uniform float uCover,uDark,uFog,uNight,uFlash;
      vec3 skyBase(vec3 d){
        float az = atan(d.z,d.x)/6.2831853+0.5;
        float el = sqrt(clamp(d.y,0.0,1.0));
        vec3 c = texture2D(tLut, vec2(az, el*(63.0/64.0)+0.5/64.0)).rgb;
        // overcast layer greys the whole dome
        float lum = dot(uZenith+uHorizon, vec3(0.2126,0.7152,0.0722))*0.5;
        vec3 grey = vec3(lum*1.15+0.004)*mix(vec3(0.95,0.98,1.03), vec3(1.0), d.y)*(1.0-uDark*0.65);
        c = mix(c, grey, smoothstep(0.55,0.95,uCover)*0.92);
        return c;
      }`;
    this.quad = new FullScreenQuad(
      new T.ShaderMaterial({
        uniforms: this.u,
        depthTest: false,
        depthWrite: false,
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`,
        fragmentShader: `
          precision highp sampler3D;
          varying vec2 vUv; uniform mat4 uInvProj,uCamWorld; uniform sampler3D tNoise3; uniform float uTime,uScroll,uSteps,uClouds;
          ${common}
          float hash(vec3 p){ p=fract(p*0.3183099+0.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
          float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }
          // ---------- Volumetric clouds (raymarched slab) ----------
          float density(vec3 p, bool fine){
            float h = (p.y-900.0)/900.0; if(h<0.0||h>1.0) return 0.0;
            vec3 q = (p + vec3(uTime*9.0+uScroll, 0.0, uTime*3.0))/2600.0;
            float base = texture(tNoise3, q).r;
            float shape = smoothstep(0.0,0.18,h)*smoothstep(1.0,0.35,h);
            float d = base*shape - (1.0-uCover)*0.82;
            if(d<=0.0) return 0.0;
            if(fine){ float det = texture(tNoise3, q*5.3+vec3(0.0,uTime*0.004,0.0)).r; d -= (1.0-det)*0.17; }
            return clamp(d*3.2,0.0,1.0);
          }
          void main(){
            vec4 v = uInvProj*vec4(vUv*2.0-1.0, 1.0, 1.0);
            vec3 rd = normalize(mat3(uCamWorld)*(v.xyz/v.w));
            vec3 col = skyBase(rd);
            float mu = dot(rd,uSun);
            float clear = 1.0-smoothstep(0.5,0.85,uCover);
            // sun / moon discs
            if(uNight<0.5) col += uSunCol*smoothstep(0.99985,0.99993,mu)*14.0*clear;
            else {
              col += vec3(0.75,0.8,0.9)*smoothstep(0.99975,0.99982,mu)*(0.7+0.3*texture(tNoise3,rd*9.0).r)*1.6*clear;
              col += vec3(0.02,0.03,0.05)*pow(max(mu,0.0),300.0)*clear;
              // stars and a faint milky way
              vec3 sp = rd*420.0; vec3 id = floor(sp);
              float st = step(0.992,hash(id))*smoothstep(0.34,0.05,length(fract(sp)-0.5));
              float band = exp(-pow(dot(rd,normalize(vec3(0.5,0.35,-0.8)))*4.0,2.0));
              col += (st*(0.35+0.65*sin(uTime*2.0+hash(id+3.0)*30.0)*0.5+0.5) + band*texture(tNoise3,rd*3.0).r*0.012)*clear*uNight*smoothstep(0.0,0.15,rd.y);
            }
            if(rd.y>0.012 && uClouds>0.5){
              float t0 = 900.0/rd.y, t1 = min(1800.0/rd.y, t0+4200.0);
              float steps = uSteps, dt=(t1-t0)/steps, t=t0+dt*ign(gl_FragCoord.xy);
              float T=1.0; vec3 L=vec3(0.0);
              float g = 0.55;
              float phase = mix((1.0-g*g)/pow(1.0+g*g-2.0*g*mu,1.5), 1.0, 0.55)*0.5;
              vec3 amb = mix(uHorizon, uZenith, 0.55)*(0.85-uDark*0.55) + vec3(dot(uSunCol,vec3(0.06)))*(1.0-uDark*0.8);
              for(int i=0;i<48;i++){
                if(float(i)>=steps || T<0.03) break;
                vec3 p = rd*t; float d = density(p,true);
                if(d>0.001){
                  float od = density(p+uSun*70.0,false)*70.0 + density(p+uSun*220.0,false)*150.0 + density(p+uSun*480.0,false)*260.0;
                  float beer = exp(-od*0.012) + 0.25*exp(-od*0.003);
                  float hh = (p.y-900.0)/900.0;
                  vec3 S = uSunCol*beer*phase*(1.0-uDark*0.75) + amb*(0.45+0.75*hh);
                  S += uFlash*vec3(3.0,3.2,4.0)*pow(max(0.0,1.0-hh),2.0)*texture(tNoise3,p/1800.0).r;
                  float a = exp(-d*dt*0.011);
                  L += T*(1.0-a)*S; T*=a;
                }
                t+=dt;
              }
              float far = smoothstep(0.012,0.14,rd.y);
              col = mix(col, col*T+L, far);
            }
            // horizon haze & fog
            vec3 fogCol = skyBase(normalize(vec3(rd.x,0.02,rd.z)));
            col = mix(col, fogCol, clamp(uFog*exp(-max(rd.y,0.0)*7.0),0.0,1.0));
            col += uFlash*vec3(0.25,0.28,0.4);
            gl_FragColor = vec4(col,1.0);
          }`,
      })
    );
    const envMat = new T.ShaderMaterial({
      uniforms: this.u,
      side: T.BackSide,
      vertexShader: `varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec3 d; ${common}
        void main(){ vec3 v=normalize(d); vec3 c=skyBase(vec3(v.x,max(v.y,0.0),v.z));
          if(v.y>0.0) c += vec3(dot(uSunCol,vec3(0.05)))*uCover*(1.0-uDark)*0.6;
          c += uSunCol*pow(max(dot(v,uSun),0.0),60.0)*0.5*(1.0-smoothstep(0.5,0.85,uCover));
          vec3 ground = mix(vec3(0.05,0.055,0.045),vec3(0.35,0.37,0.4),uFog*0.3)*(uHorizon*1.6+uSunCol*0.18*max(uSun.y,0.0)*(1.0-uCover*0.7));
          c = mix(c, ground, smoothstep(0.02,-0.12,v.y));
          c += uNight*vec3(0.012,0.012,0.016);
          gl_FragColor=vec4(c,1.0); }`,
    });
    this.envScene.add(new T.Mesh(new T.SphereGeometry(50, 48, 24), envMat));
  }

  /** hour 0..24; cover/dark/turbidity come from the weather. */
  /** Generator so a time-of-day change can be spread over several frames. */
  *compute(hour: number, cover: number, dark: number, fog: number, turbidity: number, tint: T.Color | null, tintAmount: number) {
    const day = ((hour - 6) / 12) * Math.PI;
    const el = Math.sin(day) * 1.05 - 0.02;
    const az = -0.9 + ((hour - 6) / 12) * 1.8; // sweeps across the road ahead
    const night = smooth(0.02, -0.14, Math.sin(((hour - 6) / 12) * Math.PI) * 1.05 - 0.02);
    this.sunDir.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).normalize();
    const s = this.sunDir;
    const data = this.next;
    const out = [0, 0, 0];
    const moon = new T.Vector3(0.75, 0.5, -0.42).normalize();
    for (let j = 0; j < LH; j++) {
      if (j % 5 === 4) yield;
      const v = j / (LH - 1), dy = Math.max(0.004, v * v), c = Math.sqrt(1 - dy * dy);
      for (let i = 0; i < LW; i++) {
        const a = ((i + 0.5) / LW - 0.5) * Math.PI * 2;
        const dx = Math.cos(a) * c, dz = Math.sin(a) * c;
        scatter(dx, dy, dz, s.x, s.y, s.z, turbidity, out);
        const k = (j * LW + i) * 4;
        // faint night sky + light pollution near the horizon
        const glow = Math.exp(-dy * 6);
        let r = out[0] + night * (0.0022 + glow * 0.012);
        let g = out[1] + night * (0.0036 + glow * 0.011);
        let b = out[2] + night * (0.0085 + glow * 0.016);
        if (tint && tintAmount > 0) {
          const l = (r + g + b) / 3 + 0.02 * (1 - night);
          r += (tint.r * l * 2 - r) * tintAmount;
          g += (tint.g * l * 2 - g) * tintAmount;
          b += (tint.b * l * 2 - b) * tintAmount;
        }
        data[k] = r;
        data[k + 1] = g;
        data[k + 2] = b;
        data[k + 3] = 1;
      }
    }
    this.night = night;
    (this.lut.image.data as Float32Array).set(data);
    this.lut.needsUpdate = true;
    const avg = (row: number, into: T.Color) => {
      into.setRGB(0, 0, 0);
      for (let i = 0; i < LW; i++) {
        const k = (row * LW + i) * 4;
        into.r += data[k] / LW;
        into.g += data[k + 1] / LW;
        into.b += data[k + 2] / LW;
      }
    };
    avg(8, this.horizon);
    avg(52, this.zenith);
    // Sun colour = extinction of white light through the atmosphere
    const up = Math.max(0.03, this.sunDir.y);
    const am = 1 / (up + 0.025);
    const ext = [0.047, 0.108, 0.265].map((b) => Math.exp(-b * am * 0.75));
    this.sunColor.setRGB(ext[0], ext[1], ext[2]).multiplyScalar(4.6 * smooth(-0.04, 0.1, this.sunDir.y));
    if (tint && tintAmount > 0) this.sunColor.lerp(tint.clone().multiplyScalar(2), tintAmount * 0.6);
    this.lightDir.copy(this.sunDir);
    if (this.night > 0.5) {
      this.lightDir.copy(moon);
      this.sunColor.setRGB(0.1, 0.14, 0.24);
    } else this.lightDir.y = Math.max(this.lightDir.y, 0.07);
    this.lightDir.normalize();
    const u = this.u;
    u.uSun.value.copy(this.night > 0.5 ? moon : this.sunDir);
    u.uSunCol.value.copy(this.sunColor);
    u.uZenith.value.copy(this.zenith);
    u.uHorizon.value.copy(this.horizon);
    u.uCover.value = cover;
    u.uDark.value = dark;
    u.uFog.value = fog;
    U.uNight.value = this.night;
    U.uSunDir.value.copy(this.lightDir);
    // weather dims direct light
    const dim = 1 - clamp(smooth(0.45, 0.95, cover) * 0.82 + dark * 0.12);
    U.uSunColor.value.copy(this.sunColor).multiplyScalar(dim);
  }

  /** Image based lighting: pre-filter the current sky into the scene environment. */
  buildEnvironment(scene: T.Scene) {
    const next = this.pmrem.fromScene(this.envScene, 0.02, 1, 100);
    this.envTarget?.dispose();
    this.envTarget = next;
    scene.environment = next.texture;
  }

  render(camera: T.PerspectiveCamera, w: number, h: number) {
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    this.u.uInvProj.value.copy(camera.projectionMatrixInverse);
    this.u.uCamWorld.value.copy(camera.matrixWorld);
    this.renderer.setRenderTarget(this.rt);
    this.quad.render(this.renderer);
  }
}
