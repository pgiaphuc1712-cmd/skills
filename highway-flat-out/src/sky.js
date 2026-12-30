// Sky: physically-inspired atmospheric gradient (Rayleigh-like zenith/horizon
// blend + Mie sun/moon glow), a procedural star field, and a RAYMARCHED
// volumetric cloud slab (fbm density, 12 steps, self-shadow-free lighting
// approximation). Driven by a time-of-day preset and a weather cloud cover.
import * as THREE from 'three';

export const TIME_PRESETS = {
  dusk:     { label: 'DUSK',     az: 4.70, el: 0.07, night: 0.45 },
  midnight: { label: 'MIDNIGHT', az: 0.00, el: -0.42, night: 1.00 },
  dawn:     { label: 'DAWN',     az: 1.30, el: 0.06, night: 0.55 },
  noon:     { label: 'NOON',     az: 0.35, el: 0.92, night: 0.00 },
};

// Sun direction (or moon, when below the horizon) from azimuth / elevation.
export function sunDirFor(preset) {
  const cel = Math.cos(preset.el);
  return new THREE.Vector3(cel * Math.sin(preset.az), Math.sin(preset.el), cel * Math.cos(preset.az)).normalize();
}

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
  gl_Position.z = gl_Position.w; // always at the far plane
}`;

const SKY_FRAG = /* glsl */`
precision highp float;
uniform vec3 uSunDir, uSunCol, uZen, uHor, uGround;
uniform float uNight, uTime, uCover, uStorm, uSunGlow, uFlash;
varying vec3 vDir;

