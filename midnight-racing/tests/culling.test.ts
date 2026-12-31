// tests/culling.test.ts — Unit tests for GPU culling (frustum, LOD, occlusion).

import { describe, it, expect, beforeEach } from "vitest";
import * as THREE from "three";
import {
  createFrustumCuller,
  createLODSystem,
  createOcclusionCuller,
  createCullingPipeline,
  type FrustumCuller,
  type LODSystem,
} from "../src/render/culling";

describe("Frustum culling", () => {
  let culler: FrustumCuller;
  let camera: THREE.PerspectiveCamera;

  beforeEach(() => {
    culler = createFrustumCuller();
    camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
    camera.position.set(0, 5, 20);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    culler.update(camera);
  });

  it("Object at origin is visible from camera at z=20", () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
    mesh.position.set(0, 0, 0);
    mesh.updateMatrixWorld();
    expect(culler.isVisible(mesh)).toBe(true);
  });

  it("Bounds intersecting frustum returns true", () => {
    const box = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    expect(culler.isVisibleBounds(box)).toBe(true);
  });

  it("Bounds far behind camera returns false", () => {
    const box = new THREE.Box3(new THREE.Vector3(-1, -1, 100), new THREE.Vector3(1, 1, 102));
    expect(culler.isVisibleBounds(box)).toBe(false);
  });
});

describe("LOD system", () => {
  let lod: LODSystem;

  beforeEach(() => {
    lod = createLODSystem();
  });

  it("Register creates LOD entry", () => {
    const high = new THREE.Mesh();
    const low = new THREE.Mesh();
    lod.register("test", [
      { distance: 0, mesh: high },
      { distance: 100, mesh: low },
    ]);
    expect(lod.objects.has("test")).toBe(true);
    expect(lod.objects.get("test")!.levels.length).toBe(2);
  });

  it("Levels sorted by distance ascending", () => {
    const near = new THREE.Mesh();
    const far = new THREE.Mesh();
    lod.register("test", [
      { distance: 100, mesh: far },
      { distance: 0, mesh: near },
    ]);
    expect(lod.objects.get("test")!.levels[0].distance).toBe(0);
    expect(lod.objects.get("test")!.levels[1].distance).toBe(100);
  });

  it("Close camera selects high detail", () => {
    const high = new THREE.Mesh();
    const low = new THREE.Mesh();
    high.visible = true;
    low.visible = false;
    lod.register("test", [
      { distance: 0, mesh: high },
      { distance: 50, mesh: low },
    ]);
    lod.update(new THREE.Vector3(0, 0, 10)); // Close to origin
    const visible = lod.getVisibleMesh("test");
    expect(visible).toBe(high);
  });

  it("Far camera selects low detail", () => {
    const high = new THREE.Mesh();
    const low = new THREE.Mesh();
    high.position.set(0, 0, 0);
    low.position.set(0, 0, 0);
    high.visible = true;
    low.visible = false;
    lod.register("test", [
      { distance: 0, mesh: high },
      { distance: 10, mesh: low },
    ]);
    lod.update(new THREE.Vector3(0, 0, 100)); // Far from origin
    const visible = lod.getVisibleMesh("test");
    expect(visible).toBe(low);
  });

  it("getVisibleMesh returns null for unknown ID", () => {
    expect(lod.getVisibleMesh("unknown")).toBeNull();
  });

  it("Dispose clears all objects", () => {
    lod.register("a", [{ distance: 0, mesh: new THREE.Mesh() }]);
    lod.register("b", [{ distance: 0, mesh: new THREE.Mesh() }]);
    lod.dispose();
    expect(lod.objects.size).toBe(0);
  });
});

describe("Occlusion culling", () => {
  it("Filters objects beyond render distance", () => {
    const culler = createOcclusionCuller();
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
    camera.position.set(0, 0, 0);

    const near = new THREE.Object3D();
    near.position.set(0, 0, 50);
    near.visible = true;

    const far = new THREE.Object3D();
    far.position.set(0, 0, 2000);
    far.visible = true;

    const visible = culler.update(camera, [near, far]);
    expect(visible.length).toBe(1);
    expect(visible[0]).toBe(near);
  });

  it("Filters invisible objects", () => {
    const culler = createOcclusionCuller();
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
    camera.position.set(0, 0, 0);

    const obj = new THREE.Object3D();
    obj.position.set(0, 0, 50);
    obj.visible = false;

    const visible = culler.update(camera, [obj]);
    expect(visible.length).toBe(0);
  });
});

describe("Culling pipeline", () => {
  it("Creates without errors", () => {
    const pipeline = createCullingPipeline();
    expect(pipeline.frustum).toBeDefined();
    expect(pipeline.lod).toBeDefined();
    expect(pipeline.occlusion).toBeDefined();
    pipeline.dispose();
  });

  it("Update does not throw on empty scene", () => {
    const pipeline = createCullingPipeline();
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
    const scene = new THREE.Scene();
    expect(() => pipeline.update(camera, scene)).not.toThrow();
    pipeline.dispose();
  });
});
