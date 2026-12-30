import * as T from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshBVH, MeshBVHUniformStruct, FloatVertexAttributeTexture, BVHShaderGLSL, SAH } from "three-mesh-bvh";

const MAX_MATS = 16;
const VERT = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`;

/**
 * Photo mode: a progressive GPU path tracer (BVH ray casting, GGX + clearcoat, next-event sun sampling,
 * 7-blade diaphragm lens) rendering a snapshot of the player's car.
 */
export class PathTracer {
  samples = 0;
  private a = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, depthBuffer: false });
  private b = this.a.clone();
  private trace: FullScreenQuad;
  private show: FullScreenQuad;
  private u: any;

  constructor(car: T.Object3D, env: T.DataTexture) {
    const matA: T.Vector4[] = [], matB: T.Vector4[] = [];
    const addMat = (c: T.Color, rough: number, metal: number, coat = 0, emit = 0) => {
      const a = new T.Vector4(c.r, c.g, c.b, rough), b = new T.Vector4(metal, coat, emit, 0);
      let i = matA.findIndex((m, k) => m.equals(a) && matB[k].equals(b));
      if (i < 0 && matA.length < MAX_MATS) {
        i = matA.push(a) - 1;
        matB.push(b);
      }
      return Math.max(i, 0);
    };
    const parts: T.BufferGeometry[] = [];
    const push = (src: T.BufferGeometry, m: T.Matrix4, id: (i: number) => number) => {
      const g = new T.BufferGeometry();
      const pos = src.attributes.position.clone(), nor = src.attributes.normal.clone();
      g.setAttribute("position", pos);
      g.setAttribute("normal", nor);
      g.setIndex(src.index ? src.index.clone() : [...Array(pos.count).keys()]);
      const ids = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) ids[i] = id(i);
      g.setAttribute("mat", new T.BufferAttribute(ids, 1));
      g.applyMatrix4(m);
      parts.push(g);
    };

    car.updateMatrixWorld(true);
    const toLocal = car.matrixWorld.clone().invert();
    car.traverse((o) => {
      const mesh = o as T.Mesh;
      if (!mesh.isMesh) return;
      const m = mesh.material as T.MeshPhysicalMaterial;
      if (!(m as any).isMeshStandardMaterial) return;
      const mtx = toLocal.clone().multiply(mesh.matrixWorld);
      const tag = mesh.geometry.getAttribute("tag");
      if (tag) {
        const paint = addMat(m.color, 0.38, 0.6, 1);
        const glass = addMat(new T.Color(0.012, 0.016, 0.02), 0.03, 0, 1);
        const trim = addMat(new T.Color(0.012, 0.012, 0.013), 0.5, 0);
        push(mesh.geometry, mtx, (i) => (tag.getX(i) > 0 ? glass : tag.getY(i) > 0 ? trim : paint));
      } else {
        const glow = m.emissive && m.emissive.getHex() ? (m.emissiveIntensity ?? 1) : 0;
        const id = glow ? addMat(m.emissive, 0.5, 0, 0, glow) : addMat(m.color, Math.max(0.08, m.roughness), m.metalness);
        push(mesh.geometry, mtx, () => id);
      }
    });
    // set: asphalt floor, a barrier and two softbox lights
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, id: number) =>
      push(new T.BoxGeometry(w, h, d), new T.Matrix4().makeTranslation(x, y, z), () => id);
    const ground = addMat(new T.Color(0.045, 0.047, 0.052), 0.22, 0);
    push(new T.CircleGeometry(60, 64).rotateX(-Math.PI / 2), new T.Matrix4(), () => ground);
    const concrete = addMat(new T.Color(0.35, 0.33, 0.3), 0.85, 0);
    box(40, 0.9, 0.3, 0, 0.45, -6.5, concrete);
    box(40, 0.008, 0.12, 0, 0.006, 2.4, addMat(new T.Color(0.6, 0.6, 0.6), 0.5, 0));
    const soft = addMat(new T.Color(1, 0.97, 0.92), 1, 0, 0, 2.2);
    box(5, 0.05, 1.2, 0, 4.2, 1.8, soft);
    box(5, 0.05, 0.5, 0, 3.6, -3.2, soft);

    const merged = mergeGeometries(parts)!;
    const bvh = new MeshBVH(merged, { strategy: SAH, targetLeafSize: 4 });
    const bvhU = new MeshBVHUniformStruct();
    bvhU.updateFrom(bvh);
    const normals = new FloatVertexAttributeTexture();
    normals.updateFrom(merged.attributes.normal as T.BufferAttribute);
    const ids = new FloatVertexAttributeTexture();
    ids.updateFrom(merged.attributes.mat as T.BufferAttribute);
    while (matA.length < MAX_MATS) {
      matA.push(new T.Vector4());
      matB.push(new T.Vector4());
    }

    this.u = {
      bvh: { value: bvhU },
      tNormal: { value: normals },
      tMat: { value: ids },
      tEnv: { value: env },
      tPrev: { value: null },
      uMatA: { value: matA },
      uMatB: { value: matB },
      uCamWorld: { value: new T.Matrix4() },
      uInvProj: { value: new T.Matrix4() },
      uRes: { value: new T.Vector2() },
      uFrame: { value: 0 },
      uFocus: { value: 6 },
      uAperture: { value: 0.05 },
      uSun: { value: new T.Vector3() },
      uSunColor: { value: new T.Color() },
      uExposure: { value: 1 },
    };

    this.trace = new FullScreenQuad(
      new T.ShaderMaterial({
        uniforms: this.u,
        vertexShader: VERT,
        depthTest: false,
        depthWrite: false,
        fragmentShader: `
          precision highp isampler2D; precision highp usampler2D;
          ${BVHShaderGLSL.common_functions}
          ${BVHShaderGLSL.bvh_struct_definitions}
          ${BVHShaderGLSL.bvh_ray_functions}
          uniform BVH bvh; uniform sampler2D tNormal,tMat,tEnv,tPrev;
          uniform vec4 uMatA[${MAX_MATS}], uMatB[${MAX_MATS}];
          uniform mat4 uCamWorld,uInvProj; uniform vec2 uRes; uniform float uFrame,uFocus,uAperture; uniform vec3 uSun,uSunColor;
          varying vec2 vUv;
          uint seed;
          float rnd(){ seed = seed*747796405u+2891336453u; uint w=((seed>>((seed>>28u)+4u))^seed)*277803737u; return float((w>>22u)^w)/4294967295.0; }
          vec3 envMap(vec3 d){
            float az=atan(d.z,d.x)/6.2831853+0.5;
            if(d.y<0.0) return texture2D(tEnv, vec2(az,0.05)).rgb*0.25;
            return texture2D(tEnv, vec2(az, sqrt(clamp(d.y,0.0,1.0))*(63.0/64.0)+0.5/64.0)).rgb;
          }
          vec3 cosDir(vec3 n){ float a=rnd()*6.2831853, z=rnd()*2.0-1.0; return normalize(n+vec3(sqrt(1.0-z*z)*vec2(cos(a),sin(a)),z)); }
          vec3 ggx(vec3 n, float rough){ float a=rough*rough, r1=rnd(), r2=rnd(); float ct=sqrt((1.0-r1)/(1.0+(a*a-1.0)*r1)), st=sqrt(max(0.0,1.0-ct*ct)), ph=6.2831853*r2;
            vec3 up=abs(n.y)<0.99?vec3(0,1,0):vec3(1,0,0); vec3 tx=normalize(cross(up,n)), ty=cross(n,tx); return normalize(tx*st*cos(ph)+ty*st*sin(ph)+n*ct); }
          float D_GGX(float nh, float rough){ float a2=pow(rough,4.0); float d=nh*nh*(a2-1.0)+1.0; return a2/(3.14159*d*d); }
          bool hitScene(vec3 ro, vec3 rd, out uvec4 face, out vec3 fn, out vec3 bary, out float side, out float dist){ return bvhIntersectFirstHit(bvh, ro, rd, face, fn, bary, side, dist); }
          void main(){
            seed = uint(gl_FragCoord.x)*1973u + uint(gl_FragCoord.y)*9277u + uint(uFrame)*26699u + 1u; rnd();
            vec2 uv = (gl_FragCoord.xy + vec2(rnd(),rnd())-0.5)/uRes;
            vec4 v = uInvProj*vec4(uv*2.0-1.0,1.0,1.0);
            vec3 ro = uCamWorld[3].xyz;
            vec3 rd = normalize(mat3(uCamWorld)*(v.xyz/v.w));
            // thin lens with a seven-blade diaphragm
            vec3 fwd = -uCamWorld[2].xyz;
            vec3 focal = ro + rd*(uFocus/dot(rd,fwd));
            float k = floor(rnd()*7.0), a0=6.2831853*k/7.0, a1=6.2831853*(k+1.0)/7.0; float r1=sqrt(rnd()), r2=rnd();
            vec2 lens = (mix(vec2(cos(a0),sin(a0)), vec2(cos(a1),sin(a1)), r2)*r1)*uAperture;
            ro += uCamWorld[0].xyz*lens.x + uCamWorld[1].xyz*lens.y;
            rd = normalize(focal-ro);
            vec3 sunDir = normalize(uSun);
            vec3 col = vec3(0.0), tp = vec3(1.0);
            for(int bounce=0; bounce<5; bounce++){
              uvec4 face; vec3 fn, bary; float side, dist;
              if(!hitScene(ro,rd,face,fn,bary,side,dist)){ col += tp*envMap(rd); break; }
              vec3 n = normalize(textureSampleBarycoord(tNormal, bary, face.xyz).xyz);
              vec3 gn = fn*side;
              if(dot(n,rd)>0.0) n=-n;
              if(dot(n,gn)<0.1) n=gn;
              int id = int(texelFetch1D(tMat, face.x).r+0.5);
              vec4 A=uMatA[id], B=uMatB[id];
              vec3 albedo=A.rgb; float rough=max(A.a,0.02), metal=B.x, coat=B.y;
              if(B.z>0.0){ col += tp*albedo*B.z; break; }
              vec3 p = ro+rd*dist + gn*0.0015;
              vec3 V=-rd; float nv=max(dot(n,V),1e-3);
              // sun: next event estimation
              vec3 sl = normalize(sunDir + (vec3(rnd(),rnd(),rnd())-0.5)*0.03);
              float nl = dot(n,sl);
              if(nl>0.0){
                uvec4 f2; vec3 n2,b2; float s2,d2;
                if(!hitScene(p,sl,f2,n2,b2,s2,d2)){
                  vec3 H=normalize(V+sl); vec3 F0=mix(vec3(0.04),albedo,metal);
                  vec3 F=F0+(1.0-F0)*pow(1.0-max(dot(V,H),0.0),5.0);
                  vec3 spec = F*min(D_GGX(max(dot(n,H),0.0),max(rough,0.08)),40.0)*0.25/max(nv,0.1);
                  col += tp*uSunColor*(albedo*(1.0-metal)*nl/3.14159 + spec*nl);
                }
              }
              // clearcoat lobe
              float fc = 0.04+0.96*pow(1.0-nv,5.0);
              if(rnd() < fc*coat){ rd = reflect(rd, ggx(n,0.03)); }
              else {
                vec3 F0 = mix(vec3(0.04),albedo,metal);
                vec3 F = F0+(1.0-F0)*pow(1.0-nv,5.0)*(1.0-rough*0.7);
                float ps = clamp(dot(F,vec3(0.333)),0.08,0.95); if(metal>0.5) ps = 1.0;
                if(rnd()<ps){ vec3 h=ggx(n,rough); rd=reflect(rd,h); tp*=F/ps; }
                else { rd=cosDir(n); tp*=albedo*(1.0-metal)/(1.0-ps); }
              }
              if(dot(rd,gn)<=0.0) rd = reflect(rd,gn);
              ro = p;
              if(bounce>2){ float q=max(tp.r,max(tp.g,tp.b)); if(rnd()>q) break; tp/=max(q,0.01); }
            }
            col = min(col, vec3(20.0));
            vec3 prev = texture2D(tPrev,vUv).rgb;
            gl_FragColor = vec4(mix(prev, col, 1.0/(uFrame+1.0)), 1.0);
          }`,
      })
    );
    this.show = new FullScreenQuad(
      new T.ShaderMaterial({
        uniforms: { tColor: { value: null }, uExposure: this.u.uExposure },
        vertexShader: VERT,
        depthTest: false,
        depthWrite: false,
        fragmentShader: `uniform sampler2D tColor; uniform float uExposure; varying vec2 vUv;
          void main(){ vec3 x=texture2D(tColor,vUv).rgb*uExposure*0.62; x=clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0);
            x=pow(x,vec3(1.0/2.2)); vec2 c=vUv-0.5; x*=1.0-dot(c,c)*0.35; gl_FragColor=vec4(x,1.0); }`,
      })
    );
  }

  reset() {
    this.samples = 0;
  }

  render(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera, w: number, h: number, sun: T.Vector3, sunColor: T.Color, focus: number, aperture: number, exposure: number) {
    if (this.a.width !== w || this.a.height !== h) {
      this.a.setSize(w, h);
      this.b.setSize(w, h);
      this.reset();
    }
    const u = this.u;
    u.uRes.value.set(w, h);
    u.uCamWorld.value.copy(camera.matrixWorld);
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uSun.value.copy(sun);
    u.uSunColor.value.copy(sunColor);
    u.uFocus.value = focus;
    u.uAperture.value = aperture;
    u.uExposure.value = exposure;
    if (this.samples < 600) {
      u.uFrame.value = this.samples++;
      u.tPrev.value = this.a.texture;
      renderer.setRenderTarget(this.b);
      this.trace.render(renderer);
      [this.a, this.b] = [this.b, this.a];
    }
    (this.show.material as T.ShaderMaterial).uniforms.tColor.value = this.a.texture;
    renderer.setRenderTarget(null);
    this.show.render(renderer);
  }

  dispose() {
    this.a.dispose();
    this.b.dispose();
    this.trace.dispose();
    this.show.dispose();
  }
}
