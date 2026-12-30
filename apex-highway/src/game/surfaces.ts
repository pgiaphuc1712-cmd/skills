import * as T from "three";
import { U, after, patch, PERIOD } from "./shared";
import { GLSL_HEIGHT } from "./noise";

// Sodium/LED street lamps stand every 40 m on the median; this is their analytic light on the ground.
export const GLSL_LAMPS = `
uniform float uNight;
vec3 lampLight(vec3 w, float scroll){
  if(uNight<0.01) return vec3(0.0);
  float s = w.x + scroll;
  float ds = mod(s+20.0, 40.0)-20.0;
  float dz = abs(w.z)-4.2, h = max(9.2-w.y, 0.5);
  float d2 = ds*ds + dz*dz*0.45 + h*h;
  float e = pow(h*h/d2, 2.0)*smoothstep(30.0,8.0,abs(w.z));
  return vec3(1.0,0.83,0.62)*e*uNight*1.7;
}`;

const worldVaryings = (s: T.WebGLProgramParametersWithUniforms) => {
  s.vertexShader = "varying vec3 vW;\n" + after(s.vertexShader, "begin_vertex", "vW = (modelMatrix*vec4(transformed,1.0)).xyz;");
  s.fragmentShader = "varying vec3 vW;\n" + s.fragmentShader;
};

