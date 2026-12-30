import * as T from "three";

export const PERIOD = 800; // world repeats every 800 m along the road

/** Uniforms shared by every material, so weather/time changes reach all shaders at once. */
export const U = {
  uTime: { value: 0 },
  uScroll: { value: 0 }, // metres travelled (wrapped)
  uBend: { value: new T.Vector2() }, // road curvature: (lateral, vertical)
  uWet: { value: 0 },
  uSnow: { value: 0 },
  uRain: { value: 0 },
  uWind: { value: 0.3 },
  uNight: { value: 0 },
  uSunDir: { value: new T.Vector3(0.4, 0.7, 0.3).normalize() },
  uSunColor: { value: new T.Color(3, 3, 3) },
  uFlash: { value: 0 },
  uPOM: { value: 1 },
  tNoise: { value: null as T.Texture | null },
  tHeight: { value: null as T.Texture | null },
  tRipple: { value: null as T.Texture | null },
  uRippleWin: { value: new T.Vector4(0, 0, 40, 1 / 256) }, // centre s, centre z, size, texel
};

type Shader = T.WebGLProgramParametersWithUniforms;

/** Chains an onBeforeCompile step on top of whatever the material already does. */
export function patch(m: T.Material, key: string, fn: (s: Shader) => void) {
  const old = m.onBeforeCompile.bind(m);
  const oldKey = m.customProgramCacheKey.bind(m);
  const prevKey = oldKey();
  m.onBeforeCompile = (s, r) => {
    old(s, r);
    fn(s);
  };
  m.customProgramCacheKey = () => prevKey + "|" + key;
  return m;
}

export const after = (src: string, chunk: string, code: string) =>
  src.replace(`#include <${chunk}>`, `#include <${chunk}>\n${code}`);

/** Curves the flat simulation world into a winding, rolling highway (vertex stage only). */
export function bend(m: T.Material) {
  return patch(m, "bend", (s) => {
    s.uniforms.uBend = U.uBend;
    s.vertexShader = "uniform vec2 uBend;\n" + s.vertexShader
      .replace(
        "#include <project_vertex>",
        `vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_BATCHING
          mvPosition = batchingMatrix * mvPosition;
        #endif
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        vec4 bwPos = modelMatrix * mvPosition;
        float bx = bwPos.x * bwPos.x;
        bwPos.z += uBend.x * bx; bwPos.y += uBend.y * bx;
        mvPosition = viewMatrix * bwPos;
        gl_Position = projectionMatrix * mvPosition;`
      )
      .replace("#include <worldpos_vertex>", "vec4 worldPosition = bwPos;");
  });
}

/** Make a mesh bend, including its shadow. `extra` patches both the colour and depth materials. */
export function prepare<M extends T.Mesh>(
  mesh: M,
  { cast = false, receive = true, extra }: { cast?: boolean; receive?: boolean; extra?: (m: T.Material) => void } = {}
) {
  const mat = mesh.material as T.MeshStandardMaterial;
  if (!mat.userData.bent) {
    mat.userData.bent = true;
    extra?.(mat);
    bend(mat);
  }
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  mesh.frustumCulled = false;
  if (cast) {
    if (!mat.userData.depth) {
      const d = new T.MeshDepthMaterial({ depthPacking: T.BasicDepthPacking });
      if (mat.alphaTest) {
        d.map = mat.map;
        d.alphaTest = mat.alphaTest;
      }
      d.side = T.DoubleSide;
      extra?.(d);
      bend(d);
      mat.userData.depth = d;
    }
    mesh.customDepthMaterial = mat.userData.depth;
  }
  return mesh;
}

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const wrap = (x: number, min: number, len: number) => ((((x - min) % len) + len) % len) + min;
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
