// physics/collision.ts — Spatial hashing + collision detection for vehicle vs world.
// RESEARCH.md §10 implementation.

export interface Bounds2D {
  minX: number; minZ: number;
  maxX: number; maxZ: number;
}

export interface Collider {
  id: string;
  bounds: Bounds2D;
  type: "wall" | "building" | "prop" | "traffic" | "barrier";
  /** If true, vehicle slides along surface; if false, vehicle stops. */
  slideable: boolean;
}

export interface Collision {
  collider: Collider;
  normal: { x: number; z: number };
  penetration: number;
}

export interface SpatialHashConfig {
  cellSize: number; // meters
}

export interface SpatialHash {
  config: SpatialHashConfig;
  cells: Map<string, Collider[]>;
}

export function createSpatialHash(cellSize = 10): SpatialHash {
  return { config: { cellSize }, cells: new Map() };
}

export function hashKey(x: number, z: number, cellSize: number): string {
  const cx = Math.floor(x / cellSize);
  const cz = Math.floor(z / cellSize);
  return `${cx},${cz}`;
}

export function insertCollider(hash: SpatialHash, collider: Collider): void {
  const { cellSize } = hash.config;
  const minCX = Math.floor(collider.bounds.minX / cellSize);
  const minCZ = Math.floor(collider.bounds.minZ / cellSize);
  const maxCX = Math.floor(collider.bounds.maxX / cellSize);
  const maxCZ = Math.floor(collider.bounds.maxZ / cellSize);

  for (let cx = minCX; cx <= maxCX; cx++) {
    for (let cz = minCZ; cz <= maxCZ; cz++) {
      const key = `${cx},${cz}`;
      if (!hash.cells.has(key)) hash.cells.set(key, []);
      hash.cells.get(key)!.push(collider);
    }
  }
}

export function removeCollider(hash: SpatialHash, colliderId: string): void {
  for (const [, colliders] of hash.cells) {
    const idx = colliders.findIndex(c => c.id === colliderId);
    if (idx >= 0) colliders.splice(idx, 1);
  }
}

export function queryColliders(hash: SpatialHash, bounds: Bounds2D): Collider[] {
  const { cellSize } = hash.config;
  const minCX = Math.floor(bounds.minX / cellSize);
  const minCZ = Math.floor(bounds.minZ / cellSize);
  const maxCX = Math.floor(bounds.maxX / cellSize);
  const maxCZ = Math.floor(bounds.maxZ / cellSize);

  const result: Collider[] = [];
  const seen = new Set<string>();

  for (let cx = minCX; cx <= maxCX; cx++) {
    for (let cz = minCZ; cz <= maxCZ; cz++) {
      const key = `${cx},${cz}`;
      const colliders = hash.cells.get(key);
      if (!colliders) continue;
      for (const c of colliders) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        // Check actual overlap
        if (aabbOverlap(bounds, c.bounds)) {
          result.push(c);
        }
      }
    }
  }
  return result;
}

function aabbOverlap(a: Bounds2D, b: Bounds2D): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX &&
         a.minZ <= b.maxZ && a.maxZ >= b.minZ;
}

/**
 * Sphere vs AABB collision (vehicle bounding sphere vs world collider).
 * RESEARCH.md §10.2
 */
export function sphereVsAABB(
  cx: number, cz: number, radius: number,
  collider: Collider,
): Collision | null {
  const b = collider.bounds;

  // Closest point on AABB to sphere center
  const closestX = Math.max(b.minX, Math.min(cx, b.maxX));
  const closestZ = Math.max(b.minZ, Math.min(cz, b.maxZ));

  // Distance
  const dx = cx - closestX;
  const dz = cz - closestZ;
  const dist = Math.sqrt(dx * dx + dz * dz);

  if (dist >= radius) return null;

  // Collision!
  const penetration = radius - dist;
  let nx = 0, nz = 0;
  if (dist > 0.0001) {
    nx = dx / dist;
    nz = dz / dist;
  } else {
    // Sphere center inside AABB — push out via smallest axis
    const overlapX = Math.min(cx - b.minX, b.maxX - cx);
    const overlapZ = Math.min(cz - b.minZ, b.maxZ - cz);
    if (overlapX < overlapZ) {
      nx = cx < (b.minX + b.maxX) / 2 ? -1 : 1;
    } else {
      nz = cz < (b.minZ + b.maxZ) / 2 ? -1 : 1;
    }
  }

  return { collider, normal: { x: nx, z: nz }, penetration };
}

/**
 * Resolve collision: push vehicle out + slide along surface.
 * RESEARCH.md §10.3
 */
export function resolveCollision(
  vehicleX: number, vehicleZ: number,
  vx: number, vz: number,
  collision: Collision,
  friction: number,
): { x: number; z: number; vx: number; vz: number } {
  // Push out
  const newX = vehicleX + collision.normal.x * collision.penetration;
  const newZ = vehicleZ + collision.normal.z * collision.penetration;

  // Remove velocity into surface
  const velIntoSurface = vx * collision.normal.x + vz * collision.normal.z;
  let newVx = vx;
  let newVz = vz;
  if (velIntoSurface < 0) {
    newVx -= collision.normal.x * velIntoSurface;
    newVz -= collision.normal.z * velIntoSurface;
  }

  // Apply friction (reduce lateral velocity)
  if (collision.collider.slideable) {
    const lateralX = vx - (vx * collision.normal.x + vz * collision.normal.z) * collision.normal.x;
    const lateralZ = vz - (vx * collision.normal.x + vz * collision.normal.z) * collision.normal.z;
    newVx -= lateralX * friction;
    newVz -= lateralZ * friction;
  } else {
    // Hard stop
    newVx *= 0.1;
    newVz *= 0.1;
  }

  return { x: newX, z: newZ, vx: newVx, vz: newVz };
}

/**
 * Check vehicle against all nearby colliders.
 * Returns first collision (or null).
 */
export function checkVehicleCollisions(
  hash: SpatialHash,
  vehicleX: number, vehicleZ: number, vehicleRadius: number,
): Collision | null {
  const bounds: Bounds2D = {
    minX: vehicleX - vehicleRadius,
    maxX: vehicleX + vehicleRadius,
    minZ: vehicleZ - vehicleRadius,
    maxZ: vehicleZ + vehicleRadius,
  };

  const nearby = queryColliders(hash, bounds);
  for (const collider of nearby) {
    const collision = sphereVsAABB(vehicleX, vehicleZ, vehicleRadius, collider);
    if (collision) return collision;
  }
  return null;
}
