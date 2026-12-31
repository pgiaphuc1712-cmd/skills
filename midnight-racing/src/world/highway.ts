// world/highway.ts — Highway biome: multi-lane expressways, interchanges, gantries.
// RESEARCH.md §4.1 implementation.

import * as THREE from "three";

export interface HighwayConfig {
  length: number;          // meters
  lanes: number;           // number of lanes each direction
  laneWidth: number;       // meters
  dividerWidth: number;    // meters
  shoulderWidth: number;   // meters
  rampSpacing: number;     // meters between on/off ramps
  tunnelSegments: number;  // number of tunnel sections
  tunnelLength: number;    // meters per tunnel
}

export const DEFAULT_HIGHWAY_CONFIG: HighwayConfig = {
  length: 5000,
  lanes: 3,
  laneWidth: 3.7,
  dividerWidth: 3,
  shoulderWidth: 3,
  rampSpacing: 800,
  tunnelSegments: 3,
  tunnelLength: 300,
};

export interface HighwayBiome {
  group: THREE.Group;
  road: THREE.Mesh;
  barriers: THREE.InstancedMesh;
  gantries: THREE.InstancedMesh;
  tunnels: THREE.Group;
  streetlights: THREE.InstancedMesh;
  colliders: Array<{ x: number; z: number; width: number; depth: number }>;
}

/**
 * Create Highway biome.
 * Straight multi-lane expressway with tunnels + gantries.
 */
