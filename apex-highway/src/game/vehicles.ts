import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import * as CarLib from "./lib/car.js";
import { U, prepare, rng } from "./shared";
import { solid } from "./surfaces";

const K = CarLib;

export const PAINTS = ["#c8101e", "#1456d9", "#f2a900", "#0b7a5a", "#6a21d9", "#e8eaee", "#14161b", "#ff5a0a"];

export type Vehicle = {
  obj: T.Group;
  wheels: { hub: T.Object3D; spin: T.Object3D; radius: number; front: boolean }[];
  length: number;
  width: number;
  s: number;
  z: number;
  lane: number;
  speed: number;
  base: number;
  oncoming: boolean;
  passed: boolean;
  changeIn: number;
  lod?: { body: T.Mesh; near: T.BufferGeometry; far: T.BufferGeometry; wheelsOnly: T.Object3D[] };
  meshes?: T.Mesh[];
};

function dress(group: T.Object3D) {
  group.traverse((o) => {
    const m = o as T.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as T.MeshStandardMaterial;
    if (!mat.userData.depthShared) mat.userData.depthShared = true;
    prepare(m, { cast: !mat.transparent });
    m.frustumCulled = true;
  });
}

/** Collapse sibling meshes that share a material into one draw call. */
function mergeChildren(group: T.Object3D) {
  const by = new Map<T.Material, T.Mesh[]>();
  for (const c of group.children) {
    const m = c as T.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) continue;
    by.set(m.material, [...(by.get(m.material) ?? []), m]);
  }
  for (const [material, list] of by) {
    if (list.length < 2) continue;
    const geos = list.map((m) => {
      m.updateMatrix();
      const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
      const g = new T.BufferGeometry();
      g.setAttribute("position", src.attributes.position.clone());
      g.setAttribute("normal", src.attributes.normal.clone());
      return g.applyMatrix4(m.matrix);
    });
    const merged = mergeGeometries(geos);
    if (!merged) continue;
    group.remove(...list);
    group.add(new T.Mesh(merged, material));
  }
}

function wheelsOf(car: any) {
  return car.wheels.map((w: any) => ({
    hubIndex: car.children.indexOf(w),
    spinIndex: w.children.indexOf(w.spin),
    radius: w.radius as number,
    front: !!w.front,
  }));
}

function instantiate(proto: T.Group, info: ReturnType<typeof wheelsOf>) {
  const obj = proto.clone(true);
  const src: T.Object3D[] = [], dst: T.Object3D[] = [];
  proto.traverse((o) => src.push(o));
  obj.traverse((o) => dst.push(o));
  src.forEach((o, i) => ((dst[i] as any).customDepthMaterial = (o as any).customDepthMaterial));
  const wheels = info.map((w: any) => ({ hub: obj.children[w.hubIndex], spin: obj.children[w.hubIndex].children[w.spinIndex], radius: w.radius, front: w.front }));
  return { obj, wheels };
}

export function makePlayerCar(color: string) {
  K.setArtSize(1024);
  const stripes = (g: any, view: string) => {
    if (view === "top") {
      g.fillStyle = "#f3f3f5";
      g.fillRect(-3, -0.2, 6, 0.12);
      g.fillRect(-3, 0.08, 6, 0.12);
    } else {
      const d = g.door;
      g.fillStyle = "#f3f3f5";
      g.write("APEX", d.x, d.y, d.height * 0.55, d.width * 0.8);
    }
  };
  const car = K.car({ body: "sport", color, livery: stripes, wing: true, detail: 0.022, calipers: 0xd4102a });
  const wheels = car.wheels.map((w: any) => ({ hub: w, spin: w.spin, radius: w.radius, front: !!w.front }));
  for (const w of wheels) {
    mergeChildren(w.spin);
    mergeChildren(w.hub);
  }
  const pipes: number[][] = car.pipes?.length ? car.pipes : [[-2.3, 0.35, -0.37], [-2.3, 0.35, 0.37]];
  dress(car);
  car.traverse((o: any) => (o.frustumCulled = false));
  return { obj: car as T.Group, wheels, pipes };
}