/** Highway asphalt: PBR + parallax occlusion mapping + lane paint + wetness, puddles, ripples and snow. */
export function roadMaterial() {
  const m = new T.MeshStandardMaterial({ color: 0x7b7d82, roughness: 0.85 });
  patch(m, "road", (s) => {
    Object.assign(s.uniforms, {
      uScroll: U.uScroll, uWet: U.uWet, uSnow: U.uSnow, uRain: U.uRain, uTime: U.uTime, uNight: U.uNight,
      tNoise: U.tNoise, uSunDirW: U.uSunDir, uPOM: U.uPOM, tRipple: U.tRipple, uRippleWin: U.uRippleWin,
    });
    worldVaryings(s);
    s.fragmentShader =
      `uniform float uScroll,uWet,uSnow,uRain,uTime,uPOM; uniform sampler2D tNoise,tRipple; uniform vec4 uRippleWin; uniform vec3 uSunDirW;
      float rRefl=0.0, rShadow=1.0;
      ${GLSL_LAMPS}
      vec2 h22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
      // stony asphalt height field used by the parallax march
      float roadH(vec2 p, vec2 gx, vec2 gy){ return textureGrad(tNoise,p/3.2,gx/3.2,gy/3.2).b*0.75 + textureGrad(tNoise,p/10.0,gx/10.0,gy/10.0).b*0.25; }
      // rain rings
      vec2 rings(vec2 p){ vec2 g=vec2(0.0); for(int k=0;k<2;k++){ vec2 q=p*(1.7+float(k)*0.9)+float(k)*7.3; vec2 i=floor(q);
        for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++){ vec2 c=i+vec2(x,y), r=h22(c); float t=fract(uTime*(0.9+r.x*0.5)+r.y);
          vec2 d=q-c-h22(c+17.0); float L=length(d), x2=(L-t*1.1)*22.0; g+= d/(L+1e-4)*sin(x2)*exp(-x2*x2*0.08)*(1.0-t); } } return g; }
      ` + s.fragmentShader;
    s.fragmentShader = after(
      s.fragmentShader,
      "color_fragment",
      `
      vec2 road = vec2(mod(vW.x + uScroll, ${PERIOD.toFixed(1)}), vW.z);
      vec2 gx = dFdx(vec2(vW.x, vW.z)), gy = dFdy(vec2(vW.x, vW.z));
      vec3 toCam = normalize(cameraPosition - vW);
      float camD = length(cameraPosition - vW);
      // ---- Parallax occlusion mapping ----
      float depth = 0.035*uPOM*smoothstep(38.0,14.0,camD);
      vec2 p = road;
      if(depth>0.001){
        float n = mix(24.0, 10.0, clamp(toCam.y,0.0,1.0));
        vec2 dp = toCam.xz/max(toCam.y,0.18)*depth/n;
        float layer = 1.0, prev = 0.0, hv = 0.0;
        for(int i=0;i<24;i++){ hv = roadH(p,gx,gy); if(hv>=layer) break; prev = layer-hv; layer -= 1.0/n; p -= dp; }
        float cur = hv-layer; p += dp*clamp(cur/(cur+prev+1e-4),0.0,1.0);
        // contact shadow in the pits
        vec2 sd = uSunDirW.xz/max(uSunDirW.y,0.25)*depth; float h0 = roadH(p,gx,gy);
        for(int i=1;i<6;i++){ float f=float(i)/6.0*(1.0-h0); rShadow=min(rShadow, 1.0-clamp((roadH(p+sd*f,gx,gy)-h0-f)*5.0,0.0,0.75)); }
      }
      float stone = roadH(p,gx,gy);
      vec4 big = texture2D(tNoise, road/vec2(100.0,50.0));
      vec4 fine = textureGrad(tNoise, p/0.8, gx/0.8, gy/0.8);
      float az = abs(vW.z);
      float lane = mod(az-1.5, 3.5);
      float travelled = step(1.5,az)*step(az,15.5);
      // tyre-polished wheel tracks and oil streak
      float track = travelled*(exp(-pow((lane-0.85)*3.2,2.0))+exp(-pow((lane-2.65)*3.2,2.0)));
      float oil = travelled*exp(-pow((lane-1.75)*2.6,2.0))*texture2D(tNoise, road/vec2(40.0,4.0)).a;
      diffuseColor.rgb *= 0.28 + stone*0.62 + fine.b*0.22;
      diffuseColor.rgb *= 0.78 + big.a*0.45;
      diffuseColor.rgb *= 1.0 - track*0.22 - oil*0.28;
      // repair patches and cracks
      float patchN = smoothstep(0.7,0.72, texture2D(tNoise, road/vec2(160.0,23.0)+0.37).a);
      diffuseColor.rgb *= 1.0 - patchN*0.3;
      float crack = smoothstep(0.035,0.0,abs(texture2D(tNoise, road/20.0+fine.rg*0.012).a-0.5))*smoothstep(0.45,0.65,big.b);
      diffuseColor.rgb *= 1.0 - crack*0.55;
      // ---- markings ----
      float w = fwidth(vW.z)*0.75+0.001;
      float line = 0.0;
      line += smoothstep(0.09+w,0.09-w,abs(az-1.5));
      line += smoothstep(0.09+w,0.09-w,abs(az-15.5));
      float dash = step(mod(road.x,10.0),3.5);
      for(int i=1;i<4;i++) line += smoothstep(0.075+w,0.075-w,abs(az-1.5-3.5*float(i)))*dash;
      float rumble = smoothstep(0.16,0.14,abs(az-15.95))*step(0.5,fract(road.x*2.5));
      diffuseColor.rgb *= 1.0 - rumble*0.35;
      vec3 paint = az<1.7 ? vec3(0.85,0.55,0.05) : vec3(0.78);
      float wear = smoothstep(0.18,0.55,stone+big.b*0.35);
      line = clamp(line,0.0,1.0)*wear;
      diffuseColor.rgb = mix(diffuseColor.rgb, paint, line);
      // shoulders are gravelly
      float sh = smoothstep(17.6,18.2,az);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16,0.13,0.1)*(0.4+fine.b*1.3), sh);
      // ---- wetness & puddles ----
      float low = smoothstep(0.62,0.3, big.a*0.6+texture2D(tNoise,road/25.0).a*0.4) + track*0.35;
      float puddle = clamp(uWet*1.5*low - (1.0-uWet)*0.5 - stone*0.25, 0.0, 1.0)*(1.0-sh);
      diffuseColor.rgb *= mix(1.0, 0.42, uWet*(1.0-line*0.5));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*0.6, puddle);
      // ---- snow, with ruts where the traffic runs ----
      float snowN = big.b*0.5 + fine.b*0.5 + stone*0.2;
      float snow = smoothstep(0.0,0.35, uSnow*1.6 - snowN*0.6 - track*(0.2+big.a*0.6+fine.b*0.45+texture2D(tNoise,road/vec2(20.0,2.0)).a*0.45) - travelled*0.12);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78,0.81,0.86)*(0.88+fine.b*0.22), snow);
      puddle *= 1.0-snow;
      rRefl = clamp(puddle*0.95 + uWet*0.52*(1.0-sh), 0.0, 0.95)*(1.0-snow);
      `
    );
    s.fragmentShader = after(
      s.fragmentShader,
      "roughnessmap_fragment",
      `roughnessFactor = mix(0.9 - fine.b*0.22 - track*0.16, 0.55, line);
       roughnessFactor = mix(roughnessFactor, 0.2, uWet*(1.0-snow));
       roughnessFactor = mix(roughnessFactor, 0.035, puddle);
       roughnessFactor = mix(roughnessFactor, 0.72, snow);`
    );
    s.fragmentShader = after(
      s.fragmentShader,
      "normal_fragment_maps",
      `{
        vec2 e = vec2(0.012,0.0);
        float bumpAmt = (1.0-puddle)*(1.0-snow*0.7)*smoothstep(60.0,8.0,camD);
        vec2 slope = vec2(roadH(p+e.xy,gx,gy)-roadH(p-e.xy,gx,gy), roadH(p+e.yx,gx,gy)-roadH(p-e.yx,gx,gy))*0.9*bumpAmt;
        slope += (fine.rg-0.5)*0.5*bumpAmt;
        vec2 water = vec2(0.0);
        if(uRain>0.01 && camD<45.0) water += rings(road)*0.22*uRain*smoothstep(45.0,20.0,camD);
        if(uWet>0.05){
          vec2 q = (vec2(vW.x + uScroll, vW.z) - uRippleWin.xy)/uRippleWin.z + 0.5;
          if(all(greaterThan(q,vec2(0.02))) && all(lessThan(q,vec2(0.98)))){
            float t = uRippleWin.w;
            water += vec2(texture2D(tRipple,q+vec2(t,0.0)).r - texture2D(tRipple,q-vec2(t,0.0)).r,
                          texture2D(tRipple,q+vec2(0.0,t)).r - texture2D(tRipple,q-vec2(0.0,t)).r)*9.0;
          }
        }
        slope = mix(slope, water, puddle) + water*uWet*0.25;
        slope += (texture2D(tNoise, road/1.6 + snow*0.2).rg-0.5)*snow*0.35;
        vec3 nW = normalize(vec3(-slope.x, 1.0, -slope.y));
        normal = normalize((viewMatrix*vec4(nW,0.0)).xyz);
      }`
    );
    s.fragmentShader = after(
      s.fragmentShader,
      "lights_fragment_end",
      `reflectedLight.directDiffuse *= rShadow; reflectedLight.directSpecular *= rShadow;
       vec3 lamp = lampLight(vW, uScroll);
       reflectedLight.indirectDiffuse += diffuseColor.rgb*lamp*(1.0+line*0.5);
       // glossy streaks of the lamps on a wet surface
       if(uNight>0.01 && uWet>0.05){ vec3 R=reflect(-toCam, vec3(0.0,1.0,0.0)); if(R.y>0.02){ float t=(9.0-vW.y)/R.y; vec3 hp=vW+R*t; float ds=mod(hp.x+uScroll+20.0,40.0)-20.0; float dz=abs(hp.z)-3.0;
          reflectedLight.indirectSpecular += vec3(1.0,0.7,0.4)*exp(-(ds*ds*0.05+dz*dz*0.9))*uWet*uNight*(0.25+puddle)*1.6; } }`
    );
    // alpha carries the reflectivity for screen-space reflections
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", "gl_FragColor = vec4(outgoingLight, 1.0 - rRefl);");
  });
  return m;
}

