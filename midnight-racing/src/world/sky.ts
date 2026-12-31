// world/sky.ts — Procedural sky dome with stars for midnight atmosphere.

import * as THREE from "three";

export interface SkyConfig {
  starCount: number;
  starSize: number;
  skyColor: THREE.Color;
  groundColor: THREE.Color;
}

export const DEFAULT_SKY_CONFIG: SkyConfig = {
  starCount: 2000,
  starSize: 0.5,
  skyColor: new THREE.Color(0x050710),
  groundColor: new THREE.Color(0x0a0f1a),
};

export function createSky(scene: THREE.Scene, config = DEFAULT_SKY_CONFIG): THREE.Mesh {
  // Sky dome (large inverted sphere)
  const skyGeo = new THREE.SphereGeometry(500, 32, 32);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      topColor: { value: config.skyColor },
      bottomColor: { value: config.groundColor },
      offset: { value: 20 },
      exponent: { value: 0.6 },
    },
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      uniform float offset;
      uniform float exponent;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition + offset).y;
        gl_FragColor = vec4(mix(bottomColor, topColor, max(pow(max(h, 0.0), exponent), 0.0)), 1.0);
      }
    `,
    side: THREE.BackSide,
  });

  const sky = new THREE.Mesh(skyGeo, skyMat);
  scene.add(sky);

  // Star field
  const starGeo = new THREE.BufferGeometry();
  const starPositions = new Float32Array(config.starCount * 3);
  const starSizes = new Float32Array(config.starCount);

  for (let i = 0; i < config.starCount; i++) {
    // Random position on sphere surface
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const r = 400;

    starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = r * Math.cos(phi);
    starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    starSizes[i] = config.starSize * (0.5 + Math.random() * 0.5);
  }

  starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute("size", new THREE.BufferAttribute(starSizes, 1));

  const starMat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: config.starSize,
    transparent: true,
    opacity: 0.8,
    sizeAttenuation: true,
  });

  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);

  return sky;
}

export function updateSky(sky: THREE.Mesh, time: number): void {
  // Subtle star twinkle
  const mat = (sky.parent?.children.find(c => c instanceof THREE.Points) as THREE.Points)?.material as THREE.PointsMaterial;
  if (mat) {
    mat.opacity = 0.7 + Math.sin(time * 0.5) * 0.1;
  }
}
