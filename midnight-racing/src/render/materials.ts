// render/materials.ts — Advanced material definitions: POM, clearcoat, wet surfaces.
// ShaderMaterial extensions for AAA visual quality.

import * as THREE from "three";

// --- Parallax Occlusion Mapping material modifier ---

export interface POMMaterialConfig {
  heightMap: THREE.Texture;
  heightScale: number;
  minLayers: number;
  maxLayers: number;
}

export function createPOMMaterial(
  baseMaterial: THREE.MeshStandardMaterial,
  config: POMMaterialConfig,
): THREE.ShaderMaterial {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsLib.lights,
      ...THREE.UniformsLib.fog,
      baseColor: { value: baseMaterial.color },
      map: { value: baseMaterial.map },
      normalMap: { value: baseMaterial.normalMap },
      heightMap: { value: config.heightMap },
      heightScale: { value: config.heightScale },
      minLayers: { value: config.minLayers },
      maxLayers: { value: config.maxLayers },
      metalness: { value: baseMaterial.metalness },
      roughness: { value: baseMaterial.roughness },
      time: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vViewPosition;
      varying vec3 vNormal;
      varying vec3 vWorldPosition;
      
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vViewPosition = -mvPosition.xyz;
        vWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 baseColor;
      uniform sampler2D map;
      uniform sampler2D normalMap;
      uniform sampler2D heightMap;
      uniform float heightScale;
      uniform int minLayers;
      uniform int maxLayers;
      uniform float metalness;
      uniform float roughness;
      
      varying vec2 vUv;
      varying vec3 vViewPosition;
      varying vec3 vNormal;
      varying vec3 vWorldPosition;
      
      // Parallax occlusion mapping
      vec2 parallaxOcclusionMapping(vec3 viewDir, vec2 texCoord) {
        float numLayers = mix(float(maxLayers), float(minLayers), abs(dot(vec3(0.0, 0.0, 1.0), viewDir)));
        float layerDepth = 1.0 / numLayers;
        float currentLayerDepth = 0.0;
        vec2 p = viewDir.xy / viewDir.z * heightScale;
        vec2 deltaTexCoord = p / numLayers;
        
        float currentDepthMapValue = 1.0 - texture2D(heightMap, texCoord).r;
        
        while (currentLayerDepth < currentDepthMapValue) {
          texCoord -= deltaTexCoord;
          currentDepthMapValue = 1.0 - texture2D(heightMap, texCoord).r;
          currentLayerDepth += layerDepth;
        }
        
        // Refine with linear interpolation
        vec2 prevTexCoord = texCoord + deltaTexCoord;
        float afterDepth = currentDepthMapValue - currentLayerDepth;
        float beforeDepth = (1.0 - texture2D(heightMap, prevTexCoord).r) - currentLayerDepth + layerDepth;
        float weight = afterDepth / (afterDepth - beforeDepth);
        return mix(texCoord, prevTexCoord, weight);
      }
      
      void main() {
        vec3 viewDir = normalize(vViewPosition);
        
        // Parallax mapping
        vec2 displacedUv = parallaxOcclusionMapping(viewDir, vUv);
        
        // Sample textures with displaced UVs
        vec4 texColor = texture2D(map, displacedUv);
        vec3 normal = texture2D(normalMap, displacedUv).rgb * 2.0 - 1.0;
        
        // Simple lighting
        vec3 lightDir = normalize(vec3(1.0, 1.0, 0.5));
        float diff = max(dot(normal, lightDir), 0.0);
        
        // Specular (Blinn-Phong)
        vec3 halfDir = normalize(lightDir + viewDir);
        float spec = pow(max(dot(normal, halfDir), 0.0), mix(8.0, 128.0, 1.0 - roughness));
        
        vec3 ambient = vec3(0.1);
        vec3 color = texColor.rgb * (ambient + diff) + vec3(spec) * metalness;
        
        // Edge darkening for depth illusion
        float edgeFactor = 1.0 - abs(dot(viewDir, vec3(0.0, 0.0, 1.0)));
        color *= mix(0.8, 1.0, edgeFactor);
        
        gl_FragColor = vec4(color, 1.0);
      }
    `,
    lights: true,
    fog: true,
  });

  return material;
}

// --- Clearcoat material (for car paint) ---

export interface ClearcoatConfig {
  baseColor: THREE.Color;
  clearcoatStrength: number;
  clearcoatRoughness: number;
  flakeDensity: number;
  flakeScale: number;
}

export function createClearcoatMaterial(config: ClearcoatConfig): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      baseColor: { value: config.baseColor },
      clearcoatStrength: { value: config.clearcoatStrength },
      clearcoatRoughness: { value: config.clearcoatRoughness },
      flakeDensity: { value: config.flakeDensity },
      flakeScale: { value: config.flakeScale },
      time: { value: 0 },
      viewPosition: { value: new THREE.Vector3() },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewPosition;
      varying vec3 vWorldPosition;
      varying vec2 vUv;
      
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vViewPosition = -mvPosition.xyz;
        vWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 baseColor;
      uniform float clearcoatStrength;
      uniform float clearcoatRoughness;
      uniform float flakeDensity;
      uniform float flakeScale;
      uniform float time;
      uniform vec3 viewPosition;
      
      varying vec3 vNormal;
      varying vec3 vViewPosition;
      varying vec3 vWorldPosition;
      varying vec2 vUv;
      
      // Simple noise for metallic flakes
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      
      float flakePattern(vec2 uv, float scale) {
        vec2 cell = floor(uv * scale);
        return step(1.0 - flakeDensity, hash(cell));
      }
      
      void main() {
        vec3 viewDir = normalize(vViewPosition);
        vec3 normal = normalize(vNormal);
        
        // Main light (moonlight)
        vec3 lightDir = normalize(vec3(0.3, 0.8, 0.5));
        vec3 lightColor = vec3(0.7, 0.8, 1.0);
        
        // Base layer (paint color)
        float NdotL = max(dot(normal, lightDir), 0.0);
        vec3 baseLit = baseColor * (NdotL * lightColor + vec3(0.05));
        
        // Clearcoat layer (thin transparent layer on top)
        vec3 halfVec = normalize(lightDir + viewDir);
        float NdotH = max(dot(normal, halfVec), 0.0);
        float clearcoatSpec = pow(NdotH, mix(16.0, 256.0, 1.0 - clearcoatRoughness));
        vec3 clearcoatColor = lightColor * clearcoatSpec * clearcoatStrength;
        
        // Metallic flakes in paint
        float flake = flakePattern(vUv + time * 0.01, flakeScale);
        vec3 flakeColor = vec3(flake * 0.3) * NdotL * lightColor;
        
        // Fresnel for clearcoat
        float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 5.0);
        vec3 fresnelColor = mix(vec3(0.04), vec3(1.0), fresnel) * 0.1;
        
        vec3 finalColor = baseLit + clearcoatColor + flakeColor + fresnelColor;
        
        gl_FragColor = vec4(finalColor, 1.0);
      }
    `,
  });
}

