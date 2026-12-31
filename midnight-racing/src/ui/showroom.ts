// ui/showroom.ts — 11-car showroom with 3D preview + stats + audio preview.
// Real DOM + Three.js scene for turntable preview.

import * as THREE from "three";
import { CARS } from "../data/cars";

export interface ShowroomContext {
  root: HTMLElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  dispose(): void;
}

/**
 * Create showroom UI: car list (left), 3D preview (center), stats/audio (right).
 */
export function createShowroom(): ShowroomContext {
  const root = document.createElement("div");
  root.id = "showroom";
  root.style.position = "fixed";
  root.style.inset = "0";
  root.style.display = "grid";
  root.style.gridTemplateColumns = "250px 1fr 300px";
  root.style.background = "#050710";
  root.style.color = "#e8f0ff";

  // Car list (left)
  const list = document.createElement("div");
  list.style.padding = "20px";
  list.style.borderRight = "1px solid #1e3a5f";
  list.style.overflowY = "auto";
  for (const car of CARS) {
    const item = document.createElement("div");
    item.style.padding = "12px";
    item.style.marginBottom = "8px";
    item.style.background = "#0a0f1a";
    item.style.borderRadius = "6px";
    item.style.cursor = "pointer";
    item.innerHTML = `<div style="font-weight: 600;">${car.name}</div><div style="font-size: 12px; opacity: 0.7;">${car.class}</div>`;
    item.onclick = () => console.log(`Selected ${car.slug}`);
    list.appendChild(item);
  }
  root.appendChild(list);

  // 3D preview (center)
  const preview = document.createElement("div");
  preview.style.position = "relative";
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 600;
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  preview.appendChild(canvas);
  root.appendChild(preview);

  // Stats + audio (right)
  const stats = document.createElement("div");
  stats.style.padding = "20px";
  stats.style.borderLeft = "1px solid #1e3a5f";
  stats.innerHTML = `
    <h2 style="margin-top: 0;">Stats</h2>
    <div>Power: <span id="stat-power">—</span></div>
    <div>Weight: <span id="stat-weight">—</span></div>
    <div>Top Speed: <span id="stat-topspeed">—</span></div>
    <div>Handling: <span id="stat-handling">—</span></div>
    <h2>Audio Preview</h2>
    <button id="btn-rev" style="padding: 10px 20px; background: #1e3a5f; color: #fff; border: none; border-radius: 4px; cursor: pointer;">Rev Engine</button>
  `;
  root.appendChild(stats);

  document.body.appendChild(root);

  // Three.js scene for preview
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050710);
  const camera = new THREE.PerspectiveCamera(50, 800 / 600, 0.1, 100);
  camera.position.set(0, 2, 6);
  camera.lookAt(0, 0, 0);

  // Turntable light
  const light = new THREE.DirectionalLight(0xffffff, 1);
  light.position.set(5, 5, 5);
  scene.add(light);
  const ambient = new THREE.AmbientLight(0x404060, 0.5);
  scene.add(ambient);

  // Placeholder car (box)
  const car = new THREE.Mesh(
    new THREE.BoxGeometry(2, 1, 4),
    new THREE.MeshStandardMaterial({ color: 0x00aaff, metalness: 0.8, roughness: 0.2 }),
  );
  scene.add(car);

  return {
    root, scene, camera,
    dispose() {
      root.remove();
    },
  };
}
