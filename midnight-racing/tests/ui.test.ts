// tests/ui.test.ts — Unit tests for UI systems: settings panel, minimap.

import { describe, it, expect } from "vitest";
import { createSettingsPanel } from "../src/ui/settings-panel";
import { createMinimap, type MinimapMarker } from "../src/ui/minimap";
import type { AppSettings } from "../src/core/state";

const defaultSettings: AppSettings = {
  graphics: { preset: "high", meshlets: true, csmCascades: 4, gtao: true, volumetrics: true, taa: true, bloom: true, pathTraceMode: false },
  audio: { master: 0.8, engine: 0.9, tiresFX: 0.7, environment: 0.8, music: 0.5, ui: 0.6 },
  controls: {
    keyboard: { throttle: "KeyW", brake: "KeyS", steerLeft: "KeyA", steerRight: "KeyD" },
    gamepad: { throttle: "RightTrigger", brake: "LeftTrigger", steer: "LeftStickX" },
  },
};

describe("Settings panel", () => {
  it("Creates without errors", () => {
    const panel = createSettingsPanel(defaultSettings, () => {});
    expect(panel.element).toBeDefined();
    panel.dispose();
  });

  it("Initially hidden", () => {
    const panel = createSettingsPanel(defaultSettings, () => {});
    expect(panel.element.style.display).toBe("none");
    panel.dispose();
  });

  it("Show makes visible", () => {
    const panel = createSettingsPanel(defaultSettings, () => {});
    panel.show();
    expect(panel.element.style.display).toBe("block");
    panel.dispose();
  });

  it("Has settings content", () => {
    const panel = createSettingsPanel(defaultSettings, () => {});
    panel.show();
    expect(panel.element.innerHTML).toContain("Settings");
    // Tabs rendered with text-transform: capitalize
    expect(panel.element.innerHTML).toContain("graphics");
    expect(panel.element.innerHTML).toContain("audio");
    expect(panel.element.innerHTML).toContain("controls");
    panel.dispose();
  });

  it("Shows graphics tab with correct toggles", () => {
    const panel = createSettingsPanel(defaultSettings, () => {});
    panel.show();
    expect(panel.element.innerHTML).toContain("Meshlets");
    expect(panel.element.innerHTML).toContain("GTAO");
    expect(panel.element.innerHTML).toContain("Bloom");
    expect(panel.element.innerHTML).toContain("TAA");
    expect(panel.element.innerHTML).toContain("Volumetrics");
    expect(panel.element.innerHTML).toContain("Path Tracing");
    panel.dispose();
  });

  it("Shows preset buttons", () => {
    const panel = createSettingsPanel(defaultSettings, () => {});
    panel.show();
    expect(panel.element.innerHTML).toContain("low");
    expect(panel.element.innerHTML).toContain("medium");
    expect(panel.element.innerHTML).toContain("high");
    expect(panel.element.innerHTML).toContain("ultra");
    panel.dispose();
  });

  it("Dispose removes element", () => {
    const panel = createSettingsPanel(defaultSettings, () => {});
    panel.dispose();
    expect(panel.element.parentElement).toBeNull();
  });
});

describe("Minimap", () => {
  it("Creates canvas with correct dimensions", () => {
    const minimap = createMinimap({
      size: 200,
      worldSize: 500,
      position: { x: 20, y: 20 },
    });
    expect(minimap.canvas.width).toBe(200);
    expect(minimap.canvas.height).toBe(200);
    minimap.dispose();
  });

  it("Canvas positioned at specified location", () => {
    const minimap = createMinimap({
      size: 200,
      worldSize: 500,
      position: { x: 30, y: 40 },
    });
    expect(minimap.canvas.style.left).toBe("30px");
    expect(minimap.canvas.style.bottom).toBe("40px");
    minimap.dispose();
  });

  it("Update does not throw with empty markers", () => {
    const minimap = createMinimap({
      size: 200,
      worldSize: 500,
      position: { x: 20, y: 20 },
    });
    expect(() => minimap.update([], 0)).not.toThrow();
    minimap.dispose();
  });

  it("Update stores markers", () => {
    const minimap = createMinimap({
      size: 200,
      worldSize: 500,
      position: { x: 20, y: 20 },
    });
    const markers: MinimapMarker[] = [
      { id: "player", x: 0, z: 0, color: "#00ffff", type: "player", angle: 0 },
      { id: "ai1", x: 50, z: 50, color: "#ff0000", type: "ai", angle: 0.5 },
    ];
    minimap.update(markers, 0);
    expect(minimap.markers.length).toBe(2);
    minimap.dispose();
  });

  it("Dispose removes canvas from DOM", () => {
    const minimap = createMinimap({
      size: 200,
      worldSize: 500,
      position: { x: 20, y: 20 },
    });
    minimap.dispose();
    expect(minimap.canvas.parentElement).toBeNull();
  });

  it("Has circular styling", () => {
    const minimap = createMinimap({
      size: 200,
      worldSize: 500,
      position: { x: 20, y: 20 },
    });
    expect(minimap.canvas.style.borderRadius).toBe("50%");
    // jsdom converts hex to rgb
    expect(minimap.canvas.style.border).toContain("rgb(0, 255, 255)");
    minimap.dispose();
  });
});
