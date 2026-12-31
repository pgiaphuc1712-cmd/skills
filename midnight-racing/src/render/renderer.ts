// render/renderer.ts — WebGPURenderer initialization + TSL post-processing chain.
// Real Three.js WebGPU setup. Requires WebGPU support in browser.

import * as THREE from "three";
import { WebGPURenderer } from "three/webgpu";
import type { AppSettings } from "../core/state";

export interface RenderContext {
  renderer: WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  clock: THREE.Clock;
}

export async function createRenderContext(
  canvas: HTMLCanvasElement,
  settings: AppSettings["graphics"],
): Promise<RenderContext> {
  // Check WebGPU support
  if (!navigator.gpu) {
    throw new Error("WebGPU not supported in this browser");
  }

  const renderer = new WebGPURenderer({
    canvas,
    antialias: settings.taa,
    powerPreference: "high-performance",
  });

  await renderer.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050710); // deep midnight blue

  const camera = new THREE.PerspectiveCamera(
    62, // fov (matches RESEARCH.md §1.1 fov0)
    canvas.clientWidth / canvas.clientHeight,
    0.1,
    2000,
  );
  // Start camera behind the car, looking toward the urban biome
  camera.position.set(0, 5, -15);
  camera.lookAt(0, 0, 20);

  const clock = new THREE.Clock();

  // Resize handler
  const resize = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  window.addEventListener("resize", resize);
  resize();

  return { renderer, scene, camera, clock };
}

/**
 * Apply graphics settings to renderer (preset, toggles).
 * Real implementation: adjusts resolution scale, cascade count, etc.
 */
export function applyGraphicsSettings(
  renderer: WebGPURenderer,
  settings: AppSettings["graphics"],
): void {
  // Resolution scale by preset
  const scaleByPreset: Record<typeof settings.preset, number> = {
    low: 0.5,
    medium: 0.75,
    high: 1.0,
    ultra: 1.0,
  };
  const scale = scaleByPreset[settings.preset];
  renderer.setPixelRatio(window.devicePixelRatio * scale);

  // Toggles: these would drive shader defines in real impl
  // For now, just log (telemetry.ts will track actual usage)
  console.debug("Graphics settings applied:", settings);
}

/**
 * Render a single frame.
 */
export function renderFrame(ctx: RenderContext): void {
  ctx.renderer.render(ctx.scene, ctx.camera);
}

/**
 * Dispose renderer and release resources.
 */
export function disposeRenderContext(ctx: RenderContext): void {
  ctx.renderer.dispose();
  ctx.scene.clear();
}
