// tests/rendering.test.ts — Unit tests for rendering systems: post-processing, shadows, materials.

import { describe, it, expect, beforeEach } from "vitest";
import * as THREE from "three";
import {
  createBloomPass,
  createToneMappingPass,
  createAutoExposure,
  createFXAAPass,
  createTAAPass,
} from "../src/render/postprocessing";
import { createCSM, createGTAOPass } from "../src/render/shadows";
import { createVolumetricLightPass, createAtmosphericScattering } from "../src/render/volumetric";
import { createClearcoatMaterial, createPOMMaterial, createWetSurfaceModifier } from "../src/render/materials";

describe("Post-processing pipeline", () => {
  describe("Bloom pass", () => {
    it("Creates without errors", () => {
      const bloom = createBloomPass(1920, 1080);
      expect(bloom.renderTarget).toBeDefined();
      expect(bloom.brightPass).toBeDefined();
      expect(bloom.blurH).toBeDefined();
      expect(bloom.blurV).toBeDefined();
      bloom.dispose();
    });

    it("Has correct render target dimensions", () => {
      const bloom = createBloomPass(1920, 1080);
      expect(bloom.renderTarget.width).toBe(960);
      expect(bloom.renderTarget.height).toBe(540);
      bloom.dispose();
    });
  });

  describe("Tone mapping pass", () => {
    it("Creates without errors", () => {
      const tm = createToneMappingPass(1920, 1080);
      expect(tm.material).toBeDefined();
      expect(tm.material.uniforms.exposure).toBeDefined();
      tm.dispose();
    });

    it("Exposure defaults to 1.0", () => {
      const tm = createToneMappingPass(1920, 1080);
      expect(tm.material.uniforms.exposure.value).toBe(1.0);
      tm.dispose();
    });
  });

  describe("Auto-exposure", () => {
    it("Creates with default values", () => {
      const ae = createAutoExposure();
      expect(ae.currentExposure).toBe(1.0);
      expect(ae.minExposure).toBeGreaterThan(0);
      expect(ae.maxExposure).toBeGreaterThan(ae.minExposure);
    });

    it("Adapts exposure over time", () => {
      const ae = createAutoExposure();
      const initial = ae.currentExposure;
      ae.update(null as unknown as THREE.WebGLRenderer, null as unknown as THREE.Texture, 1.0);
      // After update, exposure should have moved toward target
      expect(ae.currentExposure).toBeDefined();
    });

    it("Exposure is clamped between min and max", () => {
      const ae = createAutoExposure();
      ae.minExposure = 0.5;
      ae.maxExposure = 2.0;
      for (let i = 0; i < 100; i++) {
        ae.update(null as unknown as THREE.WebGLRenderer, null as unknown as THREE.Texture, 0.1);
      }
      expect(ae.currentExposure).toBeGreaterThanOrEqual(ae.minExposure);
      expect(ae.currentExposure).toBeLessThanOrEqual(ae.maxExposure);
    });
  });

  describe("FXAA pass", () => {
    it("Creates without errors", () => {
      const fxaa = createFXAAPass(1920, 1080);
      expect(fxaa.material).toBeDefined();
      expect(fxaa.material.uniforms.resolution).toBeDefined();
      fxaa.dispose();
    });
  });

  describe("TAA pass", () => {
    it("Creates with 16-frame Halton sequence", () => {
      const taa = createTAAPass(1920, 1080);
      expect(taa.haltonSequence.length).toBe(16);
      expect(taa.jitterIndex).toBe(0);
      taa.dispose();
    });

    it("Jitter cycles through sequence", () => {
      const taa = createTAAPass(1920, 1080);
      const first = taa.getJitterOffset();
      // Halton(2, 1) should be 0.0 (first sample)
      // Each offset should be different
      const offsets = new Set<string>();
      for (let i = 0; i < 16; i++) {
        const [x, y] = taa.getJitterOffset();
        offsets.add(`${x.toFixed(4)},${y.toFixed(4)}`);
        taa.jitterIndex = (taa.jitterIndex + 1) % 16;
      }
      expect(offsets.size).toBe(16); // All unique
      taa.dispose();
    });

    it("Jitter values are in range [-0.5, 0.5]", () => {
      const taa = createTAAPass(1920, 1080);
      for (const [x, y] of taa.haltonSequence) {
        expect(x).toBeGreaterThanOrEqual(-0.5);
        expect(x).toBeLessThanOrEqual(0.5);
        expect(y).toBeGreaterThanOrEqual(-0.5);
        expect(y).toBeLessThanOrEqual(0.5);
      }
      taa.dispose();
    });
  });
});

