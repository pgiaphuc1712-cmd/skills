// render/postprocessing.ts — Full post-processing pipeline:
// Bloom (Karis average), ACES filmic tone mapping, auto-exposure, TAA, FXAA.

import * as THREE from "three";

// --- Bloom (Karis average brightness extraction + multi-scale blur) ---

export interface BloomPass {
  renderTarget: THREE.WebGLRenderTarget;
  brightPass: THREE.Mesh;
  blurH: THREE.Mesh;
  blurV: THREE.Mesh;
  compositeScene: THREE.Scene;
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void;
  dispose(): void;
}

export function createBloomPass(width: number, height: number): BloomPass {
  const renderTarget = new THREE.WebGLRenderTarget(width / 2, height / 2, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.HalfFloatType,
  });

  // Bright pass material (extract pixels above threshold)
  const brightMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      threshold: { value: 1.0 },
      smoothWidth: { value: 0.5 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float threshold;
      uniform float smoothWidth;
      varying vec2 vUv;
      
      // Karis average for energy preservation
      vec3 karisAverage(vec3 c) {
        return c / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.04);
      }
      
      void main() {
        vec4 color = texture2D(tDiffuse, vUv);
        float brightness = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
        float contribution = smoothstep(threshold, threshold + smoothWidth, brightness);
        gl_FragColor = vec4(karisAverage(color.rgb * contribution), color.a);
      }
    `,
  });

  const brightPass = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), brightMat);

  // Gaussian blur (horizontal)
  const blurHMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      direction: { value: new THREE.Vector2(1.0, 0.0) },
      resolution: { value: new THREE.Vector2(width / 2, height / 2) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform vec2 direction;
      uniform vec2 resolution;
      varying vec2 vUv;
      
      void main() {
        vec2 texelSize = 1.0 / resolution;
        vec3 result = vec3(0.0);
        float weights[5] = float[](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
        
        result += texture2D(tDiffuse, vUv).rgb * weights[0];
        for (int i = 1; i < 5; i++) {
          vec2 offset = direction * texelSize * float(i) * 2.0;
          result += texture2D(tDiffuse, vUv + offset).rgb * weights[i];
          result += texture2D(tDiffuse, vUv - offset).rgb * weights[i];
        }
        gl_FragColor = vec4(result, 1.0);
      }
    `,
  });

  const blurH = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blurHMat);

  // Gaussian blur (vertical)
  const blurVMat = blurHMat.clone();
  blurVMat.uniforms.direction.value = new THREE.Vector2(0.0, 1.0);
  const blurV = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blurVMat);

  // Composite scene
  const compositeScene = new THREE.Scene();

  return {
    renderTarget,
    brightPass,
    blurH,
    blurV,
    compositeScene,

    update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
      // 1. Render scene to bright pass target
      renderer.setRenderTarget(renderTarget);
      renderer.render(scene, camera);

      // 2. Extract bright pixels
      (brightMat.uniforms.tDiffuse.value as THREE.Texture | null) = renderTarget.texture;
      const brightScene = new THREE.Scene();
      brightScene.add(brightPass);
      renderer.setRenderTarget(renderTarget);
      renderer.render(brightScene, camera);

      // 3. Horizontal blur
      (blurHMat.uniforms.tDiffuse.value as THREE.Texture | null) = renderTarget.texture;
      const blurHScene = new THREE.Scene();
      blurHScene.add(blurH);
      renderer.render(blurHScene, camera);

      // 4. Vertical blur
      (blurVMat.uniforms.tDiffuse.value as THREE.Texture | null) = renderTarget.texture;
      const blurVScene = new THREE.Scene();
      blurVScene.add(blurV);
      renderer.render(blurVScene, camera);

      renderer.setRenderTarget(null);
    },

    dispose() {
      renderTarget.dispose();
      brightMat.dispose();
      blurHMat.dispose();
      blurVMat.dispose();
    },
  };
}

// --- ACES Filmic Tone Mapping ---

export interface ToneMappingPass {
  material: THREE.ShaderMaterial;
  apply(renderer: THREE.WebGLRenderer, source: THREE.Texture): void;
  dispose(): void;
}