export function createHighwayBiome(config = DEFAULT_HIGHWAY_CONFIG): HighwayBiome {
  const group = new THREE.Group();
  group.name = "Highway";

  const colliders: Array<{ x: number; z: number; width: number; depth: number }> = [];
  const totalWidth = config.lanes * 2 * config.laneWidth + config.dividerWidth + config.shoulderWidth * 2;

  // --- Road surface ---
  const roadGeo = new THREE.PlaneGeometry(totalWidth, config.length);
  const roadMat = new THREE.MeshStandardMaterial({
    color: 0x222233,  // dark asphalt
    roughness: 0.85,
    metalness: 0.05,
  });
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0, config.length / 2);
  road.receiveShadow = true;
  group.add(road);

  // --- Lane markings (simplified - fewer dashes for performance) ---
  const dashGeo = new THREE.PlaneGeometry(0.15, 4);
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const maxDashes = 200; // Limit total dash count
  const dashes = new THREE.InstancedMesh(dashGeo, dashMat, maxDashes);

  const dummy = new THREE.Object3D();
  let dashIdx = 0;
  for (let lane = 1; lane < config.lanes * 2 && dashIdx < maxDashes; lane++) {
    if (lane === config.lanes) continue; // skip center divider
    const laneX = -totalWidth / 2 + config.shoulderWidth + lane * config.laneWidth;
    for (let z = 0; z < config.length && dashIdx < maxDashes; z += 20) { // Increased spacing
      dummy.position.set(laneX, 0.01, z);
      dummy.rotation.x = -Math.PI / 2;
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      dashes.setMatrixAt(dashIdx, dummy.matrix);
      dashIdx++;
    }
  }
  dashes.instanceMatrix.needsUpdate = true;
  group.add(dashes);

  // --- Barriers (simplified - fewer barriers for performance) ---
  const barrierGeo = new THREE.BoxGeometry(0.5, 1, 4);
  const barrierMat = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.6 });
  const maxBarriers = 300; // Limit total barrier count
  const barriers = new THREE.InstancedMesh(barrierGeo, barrierMat, maxBarriers);
  barriers.castShadow = false; // Disable shadows for performance

  let barrierIdx = 0;
  for (let z = 0; z < config.length && barrierIdx < maxBarriers - 2; z += 8) { // Increased spacing
    // Left barrier
    dummy.position.set(-totalWidth / 2 - 0.5, 0.5, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    barriers.setMatrixAt(barrierIdx, dummy.matrix);
    colliders.push({ x: -totalWidth / 2 - 0.5, z, width: 0.25, depth: 2 });
    barrierIdx++;

    // Right barrier
    dummy.position.set(totalWidth / 2 + 0.5, 0.5, z);
    dummy.updateMatrix();
    barriers.setMatrixAt(barrierIdx, dummy.matrix);
    colliders.push({ x: totalWidth / 2 + 0.5, z, width: 0.25, depth: 2 });
    barrierIdx++;
  }

  // Center divider (limited)
  for (let z = 0; z < config.length && barrierIdx < maxBarriers; z += 16) {
    dummy.position.set(0, 0.5, z);
    dummy.scale.set(2, 1, 1); // wider center divider
    dummy.updateMatrix();
    barriers.setMatrixAt(barrierIdx, dummy.matrix);
    colliders.push({ x: 0, z, width: 1, depth: 4 });
    barrierIdx++;
  }

  barriers.instanceMatrix.needsUpdate = true;
  group.add(barriers);

  // --- Gantries (overhead signs) ---
  const gantryGeo = new THREE.BoxGeometry(totalWidth + 4, 0.3, 0.3);
  const gantryMat = new THREE.MeshStandardMaterial({ color: 0x555555, metalness: 0.6 });
  const gantryCount = Math.floor(config.length / 500);
  const gantries = new THREE.InstancedMesh(gantryGeo, gantryMat, gantryCount);

  for (let i = 0; i < gantryCount; i++) {
    const z = 250 + i * 500;
    dummy.position.set(0, 6, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    gantries.setMatrixAt(i, dummy.matrix);

    // Support pillars
    for (const side of [-1, 1]) {
      const pillarGeo = new THREE.CylinderGeometry(0.2, 0.2, 6);
      const pillar = new THREE.Mesh(pillarGeo, gantryMat);
      pillar.position.set(side * (totalWidth / 2 + 2), 3, z);
      group.add(pillar);
    }
  }
  gantries.instanceMatrix.needsUpdate = true;
  group.add(gantries);

  // --- Streetlights (reduced for performance) ---
  const streetlightGeo = new THREE.CylinderGeometry(0.1, 0.1, 7);
  const streetlightMat = new THREE.MeshStandardMaterial({
    color: 0xffeecc,
    emissive: 0xffeecc,
    emissiveIntensity: 0.8,
    metalness: 0.7,
  });
  const maxStreetlights = 40; // Limit streetlight count
  const streetlights = new THREE.InstancedMesh(streetlightGeo, streetlightMat, maxStreetlights);

  let slIdx = 0;
  for (let z = 15; z < config.length && slIdx < maxStreetlights; z += 60) { // Increased spacing
    for (const side of [-1, 1]) {
      if (slIdx >= maxStreetlights) break;
      dummy.position.set(side * (totalWidth / 2 + 1.5), 3.5, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      streetlights.setMatrixAt(slIdx, dummy.matrix);
      slIdx++;
    }
  }
  streetlights.instanceMatrix.needsUpdate = true;
  group.add(streetlights);

  // --- Tunnels (box sections) ---
  const tunnels = new THREE.Group();
  tunnels.name = "Tunnels";
  for (let i = 0; i < config.tunnelSegments; i++) {
    const tunnelZ = 1000 + i * (config.length / (config.tunnelSegments + 1));
    const tunnelGeo = new THREE.BoxGeometry(totalWidth + 2, 6, config.tunnelLength);
    const tunnelMat = new THREE.MeshStandardMaterial({
      color: 0x333344,
      side: THREE.BackSide,
      roughness: 0.9,
    });
    const tunnel = new THREE.Mesh(tunnelGeo, tunnelMat);
    tunnel.position.set(0, 3, tunnelZ);
    tunnel.receiveShadow = true;
    tunnels.add(tunnel);

    // Tunnel lights (fluorescent strips - emissive only, no PointLights)
    const tunnelStripGeo = new THREE.BoxGeometry(totalWidth - 2, 0.1, 1);
    const tunnelStripMat = new THREE.MeshBasicMaterial({
      color: 0xeeeeff,
      side: THREE.DoubleSide,
    });
    for (let tz = tunnelZ - config.tunnelLength / 2 + 5; tz < tunnelZ + config.tunnelLength / 2; tz += 10) {
      const strip = new THREE.Mesh(tunnelStripGeo, tunnelStripMat);
      strip.position.set(0, 5.5, tz);
      tunnels.add(strip);
    }

    // Tunnel colliders (walls)
    colliders.push({ x: -totalWidth / 2 - 1, z: tunnelZ, width: 0.5, depth: config.tunnelLength / 2 });
    colliders.push({ x: totalWidth / 2 + 1, z: tunnelZ, width: 0.5, depth: config.tunnelLength / 2 });
  }
  group.add(tunnels);

  return { group, road, barriers, gantries, tunnels, streetlights, colliders };
}

/**
 * Get tunnel reverb activation at position.
 */
export function isInTunnel(biome: HighwayBiome, x: number, z: number): boolean {
  const totalWidth = 3 * 2 * 3.7 + 3 + 3 * 2; // hardcoded from config
  return Math.abs(x) < totalWidth / 2 && biome.tunnels.children.some(child => {
    if (child instanceof THREE.Mesh) {
      const dz = Math.abs(child.position.z - z);
      return dz < 150; // half tunnel length
    }
    return false;
  });
}