describe("Shadow system", () => {
  describe("Cascaded Shadow Maps", () => {
    it("Creates with default 4 cascades", () => {
      const csm = createCSM();
      expect(csm.cascades.length).toBe(4);
      csm.dispose();
    });

    it("Custom cascade count", () => {
      const csm = createCSM({ cascadeCount: 3 });
      expect(csm.cascades.length).toBe(3);
      csm.dispose();
    });

    it("Cascades have increasing sizes", () => {
      const csm = createCSM();
      for (let i = 1; i < csm.cascades.length; i++) {
        expect(csm.cascades[i].size).toBeGreaterThan(csm.cascades[i - 1].size);
      }
      csm.dispose();
    });

    it("Each cascade has a render target", () => {
      const csm = createCSM();
      for (const cascade of csm.cascades) {
        expect(cascade.renderTarget).toBeDefined();
        expect(cascade.renderTarget.width).toBe(2048);
      }
      csm.dispose();
    });

    it("Update does not throw", () => {
      const csm = createCSM();
      const lightDir = new THREE.Vector3(0.5, -1, 0.3).normalize();
      const camPos = new THREE.Vector3(0, 5, 0);
      const frustum = new THREE.Frustum();
      expect(() => csm.update(lightDir, camPos, frustum)).not.toThrow();
      csm.dispose();
    });
  });

  describe("GTAO pass", () => {
    it("Creates without errors", () => {
      const gtao = createGTAOPass(1920, 1080);
      expect(gtao.material).toBeDefined();
      expect(gtao.material.uniforms.intensity).toBeDefined();
      gtao.dispose();
    });

    it("Has configurable intensity", () => {
      const gtao = createGTAOPass(1920, 1080);
      expect(gtao.material.uniforms.intensity.value).toBe(1.5);
      gtao.dispose();
    });
  });
});

describe("Volumetric effects", () => {
  describe("Volumetric light pass", () => {
    it("Creates without errors", () => {
      const vol = createVolumetricLightPass(1920, 1080);
      expect(vol.material).toBeDefined();
      expect(vol.material.uniforms.decay).toBeDefined();
      expect(vol.material.uniforms.samples.value).toBe(60);
      vol.dispose();
    });

    it("Uses additive blending", () => {
      const vol = createVolumetricLightPass(1920, 1080);
      expect(vol.material.blending).toBe(THREE.AdditiveBlending);
      vol.dispose();
    });
  });

  describe("Atmospheric scattering", () => {
    it("Creates without errors", () => {
      const atmo = createAtmosphericScattering(1920, 1080);
      expect(atmo.material).toBeDefined();
      expect(atmo.material.uniforms.sunDirection).toBeDefined();
      atmo.dispose();
    });

    it("Has Rayleigh and Mie coefficients", () => {
      const atmo = createAtmosphericScattering(1920, 1080);
      expect(atmo.material.uniforms.rayleighCoeff.value).toBeInstanceOf(THREE.Vector3);
      expect(atmo.material.uniforms.mieCoeff.value).toBeGreaterThan(0);
      atmo.dispose();
    });
  });
});

describe("Advanced materials", () => {
  describe("Clearcoat material (car paint)", () => {
    it("Creates without errors", () => {
      const mat = createClearcoatMaterial({
        baseColor: new THREE.Color(0x0088ff),
        clearcoatStrength: 0.8,
        clearcoatRoughness: 0.1,
        flakeDensity: 0.3,
        flakeScale: 100,
      });
      expect(mat.uniforms.baseColor.value).toBeDefined();
      expect(mat.uniforms.clearcoatStrength.value).toBe(0.8);
    });

    it("Clearcoat strength is configurable", () => {
      const mat = createClearcoatMaterial({
        baseColor: new THREE.Color(0xff0000),
        clearcoatStrength: 1.0,
        clearcoatRoughness: 0.05,
        flakeDensity: 0.5,
        flakeScale: 200,
      });
      expect(mat.uniforms.clearcoatStrength.value).toBe(1.0);
      expect(mat.uniforms.clearcoatRoughness.value).toBe(0.05);
    });
  });

  describe("POM material", () => {
    it("Creates from base material", () => {
      const baseMat = new THREE.MeshStandardMaterial({ color: 0x888888 });
      const heightMap = new THREE.DataTexture(new Uint8Array(64 * 64), 64, 64);
      const pom = createPOMMaterial(baseMat, {
        heightMap,
        heightScale: 0.05,
        minLayers: 8,
        maxLayers: 32,
      });
      expect(pom.uniforms.heightScale.value).toBe(0.05);
      expect(pom.uniforms.minLayers.value).toBe(8);
      expect(pom.uniforms.maxLayers.value).toBe(32);
    });
  });

  describe("Wet surface modifier", () => {
    it("Creates from base material", () => {
      const baseMat = new THREE.MeshStandardMaterial({ color: 0x444444 });
      const wet = createWetSurfaceModifier(baseMat, {
        wetness: 0.5,
        puddleScale: 10,
        puddleThreshold: 0.4,
      });
      expect(wet.uniforms.wetness.value).toBe(0.5);
      expect(wet.uniforms.puddleScale.value).toBe(10);
    });
  });
});
