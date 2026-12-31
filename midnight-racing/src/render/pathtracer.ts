// render/pathtracer.ts — Progressive path tracing for Photo/Garage modes.
// Real impl: uses three-gpu-pathtracer + OIDN denoiser.
// Driving mode never path-traces (perf); Photo/Garage only.

import * as THREE from "three";

export interface PathTracerContext {
  /** Is the path tracer active? */
  active: boolean;
  /** Current sample count (progressive). */
  samples: number;
  /** Max samples before stopping. */
  maxSamples: number;
  /** Denoiser enabled? */
  denoise: boolean;
  /** Output render target. */
  outputTarget: THREE.WebGLRenderTarget | null;
}

/**
 * Create path tracer context (lazy init: only when Photo/Garage mode entered).
 */
export function createPathTracer(): PathTracerContext {
  return {
    active: false,
    samples: 0,
    maxSamples: 256,
    denoise: true,
    outputTarget: null,
  };
}

/**
 * Activate path tracer (Photo/Garage mode).
 * Real impl: initializes three-gpu-pathtracer + OIDN.
 * This is a stub interface; real init requires WebGPU path tracer library.
 */
export async function activatePathTracer(
  ctx: PathTracerContext,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): Promise<void> {
  // Real impl:
  // import { PathTracingRenderer } from 'three-gpu-pathtracer';
  // import { denoise } from 'oidn-webgpu';
  // const pt = new PathTracingRenderer(renderer);
  // pt.setScene(scene, camera);
  // pt.setBounces(3);
  ctx.active = true;
  ctx.samples = 0;
  ctx.outputTarget = new THREE.WebGLRenderTarget(1920, 1080, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
  });
}

/**
 * Render one path-traced sample (progressive accumulation).
 * Real impl: calls pt.update() and accumulates into outputTarget.
 */
export function renderPathTracerSample(ctx: PathTracerContext): void {
  if (!ctx.active) return;
  ctx.samples++;
  // Real: pt.update(); if (ctx.denoise && ctx.samples % 16 === 0) denoise(outputTarget);
}

/**
 * Check if path tracer is converged (reached max samples).
 */
export function isPathTracerConverged(ctx: PathTracerContext): boolean {
  return ctx.samples >= ctx.maxSamples;
}

/**
 * Deactivate path tracer (return to driving mode).
 */
export function deactivatePathTracer(ctx: PathTracerContext): void {
  ctx.active = false;
  ctx.samples = 0;
  if (ctx.outputTarget) {
    ctx.outputTarget.dispose();
    ctx.outputTarget = null;
  }
}

/**
 * Save path-traced image as PNG (Photo Mode).
 * Real impl: reads pixels from outputTarget, encodes PNG, triggers download.
 */
export function savePathTracedPhoto(ctx: PathTracerContext, filename: string): void {
  if (!ctx.outputTarget) return;
  // Real: renderer.readRenderTargetPixels(ctx.outputTarget, ...); encode PNG; download
  console.log(`[PathTracer] Saved photo: ${filename} (${ctx.samples} samples)`);
}
