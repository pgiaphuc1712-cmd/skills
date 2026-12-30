import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { U } from './shared.js';

const VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// Screen-space ambient occlusion: normal-free hemisphere sampling reconstructed from depth.
const AO_FS = /* glsl */`
precision highp float;
uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform vec2 uRes; uniform mat4 uInvProj;
uniform float uRadius; uniform float uStrength; varying vec2 vUv;
vec3 viewPos(vec2 uv) {
  float d = texture2D(tDepth, uv).x * 2.0 - 1.0;
  vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d, 1.0);
  return p.xyz / p.w;
}
float h12(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec4 base = texture2D(tDiffuse, vUv);
  vec3 P = viewPos(vUv);
  if (P.z < -900.0 || abs(P.z) > 5000.0) { gl_FragColor = base; return; }
  vec3 N = normalize(cross(dFdx(P), dFdy(P)));
  float occ = 0.0;
  float rnd = h12(gl_FragCoord.xy) * 6.2831;
  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    float ang = fi * 2.399963 + rnd;
    float r = (fi + 0.5) / 12.0;
    vec3 s = vec3(cos(ang), sin(ang), 0.0) * r * uRadius;
    s.z = sqrt(max(0.0, 1.0 - r * r)) * uRadius * 0.5 + 0.02;
    // orient sample into the hemisphere of N
    vec3 T = normalize(abs(N.z) < 0.99 ? cross(N, vec3(0.0, 0.0, 1.0)) : vec3(1.0, 0.0, 0.0));
    vec3 B = cross(N, T);
    vec3 Q = P + (T * s.x + B * s.y + N * s.z);
    vec4 proj = vec4(0.0);
    vec4 clip = vec4(Q, 1.0);
    // project using the same inverse as depth: approximate with screen-space offset
    vec2 suv = vUv + (T.xy * s.x + B.xy * s.y) * (uRadius / max(-P.z, 1.0)) * 0.5;
    float sd = viewPos(clamp(suv, 0.001, 0.999)).z;
    float range = smoothstep(0.0, 1.0, uRadius / max(abs(P.z - sd), 0.0001));
    occ += (sd > Q.z + 0.03 ? 1.0 : 0.0) * range;
  }
  float ao = 1.0 - clamp(occ / 12.0 * uStrength, 0.0, 0.85);
  gl_FragColor = vec4(base.rgb * ao, base.a);
}`;

// Volumetric fog + god rays: raymarch the view ray to scene depth, scatter sun and sky light.
const FOG_FS = /* glsl */`
precision highp float; precision highp sampler3D;
uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform sampler3D tNoise;
uniform mat4 uInvProj; uniform mat4 uCamWorld; uniform vec3 uCamPos; uniform vec3 uSunDir; uniform vec3 uSunCol;
uniform vec3 uFogCol; uniform float uDensity; uniform int uSteps; uniform float uTime; uniform float uShaft;
uniform float uNear; uniform float uFar; uniform float uDay; varying vec2 vUv;
float hg(float c, float g) { return (1.0 - g * g) / (4.0 * 3.14159 * pow(1.0 + g * g - 2.0 * g * c, 1.5)); }
vec3 worldPos(vec2 uv, float d) {
  vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 w = uCamWorld * vec4(p.xyz / p.w, 1.0);
  return w.xyz;
}
void main() {
  vec4 scene = texture2D(tDiffuse, vUv);
  float depth = texture2D(tDepth, vUv).x;
  vec3 wp = worldPos(vUv, depth);
  vec3 ro = uCamPos;
  vec3 rd0 = wp - ro;
  float dist = length(rd0);
  float maxT = min(dist, 2600.0);
  vec3 rd = rd0 / max(dist, 1e-4);
  float dt = maxT / float(uSteps);
  float T = 1.0; vec3 L = vec3(0.0);
  float cosT = dot(rd, uSunDir);
  float ph = hg(cosT, 0.62);
  for (int i = 0; i < 40; i++) {
    if (i >= uSteps) break;
    float t = (float(i) + 0.5) * dt;
    vec3 p = ro + rd * t;
    // fog density falls off with height; FBM from the noise volume adds wispy structure
    float hfall = exp(-max(p.y, 0.0) * 0.012);
    float n = texture(tNoise, fract(p * 0.0011 + vec3(uTime * 0.004, 0.0, uTime * 0.002))).r;
    float dens = uDensity * (0.35 + 0.9 * n) * hfall;
    // in-scatter: sun (phase-weighted) plus sky ambient
    vec3 sc = uSunCol * ph * (0.6 + uShaft) + uFogCol * 0.6;
    L += T * dens * sc * dt * 3.0;
    T *= exp(-dens * dt);
    if (T < 0.02) break;
  }
  // sky pixels (depth == 1) get full fog colour toward the horizon
  float sky = step(0.9999, depth);
  vec3 col = scene.rgb * T + L;
  col = mix(col, uFogCol * 1.4, sky * 0.4 * uDensity * 900.0 * (1.0 - uDay * 0.6));
  gl_FragColor = vec4(col, scene.a);
}`;

