// render/volumetric.ts — Volumetric light shafts (god rays) and atmospheric scattering.
// Uses raymarching through a 3D noise volume for light scattering effects.

import * as THREE from "three";

// --- Volumetric Light Shafts (God Rays) ---

export interface VolumetricLightPass {
  material: THREE.ShaderMaterial;
  renderTarget: THREE.WebGLRenderTarget;
  update(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    lightScreenPos: THREE.Vector2,
    dt: number,
  ): void;
  dispose(): void;
}

export function createVolumetricLightPass(width: number, height: number): VolumetricLightPass {
  // Lower resolution for performance
  const renderTarget = new THREE.WebGLRenderTarget(width / 2, height / 2, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
  });

  const material = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      lightPosition: { value: new THREE.Vector2(0.5, 0.5) },
      exposure: { value: 0.2 },
      decay: { value: 0.97 },
      density: { value: 0.9 },
      weight: { value: 0.5 },
      samples: { value: 60 },
      time: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform vec2 lightPosition;
      uniform float exposure;
      uniform float decay;
      uniform float density;
      uniform float weight;
      uniform int samples;
      uniform float time;
      varying vec2 vUv;
      
      void main() {
        vec2 texCoord = vUv;
        vec2 deltaTexCoord = (texCoord - lightPosition);
        deltaTexCoord *= 1.0 / float(samples) * density;
        
        float illuminationDecay = 1.0;
        vec4 color = texture2D(tDiffuse, texCoord);
        vec4 result = color;
        
        for (int i = 0; i < 60; i++) {
          if (i >= samples) break;
          texCoord -= deltaTexCoord;
          vec4 sampleColor = texture2D(tDiffuse, texCoord);
          sampleColor *= illuminationDecay * weight;
          result += sampleColor;
          illuminationDecay *= decay;
        }
        
        // Add subtle noise to prevent banding
        float noise = fract(sin(dot(vUv + time * 0.01, vec2(12.9898, 78.233))) * 43758.5453);
        result.rgb += noise * 0.005;
        
        gl_FragColor = result * exposure;
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
  });

  let time = 0;

  return {
    material,
    renderTarget,

    update(
      renderer: THREE.WebGLRenderer,
      scene: THREE.Scene,
      camera: THREE.PerspectiveCamera,
      lightScreenPos: THREE.Vector2,
      dt: number,
    ) {
      time += dt;
      material.uniforms.tDiffuse.value = null; // Will be set by render pipeline
      material.uniforms.lightPosition.value.copy(lightScreenPos);
      material.uniforms.time.value = time;

      const quadScene = new THREE.Scene();
      quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));

      renderer.setRenderTarget(renderTarget);
      renderer.render(quadScene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
      renderer.setRenderTarget(null);
    },

    dispose() {
      renderTarget.dispose();
      material.dispose();
    },
  };
}

// --- Atmospheric Scattering (Raymarched) ---

export interface AtmosphericScattering {
  material: THREE.ShaderMaterial;
  renderTarget: THREE.WebGLRenderTarget;
  update(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    sunDirection: THREE.Vector3,
    width: number,
    height: number,
  ): THREE.WebGLRenderTarget;
  dispose(): void;
}

