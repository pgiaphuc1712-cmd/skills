// world/canyon.ts — Mountain Canyon biome: switchbacks, cliffs, guardrails, overlooks.
// RESEARCH.md §4.1 implementation.

import * as THREE from "three";

export interface CanyonConfig {
  roadWidth: number;        // meters
  totalLength: number;      // meters (spline arc length)
  cliffHeight: number;      // meters
  cliffWidth: number;       // meters (depth of canyon)
  switchbackRadius: number; // meters
  guardrailSpacing: number; // meters between posts
  overlookCount: number;    // number of scenic overlooks
}

export const DEFAULT_CANYON_CONFIG: CanyonConfig = {
  roadWidth: 7,
  totalLength: 3000,
  cliffHeight: 80,
  cliffWidth: 40,
  switchbackRadius: 30,
  guardrailSpacing: 5,
  overlookCount: 3,
};

export interface CanyonBiome {
  group: THREE.Group;
  road: THREE.Mesh;
  cliffs: THREE.Group;
  guardrails: THREE.InstancedMesh;
  overlooks: THREE.Group;
  colliders: Array<{ x: number; z: number; width: number; depth: number }>;
}

/**
 * Create Mountain Canyon biome.
 * Winding road with towering cliffs + guardrails + overlooks.
 */
export function createCanyonBiome(config = DEFAULT_CANYON_CONFIG): CanyonBiome {
  const group = new THREE.Group();
  group.name = "Canyon";

  const colliders: Array<{ x: number; z: number; width: number; depth: number }> = [];

  // --- Road (ribbon along spline) ---
  const roadSegments = 200;
  const roadGeo = new THREE.PlaneGeometry(config.roadWidth, config.totalLength, 1, roadSegments);
  const roadMat = new THREE.MeshStandardMaterial({
    color: 0x2a2a3a,
    roughness: 0.9,
    metalness: 0.05,
  });
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0, config.totalLength / 2);
  road.receiveShadow = true;
  group.add(road);

  // Add winding by deforming road vertices
  const posAttr = roadGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const z = posAttr.getY(i) + config.totalLength / 2;
    const t = z / config.totalLength;
    // Sinusoidal winding
    const xOffset = Math.sin(t * Math.PI * 4) * 50 + Math.sin(t * Math.PI * 7) * 30;
    posAttr.setX(i, posAttr.getX(i) + xOffset);
    // Elevation changes
    const yOffset = Math.sin(t * Math.PI * 2) * 20 + t * 40; // climbing
    posAttr.setZ(i, yOffset);
  }
  posAttr.needsUpdate = true;
  roadGeo.computeVertexNormals();

  // --- Cliffs (towering rock walls on both sides) ---
  const cliffs = new THREE.Group();
  cliffs.name = "Cliffs";

  const cliffSegments = 20; // Reduced from 50 for performance
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < cliffSegments; i++) {
      const t = i / cliffSegments;
      const z = t * config.totalLength;
      const xBase = side * (config.roadWidth / 2 + config.cliffWidth / 2);
      const xOffset = Math.sin(t * Math.PI * 4) * 50 + Math.sin(t * Math.PI * 7) * 30;
      const x = xBase + xOffset;
      const yOffset = Math.sin(t * Math.PI * 2) * 20 + t * 40;

      // Random cliff geometry (irregular boxes)
      const height = config.cliffHeight * (0.7 + Math.random() * 0.6);
      const width = config.cliffWidth * (0.8 + Math.random() * 0.4);
      const depth = config.totalLength / cliffSegments * 1.1;

      const cliffGeo = new THREE.BoxGeometry(width, height, depth);
      const cliffMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.3 + Math.random() * 0.1, 0.2 + Math.random() * 0.1, 0.15),
        roughness: 0.95,
        metalness: 0.05,
      });
      const cliff = new THREE.Mesh(cliffGeo, cliffMat);
      cliff.position.set(x, yOffset + height / 2, z);
      cliff.rotation.y = Math.random() * 0.2 - 0.1;
      cliff.castShadow = false; // Disable shadows for performance
      cliff.receiveShadow = false;
      cliffs.add(cliff);

      // Collider (wall)
      colliders.push({
        x: x + side * width / 2,
        z,
        width: width / 2 + 2,
        depth: depth / 2,
      });
    }
  }
  group.add(cliffs);

  // --- Guardrails (metal posts + rail on outside of curves - reduced for performance) ---
  const guardrailGeo = new THREE.CylinderGeometry(0.05, 0.05, 1);
  const guardrailMat = new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.8 });
  const maxGuardrails = 100; // Limit guardrail count
  const guardrails = new THREE.InstancedMesh(guardrailGeo, guardrailMat, maxGuardrails);

  const dummy = new THREE.Object3D();
  let grIdx = 0;
  for (let z = 0; z < config.totalLength && grIdx < maxGuardrails; z += config.guardrailSpacing * 2) { // Increased spacing
    const t = z / config.totalLength;
    const xOffset = Math.sin(t * Math.PI * 4) * 50 + Math.sin(t * Math.PI * 7) * 30;
    const yOffset = Math.sin(t * Math.PI * 2) * 20 + t * 40;

    // Place on outside of curves
    const curvature = Math.cos(t * Math.PI * 4) * 4 * Math.PI / config.totalLength;
    const side = curvature > 0 ? -1 : 1;

    const x = side * (config.roadWidth / 2 + 0.3) + xOffset;
    dummy.position.set(x, yOffset + 0.5, z);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    guardrails.setMatrixAt(grIdx, dummy.matrix);
    grIdx++;
  }
  guardrails.instanceMatrix.needsUpdate = true;
  group.add(guardrails);

  // --- Overlooks (scenic pull-offs) ---
  const overlooks = new THREE.Group();
  overlooks.name = "Overlooks";
  for (let i = 0; i < config.overlookCount; i++) {
    const t = (i + 1) / (config.overlookCount + 1);
    const z = t * config.totalLength;
    const xOffset = Math.sin(t * Math.PI * 4) * 50 + Math.sin(t * Math.PI * 7) * 30;
    const yOffset = Math.sin(t * Math.PI * 2) * 20 + t * 40;
    const side = i % 2 === 0 ? -1 : 1;

    // Overlook platform
    const platformGeo = new THREE.BoxGeometry(10, 0.3, 8);
    const platformMat = new THREE.MeshStandardMaterial({ color: 0x444444, roughness: 0.8 });
    const platform = new THREE.Mesh(platformGeo, platformMat);
    platform.position.set(
      side * (config.roadWidth / 2 + 6) + xOffset,
      yOffset + 0.15,
      z,
    );
    platform.receiveShadow = true;
    overlooks.add(platform);

    // Guardrail around overlook
    const railGeo = new THREE.BoxGeometry(10, 1, 0.1);
    const rail = new THREE.Mesh(railGeo, guardrailMat);
    rail.position.set(
      side * (config.roadWidth / 2 + 11) + xOffset,
      yOffset + 0.5,
      z,
    );
    overlooks.add(rail);
  }
  group.add(overlooks);

  return { group, road, cliffs, guardrails, overlooks, colliders };
}