/** Vertex displacement from the eroded heightfield; layered grass/soil/rock/snow shading. */
export function terrainMaterials() {
  const m = new T.MeshStandardMaterial({ roughness: 0.95 });
  const displace = (mat: T.Material) => {
    const colour = !(mat as T.MeshDepthMaterial).isMeshDepthMaterial;
    patch(mat, "terrain" + colour, (s) => {
      Object.assign(s.uniforms, { tHeight: U.tHeight, uScroll: U.uScroll });
      s.vertexShader = `attribute float skirt; uniform float uScroll; ${GLSL_HEIGHT} varying vec3 vW; varying vec3 vNw;\n` + s.vertexShader;
      s.vertexShader = after(
        s.vertexShader,
        "begin_vertex",
        `vec3 wp = (modelMatrix*vec4(transformed,1.0)).xyz; vec2 hw = vec2(wp.x+uScroll, wp.z);
         transformed.y = terrainH(hw) - skirt*2.5; vW = vec3(wp.x, transformed.y, wp.z);
         { float e=1.6; vNw = normalize(vec3(terrainH(hw-vec2(e,0.0))-terrainH(hw+vec2(e,0.0)), 2.0*e, terrainH(hw-vec2(0.0,e))-terrainH(hw+vec2(0.0,e)))); }`
      );
      if (colour) {
        s.vertexShader = s.vertexShader.replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\n");
        Object.assign(s.uniforms, { uSnow: U.uSnow, uWet: U.uWet, tNoise: U.tNoise, uNight: U.uNight });
        s.fragmentShader = `varying vec3 vW; varying vec3 vNw; uniform float uScroll,uSnow,uWet; uniform sampler2D tNoise; ${GLSL_LAMPS}\n` + s.fragmentShader;
        s.fragmentShader = after(
          s.fragmentShader,
          "color_fragment",
          `vec2 g = vec2(mod(vW.x+uScroll, ${PERIOD.toFixed(1)}), vW.z);
           vec4 n1 = texture2D(tNoise, g/100.0), n2 = texture2D(tNoise, g/10.0), n3 = texture2D(tNoise, g/1.6);
           float slope = 1.0 - vNw.y;
           vec3 grass = mix(vec3(0.045,0.085,0.018), vec3(0.13,0.15,0.035), n1.a);
           grass = mix(grass, vec3(0.2,0.16,0.06), smoothstep(0.55,0.75,n2.a)*0.7);
           grass *= 0.55 + n3.b*0.9;
           vec3 soil = vec3(0.12,0.085,0.05)*(0.5+n3.b);
           float strata = 0.75+0.35*sin(vW.y*1.3 + n2.a*7.0);
           vec3 rock = vec3(0.17,0.155,0.14)*(0.45+n2.b*1.1)*strata;
           vec3 c = mix(grass, soil, smoothstep(0.56,0.72,n1.b+n3.b*0.2));
           c = mix(c, rock, smoothstep(0.16,0.34,slope+(n2.b-0.5)*0.2));
           c = mix(c, vec3(0.2,0.17,0.12)*(0.6+n3.b*0.8), smoothstep(-0.6,-1.3,vW.y)); // shore
           c = mix(c, vec3(0.15,0.13,0.11)*(0.5+n3.b), smoothstep(21.5,19.5,abs(vW.z))); // gravel verge
           float snow = smoothstep(0.0,0.25, uSnow*1.6 - slope*1.6 - n3.b*0.35 - 0.05);
           snow = max(snow, smoothstep(30.0,42.0, vW.y + n2.b*10.0 - slope*30.0)*0.9);
           c = mix(c, vec3(0.75,0.78,0.84)*(0.9+n3.b*0.2), snow);
           c *= 1.0 - uWet*0.35*(1.0-snow);
           diffuseColor.rgb = c;`
        );
        s.fragmentShader = after(s.fragmentShader, "roughnessmap_fragment", "roughnessFactor = mix(0.95, 0.6, max(uWet*0.8, snow*0.5));");
        s.fragmentShader = after(
          s.fragmentShader,
          "normal_fragment_maps",
          `{ vec3 nW = normalize(vNw + vec3(n3.r-0.5,0.0,n3.g-0.5)*0.7 + vec3(n2.r-0.5,0.0,n2.g-0.5)*0.6);
             normal = normalize((viewMatrix*vec4(nW,0.0)).xyz); }`
        );
        s.fragmentShader = after(s.fragmentShader, "lights_fragment_end", "reflectedLight.indirectDiffuse += diffuseColor.rgb*lampLight(vW,uScroll);");
      }
    });
  };
  return { material: m, displace };
}

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, n: number) => void) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d")!, size);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export const leafTexture = (needles: boolean) =>
  canvasTexture(256, (g) => {
    let seed = 7;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < (needles ? 420 : 70); i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 100, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d;
      const v = 130 + r() * 125;
      g.save();
      g.translate(x, y);
      g.rotate(needles ? Math.atan2(y - 128, x - 128) + (r() - 0.5) : r() * 6.3);
      g.fillStyle = g.strokeStyle = `rgb(${v * 0.92},${v},${v * 0.8})`;
      if (needles) {
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(-14, 0);
        g.lineTo(14, 0);
        g.stroke();
      } else {
        const s = 12 + r() * 9;
        g.beginPath();
        g.moveTo(-s, 0);
        g.quadraticCurveTo(0, -s * 0.8, s, 0);
        g.quadraticCurveTo(0, s * 0.8, -s, 0);
        g.fill();
        g.strokeStyle = "rgba(60,70,30,.5)";
        g.beginPath();
        g.moveTo(-s, 0);
        g.lineTo(s, 0);
        g.stroke();
      }
      g.restore();
    }
  });