function truck(color: number, r: () => number) {
  const obj = new T.Group();
  const paint = new T.MeshPhysicalMaterial({ color, roughness: 0.35, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
  const trailerMat = solid({ color: r() < 0.5 ? 0xd9dce0 : 0x8b2f24, roughness: 0.45, metalness: 0.4 }, "trailer");
  const black = solid({ color: 0x101114, roughness: 0.7 }, "rubber");
  const glass = new T.MeshStandardMaterial({ color: 0x0a0d12, roughness: 0.05, metalness: 0.9 });
  const tail = new T.MeshStandardMaterial({ color: 0x300000, emissive: 0xff1408, emissiveIntensity: 2.2 });
  const lamp = new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d8, emissiveIntensity: 2 });
  const rbox = (w: number, h: number, d: number, x: number, y: number, z: number, rad = 0.12) => {
    const s = new T.Shape();
    const hw = w / 2 - rad, hh = h / 2 - rad;
    s.moveTo(-hw, -h / 2).lineTo(hw, -h / 2).quadraticCurveTo(w / 2, -h / 2, w / 2, -hh).lineTo(w / 2, hh).quadraticCurveTo(w / 2, h / 2, hw, h / 2).lineTo(-hw, h / 2).quadraticCurveTo(-w / 2, h / 2, -w / 2, hh).lineTo(-w / 2, -hh).quadraticCurveTo(-w / 2, -h / 2, -hw, -h / 2);
    return new T.ExtrudeGeometry(s, { depth: d - rad, bevelEnabled: true, bevelSize: rad / 2, bevelThickness: rad / 2, bevelSegments: 2 }).translate(x, y, z - (d - rad) / 2);
  };
  const add = (g: T.BufferGeometry, m: T.Material) => obj.add(new T.Mesh(g, m));
  add(rbox(2.3, 2.5, 2.5, 5.6, 2.3, 0, 0.45), paint);
  add(new T.BoxGeometry(0.06, 0.9, 2.2).translate(6.76, 2.85, 0), glass);
  add(mergeGeometries([new T.BoxGeometry(1.2, 0.8, 0.06).translate(5.95, 2.85, 1.265), new T.BoxGeometry(1.2, 0.8, 0.06).translate(5.95, 2.85, -1.265)]), glass);
  add(rbox(11.6, 2.8, 2.55, -1.6, 2.65, 0, 0.14), trailerMat);
  add(mergeGeometries([new T.BoxGeometry(13.6, 0.25, 1.7).translate(0, 1.05, 0), new T.BoxGeometry(0.12, 0.12, 2.4).translate(-7.35, 0.65, 0)]), black);
  add(mergeGeometries([-1.05, 1.05].map((z) => new T.BoxGeometry(0.06, 0.16, 0.35).translate(-7.45, 1.35, z))), tail);
  add(mergeGeometries([-0.85, 0.85].map((z) => new T.BoxGeometry(0.06, 0.2, 0.4).translate(6.8, 1.45, z))), lamp);
  const tyre = new T.CylinderGeometry(0.52, 0.52, 0.36, 28).rotateX(Math.PI / 2);
  const hubGeo = mergeGeometries([new T.CylinderGeometry(0.28, 0.28, 0.4, 20).rotateX(Math.PI / 2), new T.BoxGeometry(0.5, 0.08, 0.42), new T.BoxGeometry(0.08, 0.5, 0.42)]);
  const metal = solid({ color: 0xaab0b8, roughness: 0.3, metalness: 0.95 }, "hub");
  const wheels: Vehicle["wheels"] = [];
  const pair = (g: T.BufferGeometry) => mergeGeometries([g.clone().translate(0, 0, 1.05), g.clone().translate(0, 0, -1.05)])!;
  const tyres = pair(tyre), hubs = pair(hubGeo);
  for (const x of [5.9, 3.3, 2.1, -4.4, -5.7]) {
    const hub = new T.Group(), spin = new T.Group();
    spin.add(new T.Mesh(tyres, black), new T.Mesh(hubs, metal));
    hub.position.set(x, 0.52, 0);
    hub.add(spin);
    obj.add(hub);
    wheels.push({ hub, spin, radius: 0.52, front: false });
  }
  dress(obj);
  return { obj, wheels, length: 14.4, width: 2.55 };
}