// Diaphragm depth of field: hexagonal (six-blade) aperture disc sampling with circle-of-confusion from depth.
const DOF_FS = /* glsl */`
precision highp float;
uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform vec2 uRes; uniform float uFocus; uniform float uAperture;
uniform float uNear; uniform float uFar; uniform mat4 uProjInv; varying vec2 vUv;
float linDepth(float d) { float z = d * 2.0 - 1.0; return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear)); }
void main() {
  float d = texture2D(tDepth, vUv).x;
  float z = linDepth(d);
  float coc = clamp(abs(z - uFocus) / max(z, 1.0) * uAperture, 0.0, 14.0) * step(d, 0.99999);
  vec4 acc = texture2D(tDiffuse, vUv);
  float wsum = 1.0;
  vec2 px = 1.0 / uRes;
  for (int ring = 1; ring <= 3; ring++) {
    float rr = float(ring) / 3.0;
    for (int k = 0; k < 6; k++) {
      // hexagon vertices, rotated by ring for a 'bokeh' swirl
      float a = float(k) * 1.0471976 + float(ring) * 0.35;
      vec2 o = vec2(cos(a), sin(a)) * coc * rr * px;
      vec4 s = texture2D(tDiffuse, vUv + o);
      float sd = linDepth(texture2D(tDepth, vUv + o).x);
      float w = (sd < z - 1.0 && abs(sd - z) > 1.0) ? 1.6 : 1.0;   // near objects bleed over sharp ones
      acc += s * w; wsum += w;
    }
  }
  gl_FragColor = acc / wsum;
}`;