export function createAtmosphericScattering(width: number, height: number): AtmosphericScattering {
  const renderTarget = new THREE.WebGLRenderTarget(width / 4, height / 4, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
  });

  const material = new THREE.ShaderMaterial({
    uniforms: {
      sunDirection: { value: new THREE.Vector3(0.5, 0.3, 0.8) },
      cameraPosition: { value: new THREE.Vector3() },
      rayleighCoeff: { value: new THREE.Vector3(5.5e-6, 13.0e-6, 22.4e-6) },
      mieCoeff: { value: 21e-6 },
      rayleighScaleHeight: { value: 7994 },
      mieScaleHeight: { value: 1200 },
      earthRadius: { value: 6360e3 },
      atmosphereRadius: { value: 6420e3 },
      sunIntensity: { value: 20.0 },
      numSamples: { value: 16 },
      numSamplesLight: { value: 8 },
    },
    vertexShader: `
      varying vec3 vRayOrigin;
      varying vec3 vRayDirection;
      uniform vec3 cameraPosition;
      uniform mat4 cameraInverseProjectionMatrix;
      uniform mat4 cameraInverseViewMatrix;
      
      void main() {
        vUv = uv;
        vec4 clipPos = vec4(uv * 2.0 - 1.0, 1.0, 1.0);
        vec4 viewPos = cameraInverseProjectionMatrix * clipPos;
        viewPos /= viewPos.w;
        vec4 worldPos = cameraInverseViewMatrix * vec4(viewPos.xyz, 1.0);
        
        vRayOrigin = cameraPosition;
        vRayDirection = normalize(worldPos.xyz - cameraPosition);
        
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `.replace('vUv', 'vec2 vUv; varying vec2 vUvOut; void _placeholder(){} // '),
    fragmentShader: `
      uniform vec3 sunDirection;
      uniform vec3 cameraPosition;
      uniform vec3 rayleighCoeff;
      uniform float mieCoeff;
      uniform float rayleighScaleHeight;
      uniform float mieScaleHeight;
      uniform float earthRadius;
      uniform float atmosphereRadius;
      uniform float sunIntensity;
      uniform int numSamples;
      uniform int numSamplesLight;
      
      varying vec3 vRayOrigin;
      varying vec3 vRayDirection;
      
      const float PI = 3.14159265359;
      
      float rayleighPhase(float cosTheta) {
        return (3.0 / (16.0 * PI)) * (1.0 + cosTheta * cosTheta);
      }
      
      float miePhase(float cosTheta, float g) {
        float g2 = g * g;
        return (3.0 / (8.0 * PI)) * ((1.0 - g2) * (1.0 + cosTheta * cosTheta)) /
               (pow(1.0 + g2 - 2.0 * g * cosTheta, 1.5) * (2.0 + g2));
      }
      
      vec2 raySphereIntersection(vec3 origin, vec3 dir, float radius) {
        float b = dot(origin, dir);
        float c = dot(origin, origin) - radius * radius;
        float disc = b * b - c;
        if (disc < 0.0) return vec2(-1.0);
        disc = sqrt(disc);
        return vec2(-b - disc, -b + disc);
      }
      
      void main() {
        vec3 origin = vRayOrigin;
        vec3 dir = vRayDirection;
        
        // Simplified sky color based on view angle
        float cosTheta = dot(dir, sunDirection);
        float height = length(origin) - earthRadius;
        
        // Rayleigh and Mie scattering contributions
        vec3 rayleigh = rayleighCoeff * rayleighPhase(cosTheta);
        vec3 mie = vec3(mieCoeff) * miePhase(cosTheta, 0.76);
        
        // Height-based density
        float density = exp(-height / rayleighScaleHeight);
        
        // Simple sky color
        vec3 skyColor = (rayleigh + mie) * sunIntensity * density * 1e5;
        skyColor = clamp(skyColor, 0.0, 1.0);
        
        gl_FragColor = vec4(skyColor, 1.0);
      }
    `,
  });

  return {
    material,
    renderTarget,

    update(
      renderer: THREE.WebGLRenderer,
      camera: THREE.PerspectiveCamera,
      sunDirection: THREE.Vector3,
      _width: number,
      _height: number,
    ): THREE.WebGLRenderTarget {
      material.uniforms.sunDirection.value.copy(sunDirection);
      material.uniforms.cameraPosition.value.copy(camera.position);

      const scene = new THREE.Scene();
      scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
      renderer.setRenderTarget(renderTarget);
      renderer.render(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
      renderer.setRenderTarget(null);

      return renderTarget;
    },

    dispose() {
      renderTarget.dispose();
      material.dispose();
    },
  };
}
