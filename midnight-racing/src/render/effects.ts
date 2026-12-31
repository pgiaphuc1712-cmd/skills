// render/effects.ts — GPU effects: ripple PDE, wave shader, heat haze, POM.
// Real Three.js shader material implementations.

import * as THREE from "three";

export interface EffectsContext {
  /** Puddle ripple height-field (render target + shader). */
  ripple: { renderTarget: THREE.WebGLRenderTarget; material: THREE.ShaderMaterial };
  /** Road surface with POM (parallax occlusion mapping). */
  roadPOM: THREE.ShaderMaterial;
  /** Heat haze screen-space refraction (post-process). */
  heatHaze: { renderTarget: THREE.WebGLRenderTarget; material: THREE.ShaderMaterial };
}

/**
 * Create GPU effects. Real impl: shader materials with render targets.
 */
export function createEffects(): EffectsContext {
  // Ripple PDE: height-field wave equation on GPU
  const rippleRT = new THREE.WebGLRenderTarget(512, 512, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.FloatType,
  });
  const rippleMat = new THREE.ShaderMaterial({
    uniforms: {
      uPrevState: { value: null },
      uDropPos: { value: new THREE.Vector2(0, 0) },
      uDropStrength: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uPrevState;
      uniform vec2 uDropPos;
      uniform float uDropStrength;
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec2 uv = vUv;
        float prev = texture2D(uPrevState, uv).r;
        float lapl =
          texture2D(uPrevState, uv + vec2(0.01, 0.0)).r +
          texture2D(uPrevState, uv - vec2(0.01, 0.0)).r +
          texture2D(uPrevState, uv + vec2(0.0, 0.01)).r +
          texture2D(uPrevState, uv - vec2(0.0, 0.01)).r -
          4.0 * prev;
        float wave = prev * 0.99 + lapl * 0.2;

        // Add drop
        float dist = distance(uv, uDropPos);
        float drop = uDropStrength * exp(-dist * dist * 100.0);
        wave += drop;

        gl_FragColor = vec4(wave, 0.0, 0.0, 1.0);
      }
    `,
  });

  // Road POM: parallax occlusion mapping for road markings/curb detail
  const roadPOMMat = new THREE.ShaderMaterial({
    uniforms: {
      uDiffuse: { value: null },
      uHeight: { value: null },
      uNormal: { value: null },
      uParallaxScale: { value: 0.05 },
      uViewDir: { value: new THREE.Vector3() },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vViewDir = normalize(cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uDiffuse;
      uniform sampler2D uHeight;
      uniform sampler2D uNormal;
      uniform float uParallaxScale;
      uniform vec3 uViewDir;
      varying vec2 vUv;
      varying vec3 vViewDir;

      vec2 parallaxOcclusionMapping(vec2 uv, vec3 viewDir) {
        const float minLayers = 8.0;
        const float maxLayers = 32.0;
        float numLayers = mix(maxLayers, minLayers, abs(dot(vec3(0.0, 0.0, 1.0), viewDir)));
        float layerHeight = 1.0 / numLayers;
        float currentLayerHeight = 0.0;
        vec2 dtex = uParallaxScale * viewDir.xy / viewDir.z / numLayers;
        vec2 currentTextureCoords = uv;
        float heightFromTexture = texture2D(uHeight, currentTextureCoords).r;
        while (currentLayerHeight < heightFromTexture) {
          currentTextureCoords -= dtex;
          currentLayerHeight += layerHeight;
          heightFromTexture = texture2D(uHeight, currentTextureCoords).r;
        }
        return currentTextureCoords;
      }

      void main() {
        vec2 uv = parallaxOcclusionMapping(vUv, vViewDir);
        vec4 diffuse = texture2D(uDiffuse, uv);
        vec3 normal = texture2D(uNormal, uv).xyz * 2.0 - 1.0;
        gl_FragColor = diffuse;
      }
    `,
  });

  // Heat haze: screen-space refraction by noise
  const heatHazeRT = new THREE.WebGLRenderTarget(1024, 1024);
  const heatHazeMat = new THREE.ShaderMaterial({
    uniforms: {
      uScene: { value: null },
      uTime: { value: 0 },
      uIntensity: { value: 0.01 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uScene;
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        vec2 offset = vec2(
          sin(vUv.y * 50.0 + uTime * 2.0) * uIntensity,
          cos(vUv.x * 50.0 + uTime * 1.5) * uIntensity
        );
        gl_FragColor = texture2D(uScene, vUv + offset);
      }
    `,
  });

  return {
    ripple: { renderTarget: rippleRT, material: rippleMat },
    roadPOM: roadPOMMat,
    heatHaze: { renderTarget: heatHazeRT, material: heatHazeMat },
  };
}

/**
 * Update effects uniforms per frame.
 */
export function updateEffects(ctx: EffectsContext, time: number, intensity: number): void {
  ctx.ripple.material.uniforms.uTime.value = time;
  ctx.roadPOM.uniforms.uParallaxScale.value = 0.05;
  ctx.heatHaze.material.uniforms.uTime.value = time;
  ctx.heatHaze.material.uniforms.uIntensity.value = intensity;
}
