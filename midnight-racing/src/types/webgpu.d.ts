// src/types/webgpu.d.ts — WebGPU type declarations (for navigator.gpu).
// Three.js ships its own; this fills the navigator.gpu gap.

interface Navigator {
  readonly gpu: GPU | undefined;
}