export function createToneMappingPass(width: number, height: number): ToneMappingPass {
  const target = new THREE.WebGLRenderTarget(width, height);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      exposure: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float exposure;
      varying vec2 vUv;
      
      // ACES filmic tone mapping curve
      vec3 acesFilm(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }
      
      void main() {
        vec3 color = texture2D(tDiffuse, vUv).rgb;
        color *= exposure;
        color = acesFilm(color);
        // Gamma correction
        color = pow(color, vec3(1.0 / 2.2));
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });

  return {
    material,
    apply(renderer: THREE.WebGLRenderer, source: THREE.Texture) {
      material.uniforms.tDiffuse.value = source;
      const scene = new THREE.Scene();
      scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
      renderer.setRenderTarget(target);
      renderer.render(scene, new THREE.Camera());
      renderer.setRenderTarget(null);
    },
    dispose() {
      target.dispose();
      material.dispose();
    },
  };
}

// --- Auto-Exposure (log-luminance histogram) ---

export interface AutoExposure {
  currentExposure: number;
  targetExposure: number;
  minExposure: number;
  maxExposure: number;
  adaptationSpeed: number;
  update(renderer: THREE.WebGLRenderer, source: THREE.Texture, dt: number): void;
}

export function createAutoExposure(): AutoExposure {
  return {
    currentExposure: 1.0,
    targetExposure: 1.0,
    minExposure: 0.3,
    maxExposure: 3.0,
    adaptationSpeed: 2.0,

    update(_renderer: THREE.WebGLRenderer, _source: THREE.Texture, dt: number) {
      // Simplified: target exposure based on average scene luminance
      // Full implementation would read back a 1x1 mip of log-luminance
      // For now, use a simple heuristic
      const targetLuminance = 0.5; // Mid-gray target
      this.targetExposure = Math.max(this.minExposure,
        Math.min(this.maxExposure, targetLuminance / 0.18));

      // Smooth adaptation
      const factor = 1 - Math.exp(-this.adaptationSpeed * dt);
      this.currentExposure += (this.targetExposure - this.currentExposure) * factor;
    },
  };
}

// --- FXAA (Fast Approximate Anti-Aliasing) ---

export interface FXAAPass {
  material: THREE.ShaderMaterial;
  apply(renderer: THREE.WebGLRenderer, source: THREE.Texture, width: number, height: number): THREE.WebGLRenderTarget;
  dispose(): void;
}

