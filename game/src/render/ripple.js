import * as THREE from 'three';

// GPU wave-equation simulation (ping-pong). R = current height, G = previous height.
// Rain drops are injected as gaussian impulses; the result is used as a normal perturbation on wet roads.
const FS = /* glsl */`
  precision highp float;
  uniform sampler2D tPrev; uniform vec2 uTexel; uniform float uDamp;
  uniform vec3 uDrops[8]; uniform int uDropCount; varying vec2 vUv;
  void main() {
    vec2 p = texture2D(tPrev, vUv).rg;
    float cur = p.r, prev = p.g;
    float n = texture2D(tPrev, vUv + vec2(uTexel.x, 0.0)).r + texture2D(tPrev, vUv - vec2(uTexel.x, 0.0)).r
            + texture2D(tPrev, vUv + vec2(0.0, uTexel.y)).r + texture2D(tPrev, vUv - vec2(0.0, uTexel.y)).r;
    float h = (n * 0.5 - prev) * uDamp;
    for (int i = 0; i < 8; i++) {
      if (i >= uDropCount) break;
      vec2 d = vUv - uDrops[i].xy;
      h += uDrops[i].z * exp(-dot(d, d) * 6000.0);
    }
    gl_FragColor = vec4(h, cur, 0.0, 1.0);
  }`;
const VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class RippleSim {
  constructor(renderer, size = 256) {
    this.renderer = renderer;
    this.size = size;
    const opts = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.a = new THREE.WebGLRenderTarget(size, size, opts);
    this.b = new THREE.WebGLRenderTarget(size, size, opts);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tPrev: { value: this.a.texture }, uTexel: { value: new THREE.Vector2(1 / size, 1 / size) }, uDamp: { value: 0.985 },
        uDrops: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) }, uDropCount: { value: 0 } },
      vertexShader: VS, fragmentShader: FS,
    });
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.scene.add(this.quad);
    this.drops = [];
    this.spawnAcc = 0;
    this.rnd = (() => { let s = 99; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  }
  get texture() { return this.a.texture; }
  // rate = drops per second (rain intensity), wet = 0..1
  update(renderer, dt, rate) {
    this.spawnAcc += rate * dt;
    const drops = [];
    while (this.spawnAcc >= 1 && drops.length < 8) {
      this.spawnAcc -= 1;
      drops.push(new THREE.Vector3(this.rnd(), this.rnd(), 0.9 + this.rnd() * 0.5));
    }
    drops.forEach((d, i) => this.mat.uniforms.uDrops.value[i].copy(d));
    this.mat.uniforms.uDropCount.value = drops.length;
    this.mat.uniforms.tPrev.value = this.a.texture;
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.b);
    renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(prevTarget);
    const t = this.a; this.a = this.b; this.b = t;
  }
}
