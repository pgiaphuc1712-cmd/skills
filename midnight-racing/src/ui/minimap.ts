// ui/minimap.ts — Real-time minimap showing player position, AI vehicles, and checkpoints.

import * as THREE from "three";

export interface MinimapConfig {
  size: number; // Canvas size in pixels
  worldSize: number; // World units represented
  position: { x: number; y: number }; // Screen position
}

export interface MinimapMarker {
  id: string;
  x: number;
  z: number;
  color: string;
  type: "player" | "ai" | "checkpoint" | "nextCheckpoint";
  angle?: number;
}

export interface Minimap {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  markers: MinimapMarker[];
  update(markers: MinimapMarker[], cameraAngle: number): void;
  dispose(): void;
}

export function createMinimap(config: MinimapConfig): Minimap {
  const canvas = document.createElement("canvas");
  canvas.width = config.size;
  canvas.height = config.size;
  canvas.style.position = "fixed";
  canvas.style.left = `${config.position.x}px`;
  canvas.style.bottom = `${config.position.y}px`;
  canvas.style.zIndex = "15";
  canvas.style.borderRadius = "50%";
  canvas.style.border = "2px solid #00ffff";
  canvas.style.boxShadow = "0 0 10px rgba(0,255,255,0.3)";
  canvas.style.pointerEvents = "none";

  const ctxOrNull = canvas.getContext("2d") as CanvasRenderingContext2D | null;
  document.body.appendChild(canvas);

  // Guard for environments without canvas support
  const storedMarkers: MinimapMarker[] = [];
  if (!ctxOrNull) {
    return {
      canvas,
      ctx: null as unknown as CanvasRenderingContext2D,
      markers: storedMarkers,
      update(newMarkers: MinimapMarker[]) {
        storedMarkers.length = 0;
        storedMarkers.push(...newMarkers);
      },
      dispose() { canvas.remove(); },
    };
  }
  const ctx: CanvasRenderingContext2D = ctxOrNull;

  const markers: MinimapMarker[] = [];

  function worldToMinimap(wx: number, wz: number, playerX: number, playerZ: number, rotation: number): { x: number; y: number } {
    // Center on player
    const dx = wx - playerX;
    const dz = wz - playerZ;

    // Rotate with player
    const cos = Math.cos(-rotation);
    const sin = Math.sin(-rotation);
    const rx = dx * cos - dz * sin;
    const rz = dx * sin + dz * cos;

    // Scale to minimap
    const scale = config.size / config.worldSize;
    return {
      x: config.size / 2 + rx * scale,
      y: config.size / 2 - rz * scale, // Flip Y for screen coords
    };
  }

  function drawBackground() {
    // Dark circular background
    ctx.fillStyle = "rgba(5, 7, 16, 0.9)";
    ctx.beginPath();
    ctx.arc(config.size / 2, config.size / 2, config.size / 2, 0, Math.PI * 2);
    ctx.fill();

    // Grid lines
    ctx.strokeStyle = "rgba(0, 255, 255, 0.1)";
    ctx.lineWidth = 0.5;
    const gridSpacing = config.size / 8;
    for (let i = 0; i < 8; i++) {
      const offset = i * gridSpacing;
      // Horizontal
      ctx.beginPath();
      ctx.moveTo(0, offset);
      ctx.lineTo(config.size, offset);
      ctx.stroke();
      // Vertical
      ctx.beginPath();
      ctx.moveTo(offset, 0);
      ctx.lineTo(offset, config.size);
      ctx.stroke();
    }
  }

  function drawMarker(pos: { x: number; y: number }, marker: MinimapMarker) {
    const size = marker.type === "player" ? 8 : marker.type === "nextCheckpoint" ? 6 : 4;

    // Only draw if within minimap bounds
    if (pos.x < 0 || pos.x > config.size || pos.y < 0 || pos.y > config.size) return;

    ctx.save();
    ctx.translate(pos.x, pos.y);

    if (marker.angle !== undefined) {
      ctx.rotate(-marker.angle);
    }

    switch (marker.type) {
      case "player":
        // Arrow pointing forward
        ctx.fillStyle = "#00ffff";
        ctx.beginPath();
        ctx.moveTo(0, -size);
        ctx.lineTo(-size * 0.6, size * 0.6);
        ctx.lineTo(0, size * 0.3);
        ctx.lineTo(size * 0.6, size * 0.6);
        ctx.closePath();
        ctx.fill();
        // Glow
        ctx.shadowColor = "#00ffff";
        ctx.shadowBlur = 8;
        ctx.fill();
        break;

      case "ai":
        // Small triangle
        ctx.fillStyle = marker.color;
        ctx.beginPath();
        ctx.moveTo(0, -size);
        ctx.lineTo(-size * 0.5, size * 0.5);
        ctx.lineTo(size * 0.5, size * 0.5);
        ctx.closePath();
        ctx.fill();
        break;

      case "checkpoint":
        // Ring
        ctx.strokeStyle = "#00ff88";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, size, 0, Math.PI * 2);
        ctx.stroke();
        break;

      case "nextCheckpoint":
        // Pulsing ring
        ctx.strokeStyle = "#ffff00";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, size, 0, Math.PI * 2);
        ctx.stroke();
        // Inner dot
        ctx.fillStyle = "#ffff00";
        ctx.beginPath();
        ctx.arc(0, 0, 2, 0, Math.PI * 2);
        ctx.fill();
        break;
    }

    ctx.restore();
  }

  function update(newMarkers: MinimapMarker[], _cameraAngle: number) {
    markers.length = 0;
    markers.push(...newMarkers);

    const playerMarker = markers.find(m => m.type === "player");
    const playerX = playerMarker?.x ?? 0;
    const playerZ = playerMarker?.z ?? 0;
    const playerAngle = playerMarker?.angle ?? 0;

    // Clear
    ctx.clearRect(0, 0, config.size, config.size);

    // Clip to circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(config.size / 2, config.size / 2, config.size / 2 - 1, 0, Math.PI * 2);
    ctx.clip();

    // Background
    drawBackground();

    // Draw checkpoints first (behind player)
    for (const marker of markers) {
      if (marker.type === "checkpoint" || marker.type === "nextCheckpoint") {
        const pos = worldToMinimap(marker.x, marker.z, playerX, playerZ, playerAngle);
        drawMarker(pos, marker);
      }
    }

    // Draw AI vehicles
    for (const marker of markers) {
      if (marker.type === "ai") {
        const pos = worldToMinimap(marker.x, marker.z, playerX, playerZ, playerAngle);
        drawMarker(pos, marker);
      }
    }

    // Draw player (always on top, always at center)
    if (playerMarker) {
      drawMarker({ x: config.size / 2, y: config.size / 2 }, playerMarker);
    }

    // North indicator
    ctx.save();
    ctx.translate(config.size / 2, 15);
    ctx.fillStyle = "#ff0044";
    ctx.font = "bold 10px monospace";
    ctx.textAlign = "center";
    ctx.fillText("N", 0, 0);
    ctx.restore();

    // Distance scale
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.font = "9px monospace";
    ctx.textAlign = "center";
    ctx.fillText(`${config.worldSize}m`, config.size / 2, config.size - 5);

    ctx.restore();
  }

  function dispose() {
    canvas.remove();
  }

  return {
    canvas,
    ctx,
    markers,
    update,
    dispose,
  };
}