/** Builds the traffic pool, yielding between bodies so the loading bar can move. */
export async function makeTraffic(progress: (f: number) => Promise<void>) {
  K.setArtSize(256);
  const r = rng(4);
  const kinds = [
    ["sedan", "#dfe3e8"],
    ["suv", "#18324f"],
    ["hatch", "#b3202a"],
    ["van", "#f4f4f2"],
    ["pickup", "#4a5a3a"],
    ["muscle", "#e0a000"],
    ["city", "#2f9ac4"],
  ] as const;
  const out: Vehicle[] = [];
  const blank = () => ({ s: 0, z: 0, lane: 0, speed: 30, base: 30, oncoming: false, passed: false, changeIn: 5 });
  for (let k = 0; k < kinds.length; k++) {
    const [body, color] = kinds[k];
    const proto = K.car({ body, color, detail: 0.062, wing: false });
    const coarse = K.car({ body, color, detail: 0.13, wing: false, exhaust: false });
    for (const w of proto.wheels) {
      mergeChildren(w.spin);
      mergeChildren(w);
    }
    const bodyOf = (o: T.Object3D) => {
      let found: T.Mesh | null = null;
      o.traverse((c) => {
        if ((c as T.Mesh).isMesh && (c as T.Mesh).geometry.getAttribute("tag")) found ??= c as T.Mesh;
      });
      return found as unknown as T.Mesh;
    };
    const far = bodyOf(coarse).geometry, near = bodyOf(proto).geometry;
    const info = wheelsOf(proto);
    dress(proto);
    const size = new T.Box3().setFromObject(proto).getSize(new T.Vector3());
    for (let c = 0; c < 2; c++) {
      const inst = instantiate(proto, info);
      out.push({ ...inst, lod: { body: bodyOf(inst.obj), near, far, wheelsOnly: inst.wheels.map((w: any) => w.spin) }, length: size.x, width: Math.min(size.z, 2.05), ...blank() });
    }
    await progress((k + 1) / kinds.length);
  }
  for (const col of [0xb51622, 0x1c4f9c, 0xe8e8ea]) out.push({ ...truck(col, r), ...blank() });
  K.setArtSize(2048);
  return out;
}

export function animateWheels(v: { wheels: Vehicle["wheels"] }, metres: number, steer: number) {
  for (const w of v.wheels) {
    w.spin.rotation.z -= metres / w.radius;
    if (w.front) w.hub.rotation.y = steer;
  }
}

/** Soft additive pools of light in front of traffic at night (cheap stand-in for dozens of spot lights). */
export function headlightDecals(count: number) {
  const geo = new T.PlaneGeometry(14, 3.6, 14, 1).rotateX(-Math.PI / 2).translate(7, 0, 0);
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.OneFactor,
    blendSrcAlpha: T.ZeroFactor,
    blendDstAlpha: T.OneFactor,
    uniforms: { uNight: U.uNight, uBend: U.uBend },
    vertexShader: `uniform vec2 uBend; varying vec2 vUv; void main(){ vUv=uv; vec4 w=modelMatrix*instanceMatrix*vec4(position,1.0); float b=w.x*w.x; w.z+=uBend.x*b; w.y+=uBend.y*b; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float uNight; varying vec2 vUv; void main(){ float y=abs(vUv.y-0.5)*2.0; float a=smoothstep(1.0,0.1,y/(0.35+vUv.x*0.65))*smoothstep(0.0,0.12,vUv.x)*pow(1.0-vUv.x,1.6); gl_FragColor=vec4(vec3(0.5,0.47,0.38)*a*uNight*0.3,0.0); }`,
  });
  const mesh = new T.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}
