// core/telemetry.ts — Debug overlay: FPS, draw calls, meshlets, physics, audio.
// Real DOM overlay updated per frame.

import type { MeshletStats } from "../render/meshlets";

export interface TelemetryContext {
  root: HTMLElement;
  update(data: TelemetryData): void;
  dispose(): void;
}

export interface TelemetryData {
  fps: number;
  frameTimeMs: number;
  meshlets?: MeshletStats;
  physicsMs?: number;
  audioMs?: number;
}

/**
 * Create telemetry overlay (top-left debug panel).
 */
export function createTelemetry(): TelemetryContext {
  const root = document.createElement("div");
  root.id = "telemetry";
  root.style.position = "fixed";
  root.style.top = "12px";
  root.style.left = "12px";
  root.style.padding = "10px 12px";
  root.style.background = "rgba(5, 10, 20, 0.85)";
  root.style.border = "1px solid #1e3a5f";
  root.style.borderRadius = "8px";
  root.style.font = "12px/1.5 ui-monospace, monospace";
  root.style.color = "#7df9ff";
  root.style.whiteSpace = "pre";
  root.style.pointerEvents = "none";
  root.style.zIndex = "100";
  document.body.appendChild(root);

  return {
    root,
    update(data: TelemetryData) {
      const lines = [
        `FPS: ${data.fps.toFixed(1)} (${data.frameTimeMs.toFixed(2)} ms)`,
      ];
      if (data.meshlets) {
        lines.push(`Meshlets: ${data.meshlets.visibleMeshlets}/${data.meshlets.totalMeshlets}`);
        lines.push(`Triangles: ${data.meshlets.visibleTriangles}/${data.meshlets.totalTriangles}`);
        lines.push(`Draw calls: ${data.meshlets.drawCalls}`);
      }
      if (data.physicsMs !== undefined) {
        lines.push(`Physics: ${data.physicsMs.toFixed(2)} ms`);
      }
      if (data.audioMs !== undefined) {
        lines.push(`Audio: ${data.audioMs.toFixed(2)} ms`);
      }
      root.textContent = lines.join("\n");
    },
    dispose() {
      root.remove();
    },
  };
}
