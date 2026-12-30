// Central material factory: loads the generated PBR/POM/leaf textures once and returns the `mats` bag
// consumed by build.js (city, canyon decor) and the car/traffic code.
import * as THREE from 'three';
import { makeBuildingMaterial, makeLeafMaterial, makeWaterMaterial, makeGlowMaterial } from './shared.js';

const NEON = [0x35f0ff, 0xff3ec8, 0xffb347, 0x7dff9a];
export async function createMaterials(renderer) {
  const loader = new THREE.TextureLoader();
  const load = (url, srgb = false) => new Promise((res, rej) => loader.load(url, t => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    res(t);
  }, undefined, rej));
  const [facade, leaf, puddle] = await Promise.all([
    load('/textures/facade_albedo.jpg', true),
    load('/textures/leaf.png', true),
    load('/textures/puddle_normal.png'),
  ]);
  const neonCache = NEON.map(c => new THREE.MeshBasicMaterial({ color: c, toneMapped: false, transparent: true, opacity: 0.95 }));
  const mats = {
    building: makeBuildingMaterial(facade),
    neonFor: i => neonCache[i % neonCache.length],
    pole: new THREE.MeshStandardMaterial({ color: 0x14171f, roughness: 0.5, metalness: 0.7 }),
    lampGlow: new THREE.MeshBasicMaterial({ color: 0xffb35a, toneMapped: false, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    lightWall: new THREE.MeshBasicMaterial({ color: 0xf4f8ff, toneMapped: false, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
    leaf: makeLeafMaterial(leaf),
    water: makeWaterMaterial(),
    rail: new THREE.MeshStandardMaterial({ color: 0xb9c0cc, roughness: 0.3, metalness: 0.9 }),
    glow: makeGlowMaterial({ vertical: true }),
    puddle,
  };
  return mats;
}
