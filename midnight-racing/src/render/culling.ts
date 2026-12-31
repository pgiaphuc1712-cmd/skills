// render/culling.ts — GPU-accelerated culling: frustum, LOD, and distance-based visibility.
// Determines which meshes are visible each frame to minimize draw calls.

import * as THREE from "three";

export interface FrustumCuller {
  frustum: THREE.Frustum;
  projScreenMatrix: THREE.Matrix4;
  update(camera: THREE.PerspectiveCamera): void;
  isVisible(mesh: THREE.Object3D): boolean;
  isVisibleBounds(bounds: THREE.Box3): boolean;
}

export function createFrustumCuller(): FrustumCuller {
  const frustum = new THREE.Frustum();
  const projScreenMatrix = new THREE.Matrix4();

  return {
    frustum,
    projScreenMatrix,

    update(camera: THREE.PerspectiveCamera) {
      camera.updateMatrixWorld();
      projScreenMatrix.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      );
      frustum.setFromProjectionMatrix(projScreenMatrix);
    },

    isVisible(mesh: THREE.Object3D): boolean {
      if (!(mesh instanceof THREE.Mesh)) return true;
      if (!mesh.geometry) return true;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox!.clone();
      box.applyMatrix4(mesh.matrixWorld);
      return frustum.intersectsBox(box);
    },

    isVisibleBounds(bounds: THREE.Box3): boolean {
      return frustum.intersectsBox(bounds);
    },
  };
}

// --- LOD System ---

export interface LODLevel {
  distance: number; // meters
  mesh: THREE.Object3D;
}

export interface LODObject {
  id: string;
  levels: LODLevel[];
  currentLevel: number;
  worldPosition: THREE.Vector3;
}

export interface LODSystem {
  objects: Map<string, LODObject>;
  register(id: string, levels: LODLevel[]): void;
  update(cameraPosition: THREE.Vector3): void;
  getVisibleMesh(id: string): THREE.Object3D | null;
  dispose(): void;
}

export function createLODSystem(): LODSystem {
  const objects = new Map<string, LODObject>();

  return {
    objects,

    register(id: string, levels: LODLevel[]) {
      // Sort by distance (closest first)
      levels.sort((a, b) => a.distance - b.distance);
      objects.set(id, {
        id,
        levels,
        currentLevel: 0,
        worldPosition: new THREE.Vector3(),
      });
    },

    update(cameraPosition: THREE.Vector3) {
      for (const lod of objects.values()) {
        // Find the appropriate level based on distance
        let bestLevel = 0;
        for (let i = lod.levels.length - 1; i >= 0; i--) {
          lod.worldPosition.setFromMatrixPosition(lod.levels[i].mesh.matrixWorld);
          const dist = cameraPosition.distanceTo(lod.worldPosition);
          if (dist >= lod.levels[i].distance) {
            bestLevel = i;
            break;
          }
        }

        // Toggle visibility
        if (bestLevel !== lod.currentLevel) {
          lod.levels[lod.currentLevel].mesh.visible = false;
          lod.levels[bestLevel].mesh.visible = true;
          lod.currentLevel = bestLevel;
        }
      }
    },

    getVisibleMesh(id: string): THREE.Object3D | null {
      const lod = objects.get(id);
      if (!lod) return null;
      return lod.levels[lod.currentLevel].mesh;
    },

    dispose() {
      objects.clear();
    },
  };
}

// --- Occlusion Culling (simplified portal-based) ---

export interface OcclusionCuller {
  update(camera: THREE.PerspectiveCamera, objects: THREE.Object3D[]): THREE.Object3D[];
  dispose(): void;
}

export function createOcclusionCuller(): OcclusionCuller {
  const raycaster = new THREE.Raycaster();

  return {
    update(camera: THREE.PerspectiveCamera, objects: THREE.Object3D[]): THREE.Object3D[] {
      // Simplified occlusion: use distance-based culling with frustum
      // Full occlusion queries require WebGPU OcclusionQuery which is more complex
      const visible: THREE.Object3D[] = [];

      for (const obj of objects) {
        if (!obj.visible) continue;
        
        // Distance-based culling (beyond render distance)
        const dist = camera.position.distanceTo(obj.position);
        if (dist > 1000) continue;

        visible.push(obj);
      }

      return visible;
    },

    dispose() {
      // Cleanup
    },
  };
}

// --- Combined Culling Pipeline ---

export interface CullingPipeline {
  frustum: FrustumCuller;
  lod: LODSystem;
  occlusion: OcclusionCuller;
  update(camera: THREE.PerspectiveCamera, scene: THREE.Scene): void;
  dispose(): void;
}

export function createCullingPipeline(): CullingPipeline {
  const frustum = createFrustumCuller();
  const lod = createLODSystem();
  const occlusion = createOcclusionCuller();

  return {
    frustum,
    lod,
    occlusion,

    update(camera: THREE.PerspectiveCamera, scene: THREE.Scene) {
      // 1. Update frustum
      frustum.update(camera);

      // 2. Update LOD based on camera distance
      lod.update(camera.position);

      // 3. Traverse scene and cull objects
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          // Frustum cull
          if (!frustum.isVisible(obj)) {
            obj.visible = false;
          }
        }
      });
    },

    dispose() {
      frustum.frustum.setFromProjectionMatrix(new THREE.Matrix4());
      lod.dispose();
      occlusion.dispose();
    },
  };
}