// Final grade: radial motion blur, chromatic aberration (nitrous), heat haze, colour grade, vignette, grain.
const GRADE_FS = /* glsl */`
precision highp float;
uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uBlur; uniform float uCA; uniform float uHeat;
uniform float uTime; uniform vec3 uLift; uniform vec3 uGain; uniform float uSat; uniform float uContrast;
uniform float uVignette; uniform float uGrain; uniform float uExposure; varying vec2 vUv;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 sampleCA(vec2 uv, float k) {
  vec2 c = uv - 0.5;
  return vec3(texture2D(tDiffuse, uv + c * k).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - c * k).b);
}
void main() {
  vec2 uv = vUv;
  // heat haze: refraction distortion strongest near the bottom-centre (exhaust/road heat)
  float heatMask = smoothstep(0.55, 0.0, uv.y) * 0.0 + smoothstep(0.45, 1.0, 1.0 - uv.y) * (0.5 + 0.5 * exp(-pow((uv.x - 0.5) * 2.2, 2.0)));
  vec2 hw = vec2(sin(uv.y * 40.0 + uTime * 6.0), cos(uv.x * 30.0 - uTime * 4.5)) * 0.0025 * uHeat * heatMask;
  uv += hw;
  // radial motion blur from screen centre
  vec3 col = vec3(0.0);
  vec2 c = uv - 0.5;
  float wsum = 0.0;
  for (int i = 0; i < 12; i++) {
    float f = 1.0 - uBlur * 0.09 * float(i) / 12.0;
    vec2 suv = 0.5 + c * f;
    float w = 1.0 - float(i) / 16.0;
    col += texture2D(tDiffuse, suv).rgb * w;
    wsum += w;
  }
  col /= wsum;
  // chromatic aberration (nitrous / high speed)
  if (uCA > 0.0) col = mix(col, sampleCA(uv, uCA * 0.03), clamp(uCA * 4.0, 0.0, 1.0));
  col *= uExposure;
  // colour grade: lift / gain, contrast, saturation
  col = col * uGain + uLift;
  col = (col - 0.18) * uContrast + 0.18;
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSat);
  // vignette + grain
  float v = smoothstep(1.05, 0.25, length((vUv - 0.5) * vec2(1.0, 0.8)) * 1.6);
  col *= mix(1.0 - uVignette, 1.0, v);
  col += (h21(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * uGrain;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

export class PostFX {
  constructor(renderer, scene, camera, quality) {
    this.renderer = renderer; this.scene = scene; this.camera = camera; this.q = quality;
    const size = renderer.getSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x * renderer.getPixelRatio(), size.y * renderer.getPixelRatio(), {
      type: THREE.HalfFloatType, samples: quality.msaa, depthBuffer: true,
    });
    rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height);
    rt.depthTexture.type = THREE.UnsignedIntType;
    this.depthTex = rt.depthTexture;
    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(renderer.getPixelRatio());
    this.composer.setSize(size.x, size.y);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.ao = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, tDepth: { value: this.depthTex }, uRes: { value: new THREE.Vector2() },
        uInvProj: { value: new THREE.Matrix4() }, uRadius: { value: 1.2 }, uStrength: { value: 1.1 } },
      vertexShader: VS, fragmentShader: AO_FS });
    this.fog = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, tDepth: { value: this.depthTex }, tNoise: { value: null },
        uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: U.uCamPos,
        uSunDir: U.uSunDir, uSunCol: U.uSunCol, uFogCol: { value: new THREE.Color(0.05, 0.07, 0.12) }, uDensity: { value: 0.00035 },
        uSteps: { value: 12 }, uTime: U.uTime, uShaft: { value: 0.6 }, uNear: { value: 0.5 }, uFar: { value: 9000 }, uDay: { value: 0 } },
      vertexShader: VS, fragmentShader: FOG_FS });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.6, 0.55, 0.92);
    this.dof = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, tDepth: { value: this.depthTex }, uRes: { value: new THREE.Vector2() },
        uFocus: { value: 12 }, uAperture: { value: 0.0 }, uNear: { value: 0.5 }, uFar: { value: 9000 }, uProjInv: { value: null } },
      vertexShader: VS, fragmentShader: DOF_FS });
    this.grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2() }, uBlur: { value: 0 }, uCA: { value: 0 },
        uHeat: { value: 0 }, uTime: U.uTime, uLift: { value: new THREE.Vector3(0, 0, 0) }, uGain: { value: new THREE.Vector3(1, 1, 1) },
        uSat: { value: 1.05 }, uContrast: { value: 1.08 }, uVignette: { value: 0.35 }, uGrain: { value: 0.012 }, uExposure: { value: 1.0 } },
      vertexShader: VS, fragmentShader: GRADE_FS });
    this.output = new OutputPass();
    this.composer.addPass(this.ao);
    this.composer.addPass(this.fog);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.dof);
    this.composer.addPass(this.grade);
    this.composer.addPass(this.output);
    this.setQuality(quality);
  }
  setQuality(q) {
    this.q = q;
    this.ao.enabled = q.ao;
    this.dof.enabled = q.dof;
    this.bloom.strength = 0.6 * q.bloom;
    this.fog.uniforms.uSteps.value = q.volSteps;
  }
  setNoise(tex) { this.fog.uniforms.tNoise.value = tex; }
  setSize(w, h, pr) {
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    const W = w * pr, H = h * pr;
    this.ao.uniforms.uRes.value.set(W, H);
    this.dof.uniforms.uRes.value.set(W, H);
    this.grade.uniforms.uRes.value.set(W, H);
  }
  // Per-frame update of camera-dependent uniforms and screen effects.
  update({ speedFactor = 0, nitro = 0, heat = 0, aperture = 0, focus = 12, grade, fogDensity = 0.00035, fogCol, day = 1, shaft = 0.6, time = 0 }) {
    const cam = this.camera;
    cam.updateMatrixWorld();
    this.ao.uniforms.uInvProj.value.copy(cam.projectionMatrixInverse);
    this.fog.uniforms.uInvProj.value.copy(cam.projectionMatrixInverse);
    this.fog.uniforms.uCamWorld.value.copy(cam.matrixWorld);
    this.fog.uniforms.uDensity.value = fogDensity;
    this.fog.uniforms.uFogCol.value.copy(fogCol);
    this.fog.uniforms.uDay.value = day;
    this.fog.uniforms.uShaft.value = shaft;
    this.fog.uniforms.uFar.value = cam.far;
    this.fog.uniforms.uNear.value = cam.near;
    this.dof.uniforms.uNear.value = cam.near;
    this.dof.uniforms.uFar.value = cam.far;
    this.dof.uniforms.uFocus.value = focus;
    this.dof.uniforms.uAperture.value = aperture;
    this.grade.uniforms.uBlur.value = speedFactor;
    this.grade.uniforms.uCA.value = nitro;
    this.grade.uniforms.uHeat.value = this.q.heatHaze ? heat : 0;
    if (grade) {
      this.grade.uniforms.uLift.value.set(...grade.lift);
      this.grade.uniforms.uGain.value.set(...grade.gain);
      this.grade.uniforms.uSat.value = grade.sat;
      this.grade.uniforms.uContrast.value = grade.contrast;
      this.grade.uniforms.uVignette.value = grade.vignette;
      this.grade.uniforms.uExposure.value = grade.exposure;
    }
  }
  render() { this.composer.render(); }
}
