// world/urban.ts — Urban District biome: grid layout, neon signs, streetlights, parking decks.
// RESEARCH.md §4.1 implementation.

import * as THREE from "three";

export interface UrbanConfig {
  gridSize: number;          // meters (block size)
  blocksX: number;           // number of blocks in X
  blocksZ: number;           // number of blocks in Z
  streetWidth: number;       // meters
  buildingHeightMin: number; // meters
  buildingHeightMax: number; // meters
  neonDensity: number;       // 0-1 (chance of neon sign per building)
  streetlightSpacing: number; // meters
}

export const DEFAULT_URBAN_CONFIG: UrbanConfig = {
  gridSize: 50,
  blocksX: 10,
  blocksZ: 10,
  streetWidth: 8,
  buildingHeightMin: 15,
  buildingHeightMax: 60,
  neonDensity: 0.4,
  streetlightSpacing: 15,
};

export interface UrbanBiome {
  group: THREE.Group;
  buildings: THREE.InstancedMesh;
  streetlights: THREE.InstancedMesh;
  neonSigns: THREE.InstancedMesh;
  roads: THREE.Mesh;
  colliders: Array<{ x: number; z: number; width: number; depth: number }>;
}

/**
 * Create Urban District biome.
 * Grid-based layout with procedural buildings + neon + streetlights.
 */