// --- Wet surface material (for rain effects) ---

export interface WetSurfaceConfig {
  wetness: number; // 0-1
  puddleScale: number;
  puddleThreshold: number;
}

export function createWetSurfaceModifier(
  baseMaterial: THREE.MeshStandardMaterial,
  config: WetSurfaceConfig,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      baseColor: { value: baseMaterial.color },
      map: { value: baseMaterial.map },
      normalMap: { value: baseMaterial.normalMap },
      wetness: { value: config.wetness },
      puddleScale: { value: config.puddleScale },
      puddleThreshold: { value: config.puddleThreshold },
      time: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPosition;
      
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vViewPosition = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 baseColor;
      uniform sampler2D map;
      uniform sampler2D normalMap;
      uniform float wetness;
      uniform float puddleScale;
      uniform float puddleThreshold;
      uniform float time;
      
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPosition;
      
      // Ripple pattern for puddles
      float ripple(vec2 p, float t) {
        return sin(length(p) * 20.0 - t * 3.0) * 0.5 + 0.5;
      }
      
      void main() {
        vec3 viewDir = normalize(vViewPosition);
        vec3 normal = normalize(vNormal);
        
        // Base color
        vec4 texColor = texture2D(map, vUv);
        vec3 color = texColor.rgb * baseColor;
        
        // Wetness darkening
        color *= mix(1.0, 0.7, wetness);
        
        // Puddle formation
        float puddle = smoothstep(puddleThreshold, puddleThreshold + 0.1, wetness);
        vec2 puddleUv = vUv * puddleScale;
        float puddleNoise = fract(sin(dot(puddleUv, vec2(12.9898, 78.233))) * 43758.5453);
        float puddleMask = puddle * step(puddleThreshold, puddleNoise);
        
        // Specular reflection on wet surfaces
        vec3 lightDir = normalize(vec3(0.3, 0.8, 0.5));
        vec3 halfVec = normalize(lightDir + viewDir);
        float specular = pow(max(dot(normal, halfVec), 0.0), 64.0);
        
        // Rain ripples on puddles
        float rippleEffect = ripple(puddleUv, time) * puddleMask * 0.1;
        
        color += specular * wetness * 0.3;
        color += rippleEffect * vec3(0.5, 0.7, 1.0);
        
        // Fresnel increase on wet surfaces
        float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 5.0);
        color += fresnel * wetness * 0.2;
        
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
}
