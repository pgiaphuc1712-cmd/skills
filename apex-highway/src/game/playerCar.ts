// Player car built from the Car Design Studio GLB models (see assets/opt/).
// The models are inlined into the single-file build with Vite's ?inline import.
import * as T from "three";
import * as Cars from "./lib/cars.js";
import aeris from "../../assets/opt/aeris.glb?inline";
import forma from "../../assets/opt/forma.glb?inline";
import lumen from "../../assets/opt/lumen.glb?inline";
import noctis from "../../assets/opt/noctis.glb?inline";
import regalia from "../../assets/opt/regalia.glb?inline";
import sola from "../../assets/opt/sola.glb?inline";
import strata from "../../assets/opt/strata.glb?inline";
import tamarack from "../../assets/opt/tamarack.glb?inline";
import tidewater from "../../assets/opt/tidewater.glb?inline";
import vane from "../../assets/opt/vane.glb?inline";
import vesper from "../../assets/opt/vesper.glb?inline";
import { PLAYER_CAR } from "./config";

const SOURCES: Record<string, string> = {
  aeris, forma, lumen, noctis, regalia, sola, strata, tamarack, tidewater, vane, vesper,
};
export const CAR_IDS = Object.keys(SOURCES);

const WHEEL_RADIUS = 0.34;
const templates: Record<string, Promise<any>> = {};

function template(id: string) {
  templates[id] ??= fetch(SOURCES[id])
    .then((r) => r.arrayBuffer())
    .then((buf) => Cars.loadCarTemplate(buf, Cars.CAR_TYPES[id]));
  return templates[id];
}

export type PlayerCar = {
  obj: T.Group;
  pipes: number[][];
  rig: any;
  spinAngle: number;
};

/** Builds the hero car. The game's car faces +X; the studio model faces +Z after orientY. */
export async function makePlayerCar(id: string = PLAYER_CAR): Promise<PlayerCar> {
  const t = await template(id);
  const cfg = Cars.CAR_TYPES[id];
  const rig = Cars.buildCarInstance(t, cfg.defaultTint, { spots: false });
  const orient = new T.Group();
  orient.rotation.y = cfg.orientY;
  orient.add(rig.group);
  // obj is driven by the engine every frame (position, pitch, roll, yaw), so the
  // model's turn to face the road (+Z -> +X) goes on an inner wrapper instead.
  const wrap = new T.Group();
  wrap.rotation.y = Math.PI / 2;
  wrap.add(orient);
  const obj = new T.Group();
  obj.add(wrap);
  wrap.updateMatrix();
  orient.updateMatrix();
  const m = new T.Matrix4().multiplyMatrices(wrap.matrix, orient.matrix);
  const pipes = (cfg.exhaust?.length ? cfg.exhaust : [[-2.3, 0.35, -0.37], [-2.3, 0.35, 0.37]]).map((p: number[]) => {
    const v = new T.Vector3(...p).applyMatrix4(m);
    return [v.x, v.y, v.z];
  });
  obj.traverse((o) => { o.frustumCulled = false; });
  return { obj, pipes, rig, spinAngle: 0 };
}

/** Wheel spin and steer for the GLB rig (same role as animateWheels for the procedural car). */
export function animatePlayer(p: PlayerCar, metres: number, steer: number) {
  p.spinAngle += metres / WHEEL_RADIUS;
  Cars.applyWheelSpin(p.rig, { FL: p.spinAngle, FR: p.spinAngle, RL: p.spinAngle, RR: p.spinAngle });
  Cars.applySteering(p.rig, steer);
}