export function createUrbanBiome(config = DEFAULT_URBAN_CONFIG): UrbanBiome {
  const group = new THREE.Group();
  group.name = "UrbanDistrict";

  const colliders: Array<{ x: number; z: number; width: number; depth: number }> = [];

  // --- Roads (ground plane with grid pattern) ---
  const roadGeo = new THREE.PlaneGeometry(
    config.blocksX * (config.gridSize + config.streetWidth),
    config.blocksZ * (config.gridSize + config.streetWidth),
  );
  const roadMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a2e,  // dark asphalt
    roughness: 0.7,
    metalness: 0.2,
  });
  const roads = new THREE.Mesh(roadGeo, roadMat);
  roads.rotation.x = -Math.PI / 2;
  roads.receiveShadow = false;
  group.add(roads);

  // --- Neon road markings (glowing lines) ---
  const neonLineGeo = new THREE.PlaneGeometry(0.3, 100);
  const neonLineMat = new THREE.MeshBasicMaterial({
    color: 0x00ffff,
    transparent: true,
    opacity: 0.8,
  });
  const neonLine = new THREE.Mesh(neonLineGeo, neonLineMat);
  neonLine.rotation.x = -Math.PI / 2;
  neonLine.position.y = 0.01;
  group.add(neonLine);

  // Side neon strips
  for (const side of [-1, 1]) {
    const sideNeon = new THREE.Mesh(neonLineGeo, neonLineMat.clone());
    sideNeon.material.color.setHex(side === -1 ? 0xff00ff : 0xffff00);
    sideNeon.rotation.x = -Math.PI / 2;
    sideNeon.position.set(side * (config.gridSize + config.streetWidth) * config.blocksX / 2, 0.01, 0);
    sideNeon.rotation.z = Math.PI / 2;
    group.add(sideNeon);
  }

  // --- Buildings (instanced boxes - reduced for performance) ---
  const buildingGeo = new THREE.BoxGeometry(1, 1, 1);
  const buildingMat = new THREE.MeshStandardMaterial({
    color: 0x0f0f1e,  // dark concrete
    roughness: 0.7,
    metalness: 0.2,
  });
  const maxBuildings = Math.min(50, config.blocksX * config.blocksZ);
  const buildings = new THREE.InstancedMesh(buildingGeo, buildingMat, maxBuildings);
  buildings.castShadow = false; // Disable shadows for performance
  buildings.receiveShadow = false;

  const dummy = new THREE.Object3D();
  let idx = 0;
  for (let bx = 0; bx < config.blocksX && idx < maxBuildings; bx += 2) { // Skip every other block
    for (let bz = 0; bz < config.blocksZ && idx < maxBuildings; bz += 2) {
      const x = bx * (config.gridSize + config.streetWidth) + config.gridSize / 2;
      const z = bz * (config.gridSize + config.streetWidth) + config.gridSize / 2;

      // Random height
      const height = config.buildingHeightMin + Math.random() * (config.buildingHeightMax - config.buildingHeightMin);
      const width = config.gridSize * 0.8;
      const depth = config.gridSize * 0.8;

      dummy.position.set(x, height / 2, z);
      dummy.scale.set(width, height, depth);
      dummy.updateMatrix();
      buildings.setMatrixAt(idx, dummy.matrix);

      // Collider
      colliders.push({ x, z, width: width / 2, depth: depth / 2 });

      idx++;
    }
  }
  buildings.instanceMatrix.needsUpdate = true;
  group.add(buildings);

  // --- Streetlights (instanced cylinders, NO point lights for performance) ---
  const streetlightGeo = new THREE.CylinderGeometry(0.1, 0.1, 5);
  const streetlightMat = new THREE.MeshStandardMaterial({ color: 0xffaa44, emissive: 0xffaa44, emissiveIntensity: 0.5 });
  const streetlightCount = Math.min(20, Math.ceil((config.blocksX * (config.gridSize + config.streetWidth)) / config.streetlightSpacing) * 2);
  const streetlights = new THREE.InstancedMesh(streetlightGeo, streetlightMat, streetlightCount);

  let slIdx = 0;
  for (let x = 0; x < config.blocksX * (config.gridSize + config.streetWidth) && slIdx < streetlightCount; x += config.streetlightSpacing * 3) {
    for (let side = 0; side < 2 && slIdx < streetlightCount; side++) {
      const z = side === 0 ? -config.streetWidth / 2 : config.blocksZ * (config.gridSize + config.streetWidth) + config.streetWidth / 2;
      dummy.position.set(x, 2.5, z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      streetlights.setMatrixAt(slIdx, dummy.matrix);
      slIdx++;
    }
  }
  streetlights.instanceMatrix.needsUpdate = true;
  group.add(streetlights);

  // --- Neon signs (instanced emissive planes on buildings - reduced for performance) ---
  const neonGeo = new THREE.PlaneGeometry(3, 1);
  const neonMat = new THREE.MeshStandardMaterial({
    color: 0x00ffff,
    emissive: 0x00ffff,
    emissiveIntensity: 1.5,
    side: THREE.DoubleSide,
  });
  const maxNeon = Math.min(20, Math.floor(maxBuildings * config.neonDensity));
  const neonSigns = new THREE.InstancedMesh(neonGeo, neonMat, maxNeon);

  const neonColors = [0x00ffff, 0xff00ff, 0xffff00, 0x00ff00, 0xff0088]; // cyan, magenta, yellow, green, pink
  let neonIdx = 0;
  for (let i = 0; i < maxNeon && i < maxBuildings; i += 2) { // Skip every other building
    const bx = i % config.blocksX;
    const bz = Math.floor(i / config.blocksX);
    const x = bx * (config.gridSize + config.streetWidth) + config.gridSize / 2;
    const z = bz * (config.gridSize + config.streetWidth) + config.gridSize / 2;

    const height = config.buildingHeightMin + Math.random() * (config.buildingHeightMax - config.buildingHeightMin);
    const neonY = height * 0.7; // 70% up the building

    // Random face (front/back/left/right)
    const face = Math.floor(Math.random() * 4);
    dummy.position.set(
      x + (face === 0 ? config.gridSize * 0.4 : face === 2 ? -config.gridSize * 0.4 : 0),
      neonY,
      z + (face === 1 ? config.gridSize * 0.4 : face === 3 ? -config.gridSize * 0.4 : 0),
    );
    dummy.rotation.y = face * Math.PI / 2;
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    neonSigns.setMatrixAt(neonIdx, dummy.matrix);

    // Random color (emissive, NO point lights)
    const color = new THREE.Color(neonColors[Math.floor(Math.random() * neonColors.length)]);
    neonSigns.setColorAt(neonIdx, color);

    neonIdx++;
  }
  neonSigns.instanceMatrix.needsUpdate = true;
  if (neonSigns.instanceColor) neonSigns.instanceColor.needsUpdate = true;
  group.add(neonSigns);

  return { group, buildings, streetlights, neonSigns, roads, colliders };
}

/**
 * Update urban biome (animate neon flicker, etc.).
 */
export function updateUrbanBiome(biome: UrbanBiome, time: number): void {
  // Neon flicker (random opacity changes)
  const neonMat = biome.neonSigns.material as THREE.MeshStandardMaterial;
  neonMat.emissiveIntensity = 1.2 + Math.sin(time * 5) * 0.3;
}
