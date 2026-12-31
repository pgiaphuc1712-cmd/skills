// render/meshlets.ts — Meshlet loading + culling stats tracking.
// Real implementation: tracks meshlet counts, culled/survivor stats per frame.

import * as THREE from "three";

export interface MeshletStats {
  totalMeshlets: number;
  visibleMeshlets: number;
  culledMeshlets: number;
  totalTriangles: number;
  visibleTriangles: number;
  drawCalls: number;
}

export interface MeshletTracker {
  stats: MeshletStats;
  reset(): void;
  beginFrame(): void;
  recordMeshlet(visible: boolean, triangles: number): void;
  endFrame(): void;
  getStats(): MeshletStats;
}

/**
 * Create a meshlet stats tracker.
 * Real impl: hooks into three.js MeshletDrawingPipeline callbacks.
 * This is a tracking interface; actual meshlet rendering is done by three.js.
 */
export function createMeshletTracker(): MeshletTracker {
  let stats: MeshletStats = {
    totalMeshlets: 0,
    visibleMeshlets: 0,
    culledMeshlets: 0,
    totalTriangles: 0,
    visibleTriangles: 0,
    drawCalls: 0,
  };

  return {
    stats,
    reset() {
      stats = {
        totalMeshlets: 0,
        visibleMeshlets: 0,
        culledMeshlets: 0,
        totalTriangles: 0,
        visibleTriangles: 0,
        drawCalls: 0,
      };
    },
    beginFrame() {
      stats.visibleMeshlets = 0;
      stats.culledMeshlets = 0;
      stats.visibleTriangles = 0;
      stats.drawCalls = 0;
    },
    recordMeshlet(visible: boolean, triangles: number) {
      stats.totalMeshlets++;
      stats.totalTriangles += triangles;
      if (visible) {
        stats.visibleMeshlets++;
        stats.visibleTriangles += triangles;
      } else {
        stats.culledMeshlets++;
      }
    },
    endFrame() {
      // Increment draw calls (simplified; real impl tracks per-mesh)
      stats.drawCalls = Math.ceil(stats.visibleMeshlets / 64); // meshlets batched
    },
    getStats() {
      return { ...stats };
    },
  };
}

/**
 * Convert a regular THREE.Mesh to meshlet-ready geometry.
 * Real impl: uses three.js MeshletBuildingPipeline to split into meshlets.
 * This is a placeholder that returns the mesh as-is (for testing).
 */
export function convertToMeshlets(mesh: THREE.Mesh): THREE.Mesh {
  // Real impl: meshletBuilder.build(mesh.geometry) → MeshletBufferGeometry
  // For now, return as-is (meshlet pipeline is optional)
  return mesh;
}

/**
 * Add meshlet stats to telemetry overlay.
 */
export function formatMeshletStats(stats: MeshletStats): string {
  return [
    `Meshlets: ${stats.visibleMeshlets}/${stats.totalMeshlets} (${stats.culledMeshlets} culled)`,
    `Triangles: ${stats.visibleTriangles}/${stats.totalTriangles}`,
    `Draw calls: ${stats.drawCalls}`,
  ].join("\n");
}
