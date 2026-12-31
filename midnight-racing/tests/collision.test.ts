// tests/collision.test.ts — Unit tests for spatial hash + collision detection.

import { describe, it, expect } from "vitest";
import {
  createSpatialHash,
  insertCollider,
  queryColliders,
  sphereVsAABB,
  resolveCollision,
  checkVehicleCollisions,
} from "../src/physics/collision";
import type { Collider, Collision } from "../src/physics/collision";

describe("Spatial hash", () => {
  it("Insert and query collider", () => {
    const hash = createSpatialHash(10);
    const collider: Collider = {
      id: "wall1",
      bounds: { minX: 5, minZ: 5, maxX: 15, maxZ: 15 },
      type: "wall",
      slideable: true,
    };

    insertCollider(hash, collider);
    const results = queryColliders(hash, { minX: 10, minZ: 10, maxX: 12, maxZ: 12 });
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe("wall1");
  });

  it("Query returns empty for non-overlapping bounds", () => {
    const hash = createSpatialHash(10);
    const collider: Collider = {
      id: "wall1",
      bounds: { minX: 0, minZ: 0, maxX: 10, maxZ: 10 },
      type: "wall",
      slideable: true,
    };

    insertCollider(hash, collider);
    const results = queryColliders(hash, { minX: 50, minZ: 50, maxX: 60, maxZ: 60 });
    expect(results).toHaveLength(0);
  });

  it("Multiple colliders in same cell", () => {
    const hash = createSpatialHash(10);
    for (let i = 0; i < 5; i++) {
      insertCollider(hash, {
        id: `prop${i}`,
        bounds: { minX: i, minZ: i, maxX: i + 2, maxZ: i + 2 },
        type: "prop",
        slideable: false,
      });
    }

    const results = queryColliders(hash, { minX: 0, minZ: 0, maxX: 10, maxZ: 10 });
    expect(results.length).toBeGreaterThanOrEqual(5);
  });
});

describe("Sphere vs AABB collision", () => {
  it("No collision when sphere is far", () => {
    const collider: Collider = {
      id: "wall1",
      bounds: { minX: 10, minZ: 10, maxX: 20, maxZ: 20 },
      type: "wall",
      slideable: true,
    };

    const result = sphereVsAABB(0, 0, 2, collider);
    expect(result).toBeNull();
  });

  it("Collision when sphere overlaps AABB", () => {
    const collider: Collider = {
      id: "wall1",
      bounds: { minX: 5, minZ: 5, maxX: 10, maxZ: 10 },
      type: "wall",
      slideable: true,
    };

    const result = sphereVsAABB(6, 6, 2, collider);
    expect(result).not.toBeNull();
    expect(result!.penetration).toBeGreaterThan(0);
  });

  it("Normal points away from surface", () => {
    const collider: Collider = {
      id: "wall1",
      bounds: { minX: 10, minZ: 0, maxX: 12, maxZ: 20 },
      type: "wall",
      slideable: true,
    };

    // Sphere to the left of wall
    const result = sphereVsAABB(9, 10, 2, collider);
    expect(result).not.toBeNull();
    expect(result!.normal.x).toBeLessThan(0); // normal points left (away from wall)
  });

  it("Penetration depth is correct", () => {
    const collider: Collider = {
      id: "wall1",
      bounds: { minX: 10, minZ: 0, maxX: 12, maxZ: 20 },
      type: "wall",
      slideable: true,
    };

    const result = sphereVsAABB(11, 10, 2, collider);
    expect(result).not.toBeNull();
    // Sphere center is inside wall (x=11 is between 10-12), closest point is center itself
    // Distance = 0, so penetration = radius - 0 = radius = 2
    expect(result!.penetration).toBeCloseTo(2, 0);
  });
});

describe("Collision response", () => {
  it("Pushes vehicle out of collision", () => {
    const collision: Collision = {
      collider: {
        id: "wall1",
        bounds: { minX: 10, minZ: 0, maxX: 12, maxZ: 20 },
        type: "wall",
        slideable: true,
      },
      normal: { x: -1, z: 0 },
      penetration: 1,
    };

    const result = resolveCollision(11, 10, 5, 0, collision, 0.3);
    expect(result.x).toBeLessThan(11); // pushed left
  });

  it("Removes velocity into surface", () => {
    const collision: Collision = {
      collider: {
        id: "wall1",
        bounds: { minX: 10, minZ: 0, maxX: 12, maxZ: 20 },
        type: "wall",
        slideable: true,
      },
      normal: { x: -1, z: 0 },
      penetration: 0.5,
    };

    // Velocity into wall (positive x)
    const result = resolveCollision(10.5, 10, 5, 0, collision, 0.3);
    expect(result.vx).toBeLessThanOrEqual(0); // no longer moving into wall
  });

  it("Slideable surfaces apply friction", () => {
    const collision: Collision = {
      collider: {
        id: "wall1",
        bounds: { minX: 10, minZ: 0, maxX: 12, maxZ: 20 },
        type: "wall",
        slideable: true,
      },
      normal: { x: -1, z: 0 },
      penetration: 0.5,
    };

    // Velocity with lateral component
    const result = resolveCollision(10.5, 10, 5, 3, collision, 0.3);
    // Lateral velocity (z) should be reduced by friction
    expect(Math.abs(result.vz)).toBeLessThan(3);
  });
});

describe("Vehicle collision check", () => {
  it("Detects collision with nearby wall", () => {
    const hash = createSpatialHash(10);
    insertCollider(hash, {
      id: "wall1",
      bounds: { minX: 10, minZ: 0, maxX: 12, maxZ: 20 },
      type: "wall",
      slideable: true,
    });

    const result = checkVehicleCollisions(hash, 11, 10, 2);
    expect(result).not.toBeNull();
    expect(result!.collider.id).toBe("wall1");
  });

  it("Returns null when no collision", () => {
    const hash = createSpatialHash(10);
    insertCollider(hash, {
      id: "wall1",
      bounds: { minX: 50, minZ: 50, maxX: 60, maxZ: 60 },
      type: "wall",
      slideable: true,
    });

    const result = checkVehicleCollisions(hash, 0, 0, 2);
    expect(result).toBeNull();
  });
});
