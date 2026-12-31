// render/shadows.ts — Cascaded Shadow Maps (CSM) for large outdoor scenes.
// 3-4 cascades with logarithmic partitioning for driving game distances.

import * as THREE from "three";

export interface CascadeLevel {
  camera: THREE.OrthographicCamera;
  renderTarget: THREE.WebGLRenderTarget;
  size: number; // World units covered
  near: number;
  far: number;
}

export interface CSMConfig {
  cascadeCount: number;
  maxDistance: number;
  mapSize: number;
  bias: number;
  normalBias: number;
}

export interface CascadeShadowMaps {
  config: CSMConfig;
  cascades: CascadeLevel[];
  lightDirection: THREE.Vector3;
  update(lightDir: THREE.Vector3, cameraPos: THREE.Vector3, frustum: THREE.Frustum): void;
  getShadowMaterial(): THREE.Material;
  dispose(): void;
}

const DEFAULT_CSM_CONFIG: CSMConfig = {
  cascadeCount: 4,
  maxDistance: 500,
  mapSize: 2048,
  bias: -0.0005,
  normalBias: 0.02,
};

export function createCSM(config?: Partial<CSMConfig>): CascadeShadowMaps {
  const cfg = { ...DEFAULT_CSM_CONFIG, ...config };
  const cascades: CascadeLevel[] = [];

  // Logarithmic partitioning: each cascade covers more distance
  // C0: 0-20m, C1: 20-60m, C2: 60-180m, C3: 180-500m
  const partitions = [0.04, 0.12, 0.36, 1.0]; // Fraction of maxDistance
  let prevPartition = 0;

  for (let i = 0; i < cfg.cascadeCount; i++) {
    const size = cfg.maxDistance * partitions[i];
    const near = cfg.maxDistance * prevPartition;
    const far = size;
    prevPartition = partitions[i];

    const camera = new THREE.OrthographicCamera(
      -size / 2, size / 2,
      size / 2, -size / 2,
      0.1, far - near + 200,
    );

    const renderTarget = new THREE.WebGLRenderTarget(cfg.mapSize, cfg.mapSize, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.DepthFormat,
      type: THREE.UnsignedShortType,
    });

    cascades.push({ camera, renderTarget, size, near, far });
  }

  const lightDirection = new THREE.Vector3(0.5, -1, 0.3).normalize();

  // Depth material for shadow rendering
  const shadowMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
  });

  return {
    config: cfg,
    cascades,
    lightDirection,

    update(lightDir: THREE.Vector3, cameraPos: THREE.Vector3, _frustum: THREE.Frustum) {
      lightDirection.copy(lightDir).normalize();

      for (const cascade of cascades) {
        // Position shadow camera above the camera, looking along light direction
        const offset = lightDirection.clone().multiplyScalar(-cascade.far * 0.5);
        cascade.camera.position.copy(cameraPos).add(offset);
        cascade.camera.position.y += cascade.far * 0.8;
        cascade.camera.lookAt(cameraPos.x, 0, cameraPos.z);
        cascade.camera.updateMatrixWorld();

        // Update orthographic bounds to cover cascade area
        const halfSize = cascade.size / 2;
        cascade.camera.left = -halfSize;
        cascade.camera.right = halfSize;
        cascade.camera.top = halfSize;
        cascade.camera.bottom = -halfSize;
        cascade.camera.updateProjectionMatrix();
      }
    },

    getShadowMaterial() {
      return shadowMaterial;
    },

    dispose() {
      for (const cascade of cascades) {
        cascade.renderTarget.dispose();
      }
      shadowMaterial.dispose();
    },
  };
}

// --- GTAO (Ground Truth Ambient Occlusion) ---
// Screen-space AO using horizon-based method

export interface GTAOPass {
  material: THREE.ShaderMaterial;
  renderTarget: THREE.WebGLRenderTarget;
  apply(
    renderer: THREE.WebGLRenderer,
    depthTexture: THREE.Texture,
    normalTexture: THREE.Texture,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): THREE.WebGLRenderTarget;
  dispose(): void;
}