/** Leaf translucency (sun shining through), wind sway and snow caps. */
export function foliage(map: T.Texture, color: number, translucency = 1) {
  const m = new T.MeshStandardMaterial({ map, color, alphaTest: 0.45, side: T.DoubleSide, roughness: 0.75 });
  patch(m, "foliage", (s) => {
    Object.assign(s.uniforms, { uSunDirW: U.uSunDir, uSunColor: U.uSunColor, uSnow: U.uSnow, uTrans: { value: translucency } });
    s.vertexShader = "varying float vUp;\n" + after(s.vertexShader, "beginnormal_vertex", "vUp = objectNormal.y;");
    s.fragmentShader =
      "uniform vec3 uSunDirW,uSunColor; uniform float uSnow,uTrans; varying float vUp;\n" + s.fragmentShader;
    s.fragmentShader = s.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      T.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0")
    );
    s.fragmentShader = after(
      s.fragmentShader,
      "color_fragment",
      "float cap = uSnow*smoothstep(-0.2,0.8,vUp); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75,0.78,0.85), cap*0.85);"
    );
    s.fragmentShader = after(
      s.fragmentShader,
      "lights_fragment_end",
      `{ vec3 L = normalize((viewMatrix*vec4(uSunDirW,0.0)).xyz); vec3 V = normalize(vViewPosition);
         float back = pow(clamp(dot(V,-L),0.0,1.0), 3.0);
         float wrapL = clamp(-dot(normal,L)*0.5+0.5, 0.0, 1.0);
         reflectedLight.directDiffuse += uSunColor*diffuseColor.rgb*vec3(1.1,1.25,0.45)*(back*0.55 + wrapL*0.09)*uTrans*(1.0-uSnow*0.7); }`
    );
  });
  return m;
}