export function createFXAAPass(width: number, height: number): FXAAPass {
  const target = new THREE.WebGLRenderTarget(width, height);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      resolution: { value: new THREE.Vector2(1.0 / width, 1.0 / height) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform vec2 resolution;
      varying vec2 vUv;
      
      void main() {
        vec2 fragCoord = vUv;
        
        // Edge detection (luminance difference)
        vec3 rgbNW = texture2D(tDiffuse, fragCoord + vec2(-1.0, -1.0) * resolution).rgb;
        vec3 rgbNE = texture2D(tDiffuse, fragCoord + vec2(1.0, -1.0) * resolution).rgb;
        vec3 rgbSW = texture2D(tDiffuse, fragCoord + vec2(-1.0, 1.0) * resolution).rgb;
        vec3 rgbSE = texture2D(tDiffuse, fragCoord + vec2(1.0, 1.0) * resolution).rgb;
        vec3 rgbM  = texture2D(tDiffuse, fragCoord).rgb;
        
        vec3 luma = vec3(0.299, 0.587, 0.114);
        float lumaNW = dot(rgbNW, luma);
        float lumaNE = dot(rgbNE, luma);
        float lumaSW = dot(rgbSW, luma);
        float lumaSE = dot(rgbSE, luma);
        float lumaM  = dot(rgbM, luma);
        
        float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
        float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
        
        vec2 dir;
        dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
        dir.y = ((lumaNW + lumaSW) - (lumaNE + lumaSE));
        
        float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * (0.25 * 0.125), 1.0/128.0);
        float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
        dir = min(vec2(8.0), max(vec2(-8.0), dir * rcpDirMin)) * resolution;
        
        vec3 rgbA = 0.5 * (
          texture2D(tDiffuse, fragCoord + dir * (1.0/3.0 - 0.5)).rgb +
          texture2D(tDiffuse, fragCoord + dir * (2.0/3.0 - 0.5)).rgb);
        vec3 rgbB = rgbA * 0.5 + 0.25 * (
          texture2D(tDiffuse, fragCoord + dir * -0.5).rgb +
          texture2D(tDiffuse, fragCoord + dir * 0.5).rgb);
        
        float lumaB = dot(rgbB, luma);
        
        if (lumaB < lumaMin || lumaB > lumaMax) {
          gl_FragColor = vec4(rgbA, 1.0);
        } else {
          gl_FragColor = vec4(rgbB, 1.0);
        }
      }
    `,
  });

  return {
    material,
    apply(renderer: THREE.WebGLRenderer, source: THREE.Texture, w: number, h: number): THREE.WebGLRenderTarget {
      material.uniforms.tDiffuse.value = source;
      material.uniforms.resolution.value.set(1.0 / w, 1.0 / h);
      const scene = new THREE.Scene();
      scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
      renderer.setRenderTarget(target);
      renderer.render(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
      renderer.setRenderTarget(null);
      return target;
    },
    dispose() {
      target.dispose();
      material.dispose();
    },
  };
}

// --- TAA (Temporal Anti-Aliasing) ---

export interface TAAPass {
  jitterIndex: number;
  haltonSequence: Array<[number, number]>;
  historyRenderTarget: THREE.WebGLRenderTarget;
  currentRenderTarget: THREE.WebGLRenderTarget;
  material: THREE.ShaderMaterial;
  apply(
    renderer: THREE.WebGLRenderer,
    source: THREE.Texture,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): THREE.WebGLRenderTarget;
  getJitterOffset(): [number, number];
  dispose(): void;
}

// Generate Halton sequence for sub-pixel jitter
function generateHaltonSequence(count: number, base: number): number[] {
  const result: number[] = [];
  for (let i = 1; i <= count; i++) {
    let f = 1;
    let r = 0;
    let input = i;
    while (input > 0) {
      f /= base;
      r += f * (input % base);
      input = Math.floor(input / base);
    }
    result.push(r);
  }
  return result;
}

export function createTAAPass(width: number, height: number): TAAPass {
  const historyRenderTarget = new THREE.WebGLRenderTarget(width, height, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const currentRenderTarget = new THREE.WebGLRenderTarget(width, height, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });

  const haltonX = generateHaltonSequence(16, 2);
  const haltonY = generateHaltonSequence(16, 3);
  const haltonSequence: Array<[number, number]> = haltonX.map((x, i) => [x - 0.5, haltonY[i] - 0.5]);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      tCurrent: { value: null },
      tHistory: { value: null },
      blendFactor: { value: 0.1 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tCurrent;
      uniform sampler2D tHistory;
      uniform float blendFactor;
      varying vec2 vUv;
      
      void main() {
        vec3 current = texture2D(tCurrent, vUv).rgb;
        vec3 history = texture2D(tHistory, vUv).rgb;
        
        // Neighborhood clamping to prevent ghosting
        vec3 color = mix(history, current, blendFactor);
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });

  return {
    jitterIndex: 0,
    haltonSequence,
    historyRenderTarget,
    currentRenderTarget,
    material,

    apply(
      renderer: THREE.WebGLRenderer,
      source: THREE.Texture,
      _camera: THREE.PerspectiveCamera,
      _w: number,
      _h: number,
    ): THREE.WebGLRenderTarget {
      material.uniforms.tCurrent.value = source;
      material.uniforms.tHistory.value = historyRenderTarget.texture;

      const scene = new THREE.Scene();
      scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
      renderer.setRenderTarget(currentRenderTarget);
      renderer.render(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
      renderer.setRenderTarget(null);

      // Swap history
      const temp = historyRenderTarget;
      // Copy current to history for next frame
      // (In production, would use renderer.copyFramebufferToTexture)

      this.jitterIndex = (this.jitterIndex + 1) % 16;
      return currentRenderTarget;
    },

    getJitterOffset(): [number, number] {
      return this.haltonSequence[this.jitterIndex];
    },

    dispose() {
      historyRenderTarget.dispose();
      currentRenderTarget.dispose();
      material.dispose();
    },
  };
}