export function createGTAOPass(width: number, height: number): GTAOPass {
  const renderTarget = new THREE.WebGLRenderTarget(width, height, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
  });

  const material = new THREE.ShaderMaterial({
    uniforms: {
      tDepth: { value: null },
      tNormal: { value: null },
      resolution: { value: new THREE.Vector2(width, height) },
      cameraNear: { value: 0.1 },
      cameraFar: { value: 1000 },
      cameraProjectionMatrix: { value: new THREE.Matrix4() },
      cameraInverseProjectionMatrix: { value: new THREE.Matrix4() },
      cameraWorldMatrix: { value: new THREE.Matrix4() },
      intensity: { value: 1.5 },
      distanceFallOff: { value: 1.0 },
      samples: { value: 4 },
      screenSpaceRadius: { value: 40.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDepth;
      uniform sampler2D tNormal;
      uniform vec2 resolution;
      uniform float cameraNear;
      uniform float cameraFar;
      uniform mat4 cameraProjectionMatrix;
      uniform mat4 cameraInverseProjectionMatrix;
      uniform mat4 cameraWorldMatrix;
      uniform float intensity;
      uniform float distanceFallOff;
      uniform int samples;
      uniform float screenSpaceRadius;
      varying vec2 vUv;
      
      float linearizeDepth(float depth) {
        float z = depth * 2.0 - 1.0;
        return (2.0 * cameraNear * cameraFar) / (cameraFar + cameraNear - z * (cameraFar - cameraNear));
      }
      
      vec3 getViewPosition(vec2 uv, float depth) {
        vec4 clipPos = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
        vec4 viewPos = cameraInverseProjectionMatrix * clipPos;
        return viewPos.xyz / viewPos.w;
      }
      
      void main() {
        float depth = texture2D(tDepth, vUv).r;
        if (depth >= 1.0) {
          gl_FragColor = vec4(1.0);
          return;
        }
        
        vec3 viewPos = getViewPosition(vUv, depth);
        vec3 normal = texture2D(tNormal, vUv).rgb * 2.0 - 1.0;
        
        float ao = 0.0;
        float radius = screenSpaceRadius / depth;
        float angleStep = 6.28318 / float(samples);
        
        for (int i = 0; i < 4; i++) {
          float angle = float(i) * angleStep;
          vec2 dir = vec2(cos(angle), sin(angle));
          
          for (int j = 1; j <= 4; j++) {
            vec2 sampleUv = vUv + dir * float(j) * radius / resolution;
            float sampleDepth = texture2D(tDepth, sampleUv).r;
            vec3 samplePos = getViewPosition(sampleUv, sampleDepth);
            
            vec3 diff = samplePos - viewPos;
            float dist = length(diff);
            vec3 sampleDir = diff / dist;
            
            float NdotS = max(dot(normal, sampleDir) - 0.1, 0.0);
            float falloff = 1.0 - smoothstep(0.0, 1.0, dist * distanceFallOff);
            ao += NdotS * falloff;
          }
        }
        
        ao = 1.0 - (ao / 16.0) * intensity;
        ao = clamp(ao, 0.0, 1.0);
        ao = pow(ao, 2.2); // Gamma correction
        
        gl_FragColor = vec4(vec3(ao), 1.0);
      }
    `,
  });

  return {
    material,
    renderTarget,

    apply(
      renderer: THREE.WebGLRenderer,
      depthTexture: THREE.Texture,
      normalTexture: THREE.Texture,
      camera: THREE.PerspectiveCamera,
      w: number,
      h: number,
    ): THREE.WebGLRenderTarget {
      material.uniforms.tDepth.value = depthTexture;
      material.uniforms.tNormal.value = normalTexture;
      material.uniforms.resolution.value.set(w, h);
      material.uniforms.cameraNear.value = camera.near;
      material.uniforms.cameraFar.value = camera.far;
      material.uniforms.cameraProjectionMatrix.value = camera.projectionMatrix;
      material.uniforms.cameraInverseProjectionMatrix.value = camera.projectionMatrixInverse;
      material.uniforms.cameraWorldMatrix.value = camera.matrixWorld;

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