/** Wind sway, applied before bending. */
export function sway(amount: number) {
  return (m: T.Material) => {
    patch(m, "sway" + amount, (s) => {
      Object.assign(s.uniforms, { uTime: U.uTime, uWind: U.uWind, uScroll: U.uScroll });
      s.vertexShader = "uniform float uTime,uWind,uScroll;\n" + after(
        s.vertexShader,
        "begin_vertex",
        `#ifdef USE_INSTANCING
          { float ph = instanceMatrix[3].z*0.37 + (instanceMatrix[3].x+uScroll)*0.11;
            float k = max(position.y,0.0)*${amount.toFixed(4)}*(0.3+uWind);
            transformed.x += (sin(uTime*1.7+ph+position.y*0.3)+0.4*sin(uTime*4.3+ph*3.0+position.x*2.0))*k;
            transformed.z += cos(uTime*1.3+ph)*k*0.7; }
        #endif`
      );
    });
  };
}

/** Generic PBR surface that picks up snow on top faces, rain sheen and lamp light. */
export function solid(opts: T.MeshStandardMaterialParameters, key = "solid") {
  const m = new T.MeshStandardMaterial(opts);
  patch(m, key, (s) => {
    Object.assign(s.uniforms, { uSnow: U.uSnow, uWet: U.uWet, uScroll: U.uScroll, uNight: U.uNight, tNoise: U.tNoise });
    s.vertexShader = "varying vec3 vW, vNw;\n" + after(
      s.vertexShader,
      "begin_vertex",
      `{ vec4 q = vec4(transformed,1.0); vec3 nq = objectNormal;
         #ifdef USE_INSTANCING
           q = instanceMatrix*q; nq = mat3(instanceMatrix)*nq;
         #endif
         vW = (modelMatrix*q).xyz; vNw = normalize(mat3(modelMatrix)*nq); }`
    );
    s.fragmentShader = `varying vec3 vW, vNw; uniform float uSnow,uWet,uScroll; uniform sampler2D tNoise; ${GLSL_LAMPS}\n` + s.fragmentShader;
    s.fragmentShader = after(
      s.fragmentShader,
      "color_fragment",
      `vec2 nq = vec2(mod(vW.x+uScroll,${PERIOD.toFixed(1)}) + vW.z, vW.y + vW.z*0.6);
       float grain = texture2D(tNoise, nq/3.2).b, stain = texture2D(tNoise, nq/20.0).a;
       diffuseColor.rgb *= 0.72 + grain*0.35 + stain*0.3;
       float snow = smoothstep(0.45,0.85,vNw.y + (grain-0.5)*0.4)*uSnow;
       diffuseColor.rgb = mix(diffuseColor.rgb*(1.0-uWet*0.25), vec3(0.76,0.79,0.85), snow);`
    );
    s.fragmentShader = after(s.fragmentShader, "roughnessmap_fragment", "roughnessFactor = mix(roughnessFactor*(1.0-uWet*0.5), 0.7, snow);");
    s.fragmentShader = after(s.fragmentShader, "metalnessmap_fragment", "metalnessFactor *= 1.0-snow;");
    s.fragmentShader = after(s.fragmentShader, "lights_fragment_end", "reflectedLight.indirectDiffuse += diffuseColor.rgb*lampLight(vW,uScroll);");
  });
  return m;
}

export { canvasTexture };