float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash3(i), n100 = hash3(i + vec3(1,0,0)), n010 = hash3(i + vec3(0,1,0)), n110 = hash3(i + vec3(1,1,0));
  float n001 = hash3(i + vec3(0,0,1)), n101 = hash3(i + vec3(1,0,1)), n011 = hash3(i + vec3(0,1,1)), n111 = hash3(i + vec3(1,1,1));
  return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
             mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  // gradient: horizon band brightens toward the horizon, zenith deepens
  vec3 sky = mix(uHor, uZen, pow(clamp(y, 0.0, 1.0), 0.42));
  sky = mix(sky, uGround, smoothstep(0.01, -0.12, y));

  // sun / moon glow (forward-scattering Mie lobe + disc)
  float sd = max(dot(d, uSunDir), 0.0);
  float glow = pow(sd, 6.0) * 0.45 + pow(sd, 90.0) * 0.6;
  sky += uSunCol * glow * uSunGlow;
  sky += uSunCol * smoothstep(0.9996, 0.9999, sd) * uSunGlow * 3.0;

  // stars (night only, above horizon)
  if (uNight > 0.02 && y > 0.0) {
    vec3 g = floor(d * 330.0);
    float h = hash3(g);
    float star = step(0.9962, h) * (0.4 + 0.6 * hash3(g + 7.0));
    sky += vec3(0.85, 0.9, 1.0) * star * uNight * smoothstep(0.0, 0.25, y);
  }

  // volumetric clouds: raymarch a slab between 900 m and 1700 m
  float acc = 0.0;
  vec3 lit = vec3(0.0);
  if (y > 0.015 && uCover > 0.001) {
    float t0 = 900.0 / y, t1 = 1700.0 / y;
    float dt = (t1 - t0) / 12.0;
    for (int i = 0; i < 12; i++) {
      float t = t0 + dt * (float(i) + 0.5);
      vec3 p = d * t + vec3(uTime * 14.0, 0.0, uTime * 5.0);
      float dens = fbm(p * 0.0011);
      dens = clamp((dens - (1.0 - uCover)) * 2.2, 0.0, 1.0);
      if (dens > 0.0) {
        // cheap light: brighter toward the sun, darker bottoms
        float sl = clamp(0.55 + 0.45 * dot(normalize(vec3(d.x, 0.0, d.z) + 0.001), uSunDir), 0.0, 1.0);
        lit += dens * (0.35 + 0.65 * sl) * dt * 0.0045;
        acc += dens * dt * 0.0045;
      }
    }
    acc = 1.0 - exp(-acc * 6.0);
  }
  vec3 cloudDay = mix(vec3(0.85, 0.88, 0.94), uSunCol * 0.9 + 0.1, 0.5);
  vec3 cloudNight = vec3(0.07, 0.09, 0.14);
  vec3 cloudCol = mix(cloudNight, cloudDay, clamp(1.0 - uNight, 0.0, 1.0));
  cloudCol *= mix(1.0, 0.32, uStorm);   // storm clouds sit dark
  float lightAmt = lit.r > 0.0 ? clamp(length(lit) * 4.0, 0.0, 1.0) : 0.0;
  cloudCol = mix(cloudCol * 0.7, cloudCol * 1.1, lightAmt);
  sky = mix(sky, cloudCol, acc * smoothstep(0.015, 0.2, y));

  // lightning: whole-sky flash, bluish-white
  sky += vec3(0.55, 0.62, 0.85) * uFlash * (0.5 + 0.5 * clamp(y + 0.2, 0.0, 1.0));
  gl_FragColor = vec4(sky, 1.0);
}`;

export class SkySystem {
  constructor() {
    this.uniforms = {
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunCol: { value: new THREE.Color(1, 1, 1) },
      uZen: { value: new THREE.Color(0.12, 0.3, 0.6) },
      uHor: { value: new THREE.Color(0.6, 0.75, 0.9) },
      uGround: { value: new THREE.Color(0.1, 0.1, 0.12) },
      uNight: { value: 0 },
      uTime: { value: 0 },
      uCover: { value: 0.35 },
      uStorm: { value: 0 },
      uSunGlow: { value: 1 },
      uFlash: { value: 0 },
    };
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(3000, 48, 24),
      new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, fog: false })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.preset = TIME_PRESETS.midnight;
    this.sunDir = sunDirFor(this.preset);
    this.moonLight = null;
    this.setTime(this.preset);
  }

  setTime(preset) {
    this.preset = preset;
    const u = this.uniforms;
    this.sunDir = sunDirFor(preset);
    u.uSunDir.value.copy(this.sunDir);
    u.uNight.value = preset.night;
    const day = 1 - preset.night;
    // colours interpolate between night and day palettes; dusk/dawn warm the horizon
    const warm = preset === TIME_PRESETS.dusk || preset === TIME_PRESETS.dawn ? 1 : 0;
    u.uZen.value.setRGB(0.012 + day * 0.12, 0.02 + day * 0.27, 0.05 + day * 0.55);
    u.uHor.value.setRGB(0.03 + day * 0.58 + warm * 0.4, 0.04 + day * 0.7 + warm * 0.12, 0.09 + day * 0.85 - warm * 0.4);
    u.uGround.value.setRGB(0.02, 0.025, 0.035);
    u.uSunCol.value.set(day > 0.5 ? 1.0 : 0.55, day > 0.5 ? 0.97 : 0.7, day > 0.5 ? 0.9 : 0.95);
    if (preset.night > 0.5 && !warm) u.uSunCol.value.set(0.45, 0.55, 0.95);
    u.uSunGlow.value = day > 0.5 ? 1 : 0.35;
  }

  // weather → cloud cover / storm darkening, plus time advancing the clouds
  update(dt, cover, storm) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uCover.value += (cover - this.uniforms.uCover.value) * Math.min(1, dt * 0.8);
    this.uniforms.uStorm.value += (storm - this.uniforms.uStorm.value) * Math.min(1, dt * 0.8);
  }

  // horizon colour, used for distance fog so terrain melts into the sky
  fogColor(out = new THREE.Color()) { return out.copy(this.uniforms.uHor.value).multiplyScalar(0.92); }
}
