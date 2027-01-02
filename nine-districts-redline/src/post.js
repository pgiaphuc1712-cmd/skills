// Post-processing: bloom, colour grade, vignette, grain, chromatic aberration,
// radial speed lines and the impact flash.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uFlash: { value: 0 },
    uVignette: { value: 0.95 },
    uGrain: { value: 0.013 },
    uAberration: { value: 0.0014 },
    uSaturation: { value: 1.12 },
    uContrast: { value: 1.1 },
    uLift: { value: new THREE.Color(0.004, 0.005, 0.012) },
    uGain: { value: new THREE.Color(1.03, 1.0, 0.98) },
    uTint: { value: new THREE.Color(0.5, 0.7, 1.0) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uSpeed;
    uniform float uFlash;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uAberration;
    uniform float uSaturation;
    uniform float uContrast;
    uniform vec3 uLift;
    uniform vec3 uGain;
    uniform vec3 uTint;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    void main() {
      vec2 uv = vUv;
      vec2 center = uv - 0.5;
      float dist = length(center);

      // chromatic aberration grows with distance from centre and speed
      float amount = uAberration * (1.0 + uSpeed * 3.2) * (0.35 + dist * 2.0);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + center * amount).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - center * amount).b;

      // radial speed lines
      float ang = atan(center.y, center.x);
      float lines = pow(abs(sin(ang * 96.0 + sin(uTime * 3.0 + ang * 7.0) * 0.35)), 22.0);
      lines *= smoothstep(0.18, 0.85, dist);
      col += uTint * lines * uSpeed * 0.22;

      // vignette
      float vig = smoothstep(1.05, 0.25, dist * 1.28);
      col *= mix(1.0, vig, uVignette * 0.85);

      // grade in perceptual space (the pass runs after tone mapping)
      col = col * uGain + uLift;
      col = (col - 0.5) * uContrast + 0.5;
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      col = max(col, vec3(0.0));

      // film grain
      float grain = hash(uv * vec2(1920.0, 1080.0) + fract(uTime) * 137.0) - 0.5;
      col += grain * uGrain;

      // impact flash
      col = mix(col, vec3(1.0, 0.94, 0.9), uFlash * 0.55);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class Post {
  constructor(renderer, scene, camera, quality = { scale: 1, bloom: true }) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = quality;
    this.composer = new EffectComposer(renderer);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * quality.scale);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.46,
      0.72,
      0.86,
    );
    this.composer.addPass(this.bloom);
    // tone map + sRGB first, then grade in display space
    this.output = new OutputPass();
    this.composer.addPass(this.output);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.enabled = true;
  }

  setQuality(q) {
    this.quality = q;
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * q.scale);
    this.bloom.enabled = !!q.bloom;
  }

  setSize(w, h) {
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w, h);
  }

  update({ time, speed, flash }) {
    this.grade.uniforms.uTime.value = time;
    this.grade.uniforms.uSpeed.value = speed;
    this.grade.uniforms.uFlash.value = flash;
  }

  render() {
    this.composer.render();
  }
}
