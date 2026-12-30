import * as T from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import type { SunLight } from "three/addons/lights/SunLight.js";
import { U } from "./shared";
import { SMOKE, type Smoke } from "./effects";

const VERT = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`;
const COMMON = `
  varying vec2 vUv;
  float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }
`;

function quad(uniforms: Record<string, T.IUniform>, fragment: string) {
  return new FullScreenQuad(new T.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: COMMON + fragment, depthTest: false, depthWrite: false }));
}
const target = (o: T.RenderTargetOptions = {}) => new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, depthBuffer: false, ...o });
const v = <V>(value: V) => ({ value });

export type PostSettings = {
  ao: boolean; volumetrics: boolean; volSteps: number; motionBlur: boolean; dof: boolean; bloom: boolean; ssr: boolean; haze: boolean; msaa: number;
};

export type FrameInfo = {
  dt: number; scrollDelta: number; fogDensity: number; fogColor: T.Color; sunDir: T.Vector3; sunColor: T.Color;
  heat: number; rainLens: number; exposure: number; grade: number; focus: number; aperture: number; speed: number;
  headPos: T.Vector3; headOn: number; exhaust: T.Vector3; nitro: number; damage: number;
};

export const GRADES = ["Natural", "Cinematic", "Golden", "Vivid", "Cold", "Noir"];

export class Post {
  scene = target({ depthBuffer: true, samples: 4 });
  private ao = target();
  private vol = target();
  private velocity = target({ depthBuffer: true, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
  private comp = target();
  private blurred = target();
  private dofRT = target();
  private bloom = Array.from({ length: 6 }, () => target());
  private w = 4;
  private h = 4;
  private prevViewProj = new T.Matrix4();
  private viewProj = new T.Matrix4();
  private proxies: { proxy: T.Mesh; src: T.Mesh }[] = [];
  private velocityScene = new T.Scene();

  private u = {
    tColor: v<T.Texture | null>(null),
    tDepth: v<T.Texture | null>(null),
    tAO: v<T.Texture | null>(null),
    tVol: v<T.Texture | null>(null),
    tVel: v<T.Texture | null>(null),
    tBloom: v<T.Texture | null>(null),
    tSmall: v<T.Texture | null>(null),
    tNoise: U.tNoise,
    tShadow: v<T.Texture | null>(null),
    tSmoke: v<T.Data3DTexture | null>(null),
    uShadowM: v([new T.Matrix4(), new T.Matrix4()]),
    uCascade: v(new T.Vector2(30, 140)),
    uShadowOn: v(0),
    uInvViewProj: v(new T.Matrix4()),
    uViewProj: v(new T.Matrix4()),
    uPrevViewProj: v(new T.Matrix4()),
    uProj: v(new T.Matrix4()),
    uInvProj: v(new T.Matrix4()),
    uCam: v(new T.Vector3()),
    uFwd: v(new T.Vector3()),
    uTexel: v(new T.Vector2()),
    uSunDir: v(new T.Vector3()),
    uSunColor: v(new T.Color()),
    uFogColor: v(new T.Color()),
    uDensity: v(0.001),
    uNight: U.uNight,
    uScroll: U.uScroll,
    uBend: U.uBend,
    uTime: U.uTime,
    uWet: U.uWet,
    uFlash: U.uFlash,
    uSteps: v(28),
    uSmokeOrigin: v(new T.Vector3()),
    uSmokeOn: v(0),
    uHeadPos: v(new T.Vector3()),
    uHeadOn: v(0),
    uAOOn: v(1),
    uVolOn: v(1),
    uSSR: v(1),
    uHeat: v(0),
    uExhaust: v(new T.Vector3()),
    uNitro: v(0),
    uScrollDelta: v(0),
    uShutter: v(1),
    uFocus: v(8),
    uAperture: v(0.02),
    uBloom: v(0.09),
    uExposure: v(1),
    uGrade: v(1),
    uRainLens: v(0),
    uSpeed: v(0),
    uDamage: v(0),
    uRadius: v(1),
  };

  private aoPass = quad(this.u, `
    uniform sampler2D tDepth; uniform mat4 uProj,uInvProj; uniform vec2 uTexel;
    vec3 viewPos(vec2 uv){ vec4 p = uInvProj*vec4(uv*2.0-1.0, texture2D(tDepth,uv).r*2.0-1.0, 1.0); return p.xyz/p.w; }
    void main(){
      vec3 p = viewPos(vUv); float depth = -p.z;
      if(depth>110.0){ gl_FragColor=vec4(1.0,depth,0.0,1.0); return; }
      vec2 e = uTexel;
      vec3 r = viewPos(vUv+vec2(e.x,0.0))-p, l = p-viewPos(vUv-vec2(e.x,0.0)), t = viewPos(vUv+vec2(0.0,e.y))-p, b = p-viewPos(vUv-vec2(0.0,e.y));
      vec3 n = normalize(cross(abs(r.z)<abs(l.z)?r:l, abs(t.z)<abs(b.z)?t:b));
      float radius = clamp(depth*0.06, 0.35, 1.8), occ = 0.0, a0 = ign(gl_FragCoord.xy)*6.2831;
      for(int i=0;i<12;i++){
        float f = (float(i)+0.5)/12.0, a = a0 + float(i)*2.39996;
        vec2 o = vec2(cos(a),sin(a))*sqrt(f)*radius*vec2(uProj[0][0],uProj[1][1])*0.5/depth;
        vec3 d = viewPos(vUv+o)-p; float L = length(d);
        occ += max(dot(n,d/(L+1e-4))-0.08,0.0)*smoothstep(radius*1.8, radius*0.4, L);
      }
      gl_FragColor = vec4(mix(clamp(1.0-occ/12.0*2.4,0.0,1.0),1.0,smoothstep(70.0,110.0,depth)), depth, 0.0, 1.0);
    }`);

  // ---------- Volumetric lighting: raymarched fog, sun shafts through cascaded shadows, lamp cones, smoke ----------
  private volPass = quad(this.u, `
    precision highp sampler3D; precision highp sampler2DShadow;
    uniform sampler2D tDepth; uniform sampler2DShadow tShadow; uniform sampler3D tSmoke;
    uniform mat4 uInvViewProj, uShadowM[2]; uniform vec2 uCascade,uBend; uniform vec3 uCam,uFwd,uSunDir,uSunColor,uFogColor,uSmokeOrigin,uHeadPos;
    uniform float uDensity,uNight,uScroll,uSteps,uShadowOn,uSmokeOn,uHeadOn,uTime,uFlash;
    float sunVis(vec3 w){
      if(uShadowOn<0.5) return 1.0;
      float z = dot(w-uCam,uFwd); if(z>uCascade.y) return 1.0;
      vec3 c = (uShadowM[z<uCascade.x?0:1]*vec4(w,1.0)).xyz;
      if(c.z>1.0) return 1.0;
      return texture(tShadow, vec3(c.xy, c.z-0.001));
    }
    const vec3 BOX = vec3(${(SMOKE.X * SMOKE.CELL).toFixed(3)}, ${(SMOKE.Y * SMOKE.CELL).toFixed(3)}, ${(SMOKE.Z * SMOKE.CELL).toFixed(3)});
    float smoke(vec3 w){
      vec3 q=(w-uSmokeOrigin)/BOX; if(any(greaterThan(abs(q-0.5),vec3(0.5)))) return 0.0;
      float d = texture(tSmoke,q).r; if(d<0.02) return 0.0;
      float n = sin(w.x*3.1+sin(w.z*2.3+uTime))*sin(w.y*3.7-uTime*2.0)*sin(w.z*2.9+sin(w.x*1.7));
      return clamp(d*1.35 - 0.18 + n*0.22, 0.0, 1.0);
    }
    void main(){
      float z = texture2D(tDepth,vUv).r;
      vec4 wp = uInvViewProj*vec4(vUv*2.0-1.0, z*2.0-1.0, 1.0);
      vec3 d = wp.xyz/wp.w - uCam; float dist = length(d); d/=dist;
      bool sky = z>0.999999;
      float far = min(sky?220.0:dist, 220.0);
      float mu = dot(d,uSunDir);
      float g = 0.72; float phase = (1.0-g*g)/pow(1.0+g*g-2.0*g*mu,1.5)*0.25;
      float jit = ign(gl_FragCoord.xy);
      vec3 L = vec3(0.0); float T = 1.0;
      int N = int(uSteps);
      for(int i=0;i<48;i++){
        if(i>=N) break;
        float a = pow(float(i)/uSteps,1.7)*far, b = pow(float(i+1)/uSteps,1.7)*far;
        float t = mix(a,b,jit), ds = b-a;
        vec3 w = uCam+d*t;
        float hFall = exp(-max(w.y,0.0)*0.045);
        float dens = uDensity*hFall;
        float vis = sunVis(w);
        float x2 = w.x*w.x; float wz = w.z-uBend.x*x2, wy = w.y-uBend.y*x2;
        vec3 S = (uSunColor*phase*vis*(0.75+0.45*smoothstep(0.02,0.0,uDensity)) + uFogColor*0.9 + uFlash*vec3(0.45,0.5,0.7))*dens;
        if(uNight>0.02){
          float s = w.x+uScroll, ls = mod(s+20.0,40.0)-20.0;
          vec3 q = vec3(ls, wy-9.3, abs(wz)-4.3);
          float r2 = dot(q,q), cone = smoothstep(0.55,0.95,-q.y/sqrt(r2+1e-4));
          S += vec3(1.0,0.7,0.4)*uNight*cone*(dens*9.0+0.0006)*14.0/(r2+4.0)*step(0.0,wy);
          if(uHeadOn>0.5){
            vec3 h = w-uHeadPos; float hl = length(h); float c = smoothstep(0.93,0.995, dot(h/(hl+1e-4), vec3(0.999,-0.04,0.0)));
            S += vec3(0.85,0.9,1.0)*uNight*c*(dens*0.9+0.00004)*14.0/(hl*hl*0.12+14.0)*smoothstep(1.5,8.0,hl);
          }
        }
        L += T*S*ds; T *= exp(-dens*ds);
      }
      // smoke: a denser march through its own 3D grid
      if(uSmokeOn>0.5){
        vec3 a=(uSmokeOrigin-uCam)/d, b=(uSmokeOrigin+BOX-uCam)/d, lo=min(a,b), hi=max(a,b);
        float t0=max(max(lo.x,max(lo.y,lo.z)),0.0), t1=min(min(hi.x,min(hi.y,hi.z)), sky?1e4:dist);
        float st=(t1-t0)/40.0;
        if(st>0.0) for(int i=0;i<40;i++){
          float t=t0+st*(float(i)+jit); vec3 w=uCam+d*t; float n=smoke(w)*smoothstep(1.5,4.0,t);
          if(n>0.01){ float od=smoke(w+uSunDir*0.45)+smoke(w+uSunDir*1.1)*1.3; float a2=1.0-exp(-n*st*3.2);
            vec3 lit = uSunColor*(exp(-od*2.0)*0.16+0.01)*sunVis(w) + uFogColor*0.75 + vec3(0.02)*uNight + vec3(0.5,0.02,0.0)*uNight*0.1;
            L += T*a2*lit; T *= 1.0-a2; }
          if(T<0.03) break;
        }
      }
      // aerial perspective beyond the marched range
      if(!sky && dist>far){
        float k = exp(-(dist-far)*(uDensity*0.5+0.00022));
        vec3 hz = uFogColor*1.05 + uSunColor*pow(max(mu,0.0),8.0)*0.05;
        L += T*(1.0-k)*hz; T*=k;
      }
      gl_FragColor = vec4(L,T);
    }`);

  // ---------- Composite: AO, screen-space reflections (raymarched), volumetrics, heat haze ----------
  private compPass = quad(this.u, `
    uniform sampler2D tColor,tDepth,tAO,tVol,tNoise; uniform mat4 uInvViewProj,uViewProj; uniform vec3 uCam,uExhaust; uniform vec2 uTexel;
    uniform float uAOOn,uVolOn,uSSR,uHeat,uTime,uNitro,uWet;
    vec3 world(vec2 uv, float z){ vec4 p=uInvViewProj*vec4(uv*2.0-1.0,z*2.0-1.0,1.0); return p.xyz/p.w; }
    void main(){
      vec2 uv = vUv;
      float z0 = texture2D(tDepth,uv).r;
      float dist0 = distance(world(uv,z0), uCam);
      // heat haze: hot air shimmering over the road far ahead and behind the exhaust
      float hz = uHeat*smoothstep(45.0,220.0,dist0)*smoothstep(0.16,0.0,abs(uv.y-0.5));
      vec4 ex = uViewProj*vec4(uExhaust,1.0);
      if(ex.w>0.0){ vec2 d=(uv-(ex.xy/ex.w*0.5+0.5))*vec2(uTexel.y/uTexel.x,1.0); hz += (0.25+uNitro*1.2)*smoothstep(0.13,0.02,length(d))*step(length(uExhaust-uCam),dist0+0.5); }
      if(hz>0.001) uv += (vec2(texture2D(tNoise,uv*vec2(5.0,9.0)-vec2(0.0,uTime*1.1)).b, texture2D(tNoise,uv*vec2(7.0,8.0)+vec2(0.3,-uTime*1.4)).b)-0.5)*0.008*hz;
      vec4 base = texture2D(tColor,uv);
      vec3 col = base.rgb;
      float z = texture2D(tDepth,uv).r;
      vec3 P = world(uv,z);
      bool sky = z>0.999999;
      if(!sky && uAOOn>0.5){
        float centre = texture2D(tAO,uv).g, sum=0.0, wsum=0.0;
        for(int i=-1;i<=2;i++) for(int j=-1;j<=2;j++){ vec2 s=texture2D(tAO,uv+(vec2(i,j)-0.5)*uTexel*2.0).rg; float w=exp(-abs(s.g-centre)*3.0/(centre*0.05+0.1)); sum+=s.r*w; wsum+=w; }
        col *= mix(1.0, sum/max(wsum,1e-4), 0.9);
      }
      float refl = 1.0-base.a;
      if(uSSR>0.5 && !sky && refl>0.04){
        vec3 V = normalize(P-uCam);
        vec2 q = P.xz*0.35;
        vec3 n = normalize(vec3((texture2D(tNoise,q*0.21+uTime*0.03).r-0.5)*0.06*(1.0-refl), 1.0, (texture2D(tNoise,q*0.17-uTime*0.02).g-0.5)*0.06*(1.0-refl)));
        vec3 R = reflect(V,n);
        float fres = 0.04 + 0.96*pow(1.0-clamp(dot(-V,n),0.0,1.0),5.0);
        float t = 0.25 + ign(gl_FragCoord.xy)*0.3, step_ = 0.45, prevT=0.0; bool hit=false; vec2 huv;
        for(int i=0;i<36;i++){
          vec3 q3 = P+R*t; vec4 c = uViewProj*vec4(q3,1.0); if(c.w<=0.0) break;
          huv = c.xy/c.w*0.5+0.5; if(huv.x<0.0||huv.x>1.0||huv.y<0.0||huv.y>1.0) break;
          float sz = texture2D(tDepth,huv).r;
          if(sz<0.999999){ float sd = distance(world(huv,sz),uCam), rd = distance(q3,uCam);
            if(rd>sd && rd-sd<step_*2.0+1.0){
              float a=prevT,b=t; for(int k=0;k<5;k++){ float m=(a+b)*0.5; vec3 mp=P+R*m; vec4 mc=uViewProj*vec4(mp,1.0); vec2 mu=mc.xy/mc.w*0.5+0.5; if(distance(mp,uCam)>distance(world(mu,texture2D(tDepth,mu).r),uCam)){ b=m; huv=mu; } else a=m; }
              hit=true; break; } }
          prevT=t; t+=step_; step_*=1.13;
        }
        if(hit){
          float edge = smoothstep(0.0,0.08,huv.x)*smoothstep(1.0,0.92,huv.x)*smoothstep(1.0,0.9,huv.y);
          float blur = (1.0-refl)*0.006;
          vec3 h = (texture2D(tColor,huv).rgb + texture2D(tColor,huv+vec2(0.0,blur)).rgb + texture2D(tColor,huv-vec2(0.0,blur)).rgb)/3.0;
          col = mix(col, h, clamp(refl*(fres*1.4+0.08),0.0,0.92)*edge);
        }
      }
      if(uVolOn>0.5){
        vec2 e = uTexel*1.5;
        vec4 f = (texture2D(tVol,uv+e)+texture2D(tVol,uv-e)+texture2D(tVol,uv+vec2(e.x,-e.y))+texture2D(tVol,uv+vec2(-e.x,e.y))+texture2D(tVol,uv)*2.0)/6.0;
        col = col*f.a + f.rgb;
      }
      gl_FragColor = vec4(col,1.0);
    }`);

  // ---------- Per-object + camera motion blur ----------
  private blurPass = quad(this.u, `
    uniform sampler2D tColor,tDepth,tVel; uniform mat4 uInvViewProj,uPrevViewProj; uniform float uScrollDelta,uShutter;
    void main(){
      float z = texture2D(tDepth,vUv).r;
      vec4 vel = texture2D(tVel,vUv);
      bool dyn = vel.a>0.5 && vel.b<=z+0.00004;
      vec2 v;
      if(dyn) v = vel.rg;
      else { vec4 w=uInvViewProj*vec4(vUv*2.0-1.0,z*2.0-1.0,1.0); vec3 p=w.xyz/w.w; if(z<0.999999) p.x+=uScrollDelta;
        vec4 q=uPrevViewProj*vec4(p,1.0); v = vUv-(q.xy/q.w*0.5+0.5); }
      v *= uShutter;
      float len = length(v); if(len>0.028) v*=0.028/len;
      vec3 sum = texture2D(tColor,vUv).rgb; float n=1.0;
      if(len>0.0008){
        float j = ign(gl_FragCoord.xy)-0.5;
        for(int i=0;i<12;i++){
          vec2 uv = vUv + v*((float(i)+0.5+j)/12.0-0.5);
          vec4 s = texture2D(tVel,uv);
          // do not drag a sharp foreground car into the blurred background
          float w = (!dyn && s.a>0.5 && s.b<=texture2D(tDepth,uv).r+0.00004 && length(s.rg*uShutter)<len*0.5) ? 0.0 : 1.0;
          sum += texture2D(tColor,uv).rgb*w; n+=w;
        }
      }
      gl_FragColor = vec4(sum/n,1.0);
    }`);

  // ---------- Depth of field with a 7-blade diaphragm ----------
  private dofPass = quad(this.u, `
    uniform sampler2D tColor,tDepth; uniform mat4 uInvProj; uniform vec2 uTexel; uniform float uFocus,uAperture;
    float dist(vec2 uv){ vec4 p=uInvProj*vec4(uv*2.0-1.0,texture2D(tDepth,uv).r*2.0-1.0,1.0); return -p.z/p.w; }
    float coc(float d){ return min(abs(d-uFocus)/max(d,0.1)*uAperture, 0.022); }
    void main(){
      float d = dist(vUv), r = coc(d);
      vec3 sum = texture2D(tColor,vUv).rgb; float n = 1.0;
      float asp = uTexel.x/uTexel.y, a0 = ign(gl_FragCoord.xy)*0.6;
      float R = max(r, 0.008);
      for(int i=1;i<48;i++){
        float f = sqrt(float(i)/48.0), a = float(i)*2.39996+a0;
        float blade = 6.2831853/7.0, poly = cos(blade*0.5)/cos(mod(a,blade)-blade*0.5);
        vec2 o = vec2(cos(a)*asp, sin(a))*f*poly*R;
        float sd = dist(vUv+o), sr = coc(sd);
        float eff = sd>d ? min(sr,r) : sr;
        float w = smoothstep(f*R*0.7, f*R*1.05+0.0005, eff);
        vec3 c = texture2D(tColor,vUv+o).rgb;
        w *= 1.0 + max(dot(c,vec3(0.3))-1.0,0.0)*0.6; // bright bokeh
        sum += c*w; n += w;
      }
      gl_FragColor = vec4(sum/n,1.0);
    }`);

  private down = quad(this.u, `
    uniform sampler2D tSmall; uniform vec2 uTexel; uniform float uRadius;
    void main(){ vec2 e=uTexel; vec3 c = texture2D(tSmall,vUv).rgb*4.0;
      c += texture2D(tSmall,vUv+e).rgb + texture2D(tSmall,vUv-e).rgb + texture2D(tSmall,vUv+vec2(e.x,-e.y)).rgb + texture2D(tSmall,vUv+vec2(-e.x,e.y)).rgb;
      c/=8.0;
      if(uRadius>0.5){ float l=max(c.r,max(c.g,c.b)); c *= max(l-1.1,0.0)/max(l,1e-4); c=min(c,vec3(12.0)); }
      gl_FragColor=vec4(c,1.0); }`);
  private up = (() => {
    const q = quad(this.u, `
    uniform sampler2D tSmall; uniform vec2 uTexel;
    void main(){ vec3 c=vec3(0.0); for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) c+=texture2D(tSmall,vUv+vec2(i,j)*uTexel).rgb*(i==0?2.0:1.0)*(j==0?2.0:1.0);
      gl_FragColor=vec4(c/16.0,1.0); }`);
    const m = q.material as T.ShaderMaterial;
    m.blending = T.AdditiveBlending;
    m.transparent = true;
    return q;
  })();

  private final = quad(this.u, `
    uniform sampler2D tColor,tBloom,tNoise; uniform vec2 uTexel;
    uniform float uBloom,uExposure,uGrade,uRainLens,uTime,uSpeed,uDamage,uFlash;
    vec3 aces(vec3 x){ x*=0.62; return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
    // droplets on the lens
    vec2 drops(vec2 uv, float scale, float t){
      vec2 g = uv*vec2(uTexel.y/uTexel.x,1.0)*scale; g.y += t*0.6; vec2 id=floor(g), f=fract(g)-0.5;
      float r = fract(sin(dot(id,vec2(12.9898,78.233)))*43758.5453);
      float life = fract(r*7.0+uTime*0.22);
      vec2 o = f-(vec2(fract(r*17.0),fract(r*31.0))-0.5)*0.55;
      float m = smoothstep(0.2*r+0.05, 0.0, length(o*vec2(1.0,0.85)))*step(1.0-uRainLens*0.4, r)*(1.0-life);
      return o*m;
    }
    void main(){
      vec2 uv=vUv, c = uv-0.5;
      vec2 off = vec2(0.0);
      if(uRainLens>0.01) off = (drops(uv,9.0,uTime*0.05)+drops(uv*1.1+0.37,17.0,uTime*0.12+uSpeed*uTime*0.0))*(-0.22);
      uv += off;
      float ca = dot(c,c)*(0.0025+uSpeed*0.006+uDamage*0.004);
      vec3 col = vec3(texture2D(tColor,uv-c*ca).r, texture2D(tColor,uv).g, texture2D(tColor,uv+c*ca).b);
      // speed tunnel
      if(uSpeed>0.01){ vec3 s=col; float k=smoothstep(0.08,0.5,dot(c,c))*uSpeed; for(int i=1;i<6;i++) s+=texture2D(tColor,uv-c*float(i)*0.008*k).rgb; col=s/6.0; }
      col += texture2D(tBloom,uv).rgb*uBloom;
      col += uFlash*vec3(0.12,0.13,0.2);
      col *= uExposure;
      col = aces(col);
      // ---------- colour grading ----------
      int gi = int(uGrade+0.5);
      float l = dot(col,vec3(0.2126,0.7152,0.0722));
      if(gi==1){ col = mix(col, col*vec3(0.86,1.02,1.12), (1.0-l)*0.7); col = mix(col, col*vec3(1.12,1.0,0.86), smoothstep(0.3,0.9,l)); col = mix(vec3(l),col,1.08); col = mix(col, col*col*(3.0-2.0*col), 0.22); }
      else if(gi==2){ col = pow(col, vec3(0.94,1.0,1.1))*vec3(1.08,1.0,0.88); col = mix(vec3(l),col,1.05); }
      else if(gi==3){ col = mix(vec3(l),col,1.35); col = mix(col, col*col*(3.0-2.0*col), 0.3); }
      else if(gi==4){ col *= vec3(0.9,0.98,1.12); col = mix(vec3(l),col,0.85); }
      else if(gi==5){ col = vec3(smoothstep(0.02,0.95,l)); }
      col = clamp(col,0.0,1.0);
      col = mix(col*12.92, 1.055*pow(col,vec3(1.0/2.4))-0.055, step(0.0031308,col));
      col *= 1.0 - dot(c,c)*(0.42+uDamage*0.5);
      col = mix(col, vec3(0.5,0.0,0.0), uDamage*dot(c,c)*0.9);
      col += (ign(gl_FragCoord.xy+fract(uTime)*91.0)-0.5)*0.014;
      gl_FragColor=vec4(col,1.0);
    }`);

  private velMaterial() {
    return new T.ShaderMaterial({
      uniforms: { uPrevModel: v(new T.Matrix4()), uViewProj: this.u.uViewProj, uPrevViewProj: this.u.uPrevViewProj, uBend: U.uBend },
      vertexShader: `uniform mat4 uPrevModel,uViewProj,uPrevViewProj; uniform vec2 uBend; varying vec4 vC,vP;
        vec4 bend(vec4 w){ float b=w.x*w.x; w.z+=uBend.x*b; w.y+=uBend.y*b; return w; }
        void main(){ vec4 w=bend(modelMatrix*vec4(position,1.0)); vC=uViewProj*w; vP=uPrevViewProj*bend(uPrevModel*vec4(position,1.0)); gl_Position=vC; }`,
      fragmentShader: `varying vec4 vC,vP; void main(){ gl_FragColor=vec4((vC.xy/vC.w - vP.xy/vP.w)*0.5, gl_FragCoord.z, 1.0); }`,
    });
  }

  /** Drops the velocity proxies of a dynamic object that has been removed from the scene. */
  removeDynamic(root: T.Object3D) {
    this.proxies = this.proxies.filter(({ proxy, src }) => {
      let o: T.Object3D | null = src;
      while (o && o !== root) o = o.parent;
      if (!o) return true;
      this.velocityScene.remove(proxy);
      return false;
    });
  }

  /** Objects that move on their own get their own velocity vectors. */
  addDynamic(root: T.Object3D) {
    root.traverse((o) => {
      const src = o as T.Mesh;
      if (!src.isMesh) return;
      const proxy = new T.Mesh(src.geometry, this.velMaterial());
      proxy.matrixAutoUpdate = false;
      proxy.matrixWorldAutoUpdate = false;
      this.velocityScene.add(proxy);
      proxy.userData.first = true;
      this.proxies.push({ proxy, src });
    });
  }

  setSize(w: number, h: number, msaa: number) {
    if (w === this.w && h === this.h && this.scene.samples === msaa) return;
    this.w = w;
    this.h = h;
    this.scene.dispose();
    this.scene = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples: msaa, depthTexture: new T.DepthTexture(w, h, T.FloatType) });
    const hw = Math.max(2, w >> 1), hh = Math.max(2, h >> 1);
    this.ao.setSize(hw, hh);
    this.vol.setSize(hw, hh);
    this.velocity.setSize(hw, hh);
    this.comp.setSize(w, h);
    this.blurred.setSize(w, h);
    this.dofRT.setSize(w, h);
    this.bloom.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
  }

  private draw(r: T.WebGLRenderer, q: FullScreenQuad, to: T.WebGLRenderTarget | null) {
    r.setRenderTarget(to);
    q.render(r);
  }

  render(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera, sun: SunLight, smoke: Smoke, s: PostSettings, f: FrameInfo, screen: T.WebGLRenderTarget | null = null) {
    const u = this.u;
    u.tDepth.value = this.scene.depthTexture;
    u.uProj.value.copy(camera.projectionMatrix);
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uViewProj.value.copy(this.viewProj);
    u.uInvViewProj.value.copy(this.viewProj).invert();
    u.uPrevViewProj.value.copy(this.prevViewProj);
    u.uCam.value.copy(camera.position);
    camera.getWorldDirection(u.uFwd.value);
    u.uSunDir.value.copy(f.sunDir);
    u.uSunColor.value.copy(f.sunColor);
    u.uFogColor.value.copy(f.fogColor);
    u.uDensity.value = f.fogDensity;

    if (s.ao) {
      u.uTexel.value.set(1 / this.w, 1 / this.h);
      this.draw(renderer, this.aoPass, this.ao);
    }
    if (s.volumetrics) {
      const map = sun.shadow.map as any;
      u.uShadowOn.value = sun.castShadow && map?.depthTexture ? 1 : 0;
      u.tShadow.value = map?.depthTexture ?? null;
      const sh = sun.shadow as any;
      u.uShadowM.value[0].copy(sh.getMatrix(0));
      u.uShadowM.value[1].copy(sh.getMatrix(1));
      u.uCascade.value.set(sh._cascadeData[0].z, sh._cascadeData[1].y);
      u.tSmoke.value = smoke.tex;
      u.uSmokeOrigin.value.copy(smoke.origin);
      u.uSmokeOn.value = smoke.visible ? 1 : 0;
      u.uSteps.value = s.volSteps;
      u.uHeadPos.value.copy(f.headPos);
      u.uHeadOn.value = f.headOn;
      this.draw(renderer, this.volPass, this.vol);
    }
    // velocity of moving objects
    if (s.motionBlur) {
      for (const p of this.proxies) {
        const m = p.proxy.material as T.ShaderMaterial;
        let visible = true;
        for (let o: T.Object3D | null = p.src; o; o = o.parent) visible &&= o.visible;
        visible &&= Math.abs(p.src.matrixWorld.elements[12]) < 110;
        p.proxy.visible = visible;
        p.proxy.geometry = p.src.geometry;
        const prev = m.uniforms.uPrevModel.value as T.Matrix4;
        // teleporting vehicles (respawns) must not smear
        const jumped = Math.abs(prev.elements[12] - p.src.matrixWorld.elements[12]) > 12;
        prev.copy(p.proxy.userData.first || jumped ? p.src.matrixWorld : p.proxy.matrixWorld);
        p.proxy.userData.first = false;
        p.proxy.matrixWorld.copy(p.src.matrixWorld);
      }
      renderer.setRenderTarget(this.velocity);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(this.velocityScene, camera);
    }

    u.tColor.value = this.scene.texture;
    u.tAO.value = this.ao.texture;
    u.tVol.value = this.vol.texture;
    u.uAOOn.value = s.ao ? 1 : 0;
    u.uVolOn.value = s.volumetrics ? 1 : 0;
    u.uSSR.value = s.ssr ? 1 : 0;
    u.uHeat.value = s.haze ? f.heat : 0;
    u.uExhaust.value.copy(f.exhaust);
    u.uNitro.value = f.nitro;
    u.uTexel.value.set(1 / this.w, 1 / this.h);
    this.draw(renderer, this.compPass, this.comp);
    let last = this.comp;

    if (s.motionBlur) {
      u.tColor.value = last.texture;
      u.tVel.value = this.velocity.texture;
      u.uScrollDelta.value = f.scrollDelta;
      u.uShutter.value = Math.min(0.7, 1 / 170 / Math.max(f.dt, 1 / 240));
      this.draw(renderer, this.blurPass, this.blurred);
      last = this.blurred;
    }
    if (s.dof && f.aperture > 0.0005) {
      u.tColor.value = last.texture;
      u.uFocus.value = f.focus;
      u.uAperture.value = f.aperture;
      this.draw(renderer, this.dofPass, this.dofRT);
      last = this.dofRT;
    }

    if (s.bloom) {
      let src = last;
      this.bloom.forEach((t, i) => {
        u.tSmall.value = src.texture;
        u.uTexel.value.set(1 / src.width, 1 / src.height);
        u.uRadius.value = i === 0 ? 1 : 0;
        this.draw(renderer, this.down, t);
        src = t;
      });
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      for (let i = this.bloom.length - 1; i > 0; i--) {
        u.tSmall.value = this.bloom[i].texture;
        u.uTexel.value.set(1 / this.bloom[i].width, 1 / this.bloom[i].height);
        this.draw(renderer, this.up, this.bloom[i - 1]);
      }
      renderer.autoClear = auto;
    }
    u.tColor.value = last.texture;
    u.tBloom.value = this.bloom[0].texture;
    u.uBloom.value = s.bloom ? 0.11 : 0;
    u.uExposure.value = f.exposure;
    u.uGrade.value = f.grade;
    u.uRainLens.value = f.rainLens;
    u.uSpeed.value = f.speed;
    u.uDamage.value = f.damage;
    u.uTexel.value.set(1 / this.w, 1 / this.h);
    this.draw(renderer, this.final, screen);
    this.prevViewProj.copy(this.viewProj);
  }
}
