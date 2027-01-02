// Pure simulation for Nine Districts: Dawn Run.
// No THREE / DOM dependency so the exact same code path can be tested in Node.
// Conventions: world XZ plane. Car heading h: forward = (sin h, cos h) in (x,z).
// Car mesh is built nose-first toward +Z, so rotation.y = h.
// Screen-right (D key) when chasing = heading decreases (see game.js camera).

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// --- Route: a winding point-to-point course through 9 districts -----------
const ROUTE_RAW = [
  [-400, 320], [-280, 300], [-150, 340], [-30, 285], [70, 325],
  [185, 250], [295, 262], [365, 155], [330, 35], [352, -85],
  [230, -180], [55, -165], [-95, -235], [-225, -195], [-325, -260],
  [-285, -360], [-140, -395], [10, -415],
];
const ROUTE = ROUTE_RAW.map(([x, z]) => [x * 2.05, z * 2.05]);

export const DISTRICTS = [
  { name: 'Harbour Steps',   palette: ['#7fb5b0', '#e8dcc3', '#4f7f8c', '#d9a05b'], height: [6, 14],  roof: '#33565e' },
  { name: 'Market Row',      palette: ['#d98a4b', '#b5533c', '#e6c98a', '#8c5a3b'], height: [8, 20],  roof: '#6e3524' },
  { name: 'Palm Boulevard',  palette: ['#8fae6b', '#e4d7b8', '#5d7d4f', '#cbbd93'], height: [7, 16],  roof: '#40543a' },
  { name: 'Foundry Row',     palette: ['#9b6b52', '#71504a', '#a8845e', '#5c4a44'], height: [9, 22],  roof: '#453a36' },
  { name: 'Gallery Quarter', palette: ['#b79acb', '#e7ddda', '#7d6ba8', '#d3b8d9'], height: [10, 24], roof: '#4c4066' },
  { name: 'Campus Heights',  palette: ['#7d9fc4', '#e3ddc8', '#54749c', '#b3c4d6'], height: [10, 26], roof: '#33475e' },
  { name: 'Marina Lights',   palette: ['#4d6f9e', '#bcd0e4', '#33506e', '#86a8c8'], height: [14, 34], roof: '#263c55' },
  { name: 'Hillcrest',       palette: ['#a8b58a', '#e8ddc0', '#7d8f66', '#c9b489'], height: [5, 12],  roof: '#55663f' },
  { name: 'Studio Quarter',  palette: ['#565b66', '#d8c9a3', '#3d434e', '#a88d5f'], height: [12, 26], roof: '#2b2f36' },
];

export const CARS = [
  { id: 'aeris',  name: 'AERIS R-09',   blurb: 'Balanced track hypercar', top: 60, accel: 23, grip: 8.5, turn: 1.0,  mass: 0,        colors: ['#c22430', '#e8e6df', '#22406e', '#1c1e24'] },
  { id: 'noctis', name: 'NOCTIS G-12',  blurb: 'Front-engine GT, heavy & fast', top: 67, accel: 21, grip: 7.4, turn: 0.88, mass: 0.25, colors: ['#1d2f57', '#3d3f45', '#571d2b', '#10423c'] },
  { id: 'sola',   name: 'SOLA S-06',    blurb: 'Light open speedster, agile', top: 57, accel: 26, grip: 9.2, turn: 1.14, mass: -0.2, colors: ['#e6a817', '#b8442c', '#dfe5e8', '#2c5d8a'] },
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export function buildWorld(seed = 20270102) {
  const rand = mulberry32(seed);
  // Sample spline densely
  const samples = [];
  const per = 70;
  for (let i = 0; i < ROUTE.length - 1; i++) {
    const p0 = ROUTE[Math.max(0, i - 1)], p1 = ROUTE[i], p2 = ROUTE[i + 1], p3 = ROUTE[Math.min(ROUTE.length - 1, i + 2)];
    for (let j = 0; j < per; j++) {
      const [x, z] = catmull(p0, p1, p2, p3, j / per);
      samples.push({ x, z });
    }
  }
  samples.push({ x: ROUTE[ROUTE.length - 1][0], z: ROUTE[ROUTE.length - 1][1] });
  // cumulative length + tangents
  let len = 0;
  for (let i = 0; i < samples.length; i++) {
    if (i > 0) len += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].z - samples[i - 1].z);
    samples[i].s = len;
    const a = samples[Math.max(0, i - 1)], b = samples[Math.min(samples.length - 1, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, m = Math.hypot(dx, dz) || 1;
    samples[i].tx = dx / m; samples[i].tz = dz / m;
    samples[i].u = 0;
  }
  for (const s of samples) s.u = s.s / len;
  // speed limit profile from curvature (used by autopilot; also tunes corners)
  const stepBack = Math.max(2, Math.round(28 / (len / samples.length)));
  for (let i = 0; i < samples.length; i++) {
    const a = samples[Math.max(0, i - stepBack)], b = samples[Math.min(samples.length - 1, i + stepBack)];
    const ang = Math.abs(wrapAngle(Math.atan2(b.tx, b.tz) - Math.atan2(a.tx, a.tz)));
    samples[i].limit = clamp(47 - ang * 34, 16, 62);
  }
  for (let pass = 0; pass < 3; pass++) {
    let worst = Infinity;
    for (let i = samples.length - 1; i >= 0; i--) {
      worst = Math.min(worst + 0.35, samples[i].limit);
      samples[i].limit = Math.min(samples[i].limit, worst + 1.2);
    }
  }
  const trackLength = len;
  const at = (u) => sampleAt(samples, u);

  // Gates: centre of each district, then the finale at the Studio arch (u=1)
  const gates = DISTRICTS.map((d, i) => {
    const u = (i + 0.5) / 9;
    const p = at(u);
    return { u, x: p.x, z: p.z, tx: p.tx, tz: p.tz, district: i, finale: false };
  });
  const fp = at(1);
  gates.push({ u: 1, x: fp.x, z: fp.z, tx: fp.tx, tz: fp.tz, district: 8, finale: true });

  // Shards along the racing line
  const shards = [];
  for (let i = 0; i < 46; i++) {
    const u = 0.02 + (i / 46) * 0.96;
    const p = at(u);
    const lat = Math.sin(u * 44) * 3.2;
    shards.push({ x: p.x + p.tz * lat, z: p.z - p.tx * lat, u, taken: false, phase: rand() * 6.28 });
  }

  // Buildings: scatter along the road corridor (biased near the street)
  const buildings = [];
  let tries = 0;
  while (buildings.length < 540 && tries < 22000) {
    tries++;
    const u = rand();
    const bp = sampleAt(samples, u);
    const side = rand() < 0.5 ? -1 : 1;
    const off = 23 + Math.pow(rand(), 1.6) * 90;
    const along = (rand() - 0.5) * 38;
    const x = bp.x + bp.tz * side * off + bp.tx * along;
    const z = bp.z - bp.tx * side * off + bp.tz * along;
    const near = nearestCoarse(samples, x, z);
    if (near.dist < 20 || near.dist > 190) continue;
    let ok = true;
    for (const b of buildings) {
      const dx = b.x - x, dz = b.z - z;
      if (dx * dx + dz * dz < 18 * 18) { ok = false; break; }
    }
    if (!ok) continue;
    const di = Math.min(8, Math.floor(near.u * 9));
    const D = DISTRICTS[di];
    const w = 9 + rand() * 10, d = 9 + rand() * 10;
    const h = lerp(D.height[0], D.height[1], rand());
    const baseYaw = Math.atan2(near.tx, near.tz) + (rand() < 0.5 ? 0 : Math.PI / 2) + (rand() - 0.5) * 0.12;
    buildings.push({
      x, z, w, d, h, yaw: baseYaw, district: di,
      color: D.palette[Math.floor(rand() * D.palette.length)],
      roof: D.roof, windowsSeed: Math.floor(rand() * 1000),
    });
  }

  // Trees + lamps along the road
  const trees = [], lamps = [];
  for (let i = 3; i < samples.length - 3; i += 4) {
    const s = samples[i];
    const side = rand() < 0.5 ? -1 : 1;
    const off = 10.5 + rand() * 4;
    const x = s.x + s.tz * side * off, z = s.z - s.tx * side * off;
    if (nearestCoarse(samples, x, z).dist < 9.5) continue;
    trees.push({ x, z, s: 0.68 + rand() * 0.5, district: Math.min(8, Math.floor(s.u * 9)), palm: DISTRICTS[Math.min(8, Math.floor(s.u * 9))].name.includes('Palm') || DISTRICTS[Math.min(8, Math.floor(s.u * 9))].name.includes('Harbour') });
  }
  for (let i = 6; i < samples.length - 3; i += 9) {
    const s = samples[i];
    const side = (i % 18 === 6) ? -1 : 1;
    const off = 9.2;
    lamps.push({ x: s.x + s.tz * side * off, z: s.z - s.tx * side * off, side });
  }
  // Foundry chimneys + gallery sculptures (district dressing, also collidable circles)
  const dressing = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.district === 3 && i % 7 === 0 && nearestCoarse(samples, b.x, b.z).dist > 36) dressing.push({ x: b.x + b.w * 0.7, z: b.z, r: 1.5, kind: 'chimney', h: 10 + rand() * 5 });
    if (b.district === 4 && i % 9 === 0) dressing.push({ x: b.x - b.w * 0.7, z: b.z + 3, r: 1.6, kind: 'sculpture', h: 5 + rand() * 3 });
  }

  // Traffic: slow cars circulating the route (wrap u), lane offset right of travel
  const traffic = [];
  const trafficColors = ['#b8bcc2', '#7a8894', '#a33b32', '#3f6d8e', '#c8a24a', '#5d7a52', '#888', '#6e5a7e', '#445'];
  for (let i = 0; i < 9; i++) {
    traffic.push({ u0: (i + 0.5) / 9 + rand() * 0.03, speed: 9 + rand() * 5, lane: 3.4, color: trafficColors[i % trafficColors.length], nearCooldown: 0 });
  }

  return { samples, trackLength, gates, shards, buildings, trees, lamps, dressing, traffic, bounds: (() => { let a=1e9,b=-1e9,c=1e9,d=-1e9; for (const q of samples){a=Math.min(a,q.x);b=Math.max(b,q.x);c=Math.min(c,q.z);d=Math.max(d,q.z);} return { minX:a-130, maxX:b+130, minZ:c-130, maxZ:d+130 }; })() };
}

export function sampleAt(samples, u) {
  u = clamp(u, 0, 1);
  const total = samples[samples.length - 1].s || 1;
  const target = u * total;
  let lo = 0, hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid].s <= target) lo = mid; else hi = mid - 1;
  }
  const i = Math.min(samples.length - 2, lo);
  const a = samples[i], b = samples[i + 1];
  const segLen = (b.s - a.s) || 1;
  const t = clamp((target - a.s) / segLen, 0, 1);
  const x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t);
  let tx = lerp(a.tx, b.tx, t), tz = lerp(a.tz, b.tz, t);
  const m = Math.hypot(tx, tz) || 1; tx /= m; tz /= m;
  return { x, z, tx, tz, u, s: target };
}

function nearestCoarse(samples, x, z) {
  let best = null, bd = Infinity;
  for (let i = 0; i < samples.length; i += 6) {
    const dx = samples[i].x - x, dz = samples[i].z - z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = samples[i]; }
  }
  return { u: best.u, dist: Math.sqrt(bd), tx: best.tx, tz: best.tz, x: best.x, z: best.z };
}

// Fast nearest-sample search around a hint index (car moves continuously).
export function nearestSample(samples, x, z, hint = 0) {
  let lo = Math.max(0, hint - 40), hi = Math.min(samples.length - 1, hint + 40);
  let bi = hint, bd = Infinity;
  for (let i = lo; i <= hi; i++) {
    const dx = samples[i].x - x, dz = samples[i].z - z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; bi = i; }
  }
  if (bi === lo && lo > 0 || bi === hi && hi < samples.length - 1) {
    // refine globally (rare: teleport)
    for (let i = 0; i < samples.length; i += 3) {
      const dx = samples[i].x - x, dz = samples[i].z - z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; bi = i; }
    }
    lo = Math.max(0, bi - 6); hi = Math.min(samples.length - 1, bi + 6);
    for (let i = lo; i <= hi; i++) {
      const dx = samples[i].x - x, dz = samples[i].z - z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; bi = i; }
    }
  }
  const s = samples[bi];
  const dx = x - s.x, dz = z - s.z;
  const lateral = dx * s.tz - dz * s.tx; // + = right of travel (right = (tz,-tx))
  return { idx: bi, u: s.u, dist: Math.sqrt(bd), lateral, x: s.x, z: s.z, tx: s.tx, tz: s.tz };
}

export function trafficPos(world, tr, time) {
  let u = (tr.u0 + (tr.speed * time) / world.trackLength) % 1;
  if (u < 0) u += 1;
  const p = sampleAt(world.samples, u);
  // right of travel direction = (tz, -tx)
  return { x: p.x + p.tz * tr.lane, z: p.z - p.tx * tr.lane, tx: p.tx, tz: p.tz, u };
}

// --- Run simulation ---------------------------------------------------------
export function createRun(world, carSpec) {
  const start = sampleAt(world.samples, 0.001);
  const run = {
    world, spec: carSpec,
    x: start.x, z: start.z,
    heading: Math.atan2(start.tx, start.tz),
    vx: 0, vz: 0,
    nitro: 30, drifting: false, driftTime: 0, offroad: false,
    time: 0, timer: 75, score: 0, combo: 1, comboTimer: 0,
    gateIdx: 0, district: 0, finished: false, failed: false,
    nearMisses: 0, shardsGot: 0, topSpeed: 0, collisions: 0,
    hintIdx: 2, nearestU: 0.001, lateral: 0, speed: 0, vf: 0, vl: 0,
    boosting: false, steerVis: 0, rpm01: 0,
    events: [], collisionCooldown: 0, lastCollisionAt: -9,
  };
  // reset shard taken flags (world is shared across restarts in the renderer)
  for (const s of world.shards) s.taken = false;
  for (const t of world.traffic) t.nearCooldown = 0;
  return run;
}

export function resetRun(run) {
  const fresh = createRun(run.world, run.spec);
  Object.assign(run, fresh);
  return run;
}

function collideBuildings(run, events) {
  const R = 1.55;
  for (const b of run.world.buildings) {
    const dx = run.x - b.x, dz = run.z - b.z;
    const reach = Math.hypot(b.w, b.d) * 0.5 + R + 1;
    if (dx * dx + dz * dz > reach * reach) continue;
    const c = Math.cos(-b.yaw), s = Math.sin(-b.yaw);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const hw = b.w / 2, hd = b.d / 2;
    const cx = clamp(lx, -hw, hw), cz = clamp(lz, -hd, hd);
    let ox = lx - cx, oz = lz - cz;
    let d = Math.hypot(ox, oz);
    let nx, nz, qx, qz;
    if (d < 1e-4) {
      // car centre inside the box: exit along the shallowest face
      const ex = hw - Math.abs(lx), ez = hd - Math.abs(lz);
      if (ex < ez) { nx = Math.sign(lx) || 1; nz = 0; qx = Math.sign(lx || 1) * (hw + R); qz = lz; }
      else { nx = 0; nz = Math.sign(lz) || 1; qx = lx; qz = Math.sign(lz || 1) * (hd + R); }
    } else {
      if (d >= R) continue;
      nx = ox / d; nz = oz / d; qx = cx + nx * R; qz = cz + nz * R;
    }
    const wc = Math.cos(b.yaw), ws = Math.sin(b.yaw);
    const wnx = nx * wc - nz * ws, wnz = nx * ws + nz * wc;
    run.x = b.x + qx * wc - qz * ws;
    run.z = b.z + qx * ws + qz * wc;
    const vn = run.vx * wnx + run.vz * wnz;
    if (vn < 0) { run.vx -= vn * wnx * 1.25; run.vz -= vn * wnz * 1.25; }
    run.vx *= 0.45; run.vz *= 0.45;
    if (run.time - run.lastCollisionAt > 0.6 && Math.abs(vn) > 1.5) {
      run.lastCollisionAt = run.time; run.collisions++;
      events.push({ type: 'collision', strength: clamp(Math.abs(vn) / 18, 0.2, 1) });
    }
  }
  // dressing circles (chimneys/sculptures)
  for (const dr of run.world.dressing) {
    const dx = run.x - dr.x, dz = run.z - dr.z, rr = dr.r + R;
    const d2 = dx * dx + dz * dz;
    if (d2 < rr * rr && d2 > 1e-6) {
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
      run.x = dr.x + nx * rr; run.z = dr.z + nz * rr;
      const vn = run.vx * nx + run.vz * nz;
      if (vn < 0) { run.vx -= vn * nx * 1.2; run.vz -= vn * nz * 1.2; }
      run.vx *= 0.5; run.vz *= 0.5;
      if (run.time - run.lastCollisionAt > 0.6) { run.lastCollisionAt = run.time; run.collisions++; events.push({ type: 'collision', strength: 0.5 }); }
    }
  }
}

export function stepRun(run, input, dt) {
  const events = [];
  if (run.finished || run.failed) return events;
  const spec = run.spec, world = run.world;
  run.time += dt;
  run.timer -= dt;
  if (run.comboTimer > 0) { run.comboTimer -= dt; if (run.comboTimer <= 0) run.combo = 1; }
  if (run.timer <= 0) {
    run.timer = 0; run.failed = true;
    events.push({ type: 'timeout' });
    return events;
  }

  const fx = Math.sin(run.heading), fz = Math.cos(run.heading);
  const rx = fz, rz = -fx; // right of forward
  let vf = run.vx * fx + run.vz * fz;
  let vl = run.vx * rx + run.vz * rz;

  // steering (bicycle-ish). input.steer +1 = D / screen-right = heading decreases.
  const steerAngle = input.steer * 0.052 * (1 + spec.turn * 0.14); // radians-ish factor scaled below
  const turnBase = 0.105 * spec.turn; // rad per (m/s) scaled
  let yawRate = 0;
  const speedAbs = Math.hypot(run.vx, run.vz);
  if (Math.abs(vf) > 0.4) {
    const authority = clamp(Math.abs(vf) / 9, 0, 1) * (1 / (1 + Math.abs(vf) * 0.012));
    yawRate = -input.steer * turnBase * Math.sign(vf) * authority * (input.handbrake ? 1.65 : 1) * Math.min(Math.abs(vf), 34);
    // scale: at 25 m/s, full lock ~1.1 rad/s
    yawRate = -input.steer * Math.sign(vf) * clamp(Math.abs(vf) * 0.04, 0, 0.92) * spec.turn * (input.handbrake ? 1.45 : 1) * (1 / (1 + Math.abs(vf) * 0.007));
  }
  run.heading = wrapAngle(run.heading + yawRate * dt);
  run.steerVis = lerp(run.steerVis || 0, input.steer, clamp(dt * 10, 0, 1));

  // recompute frame after turn
  const nfx = Math.sin(run.heading), nfz = Math.cos(run.heading);
  const nrx = nfz, nrz = -nfx;
  vf = run.vx * nfx + run.vz * nfz;
  vl = run.vx * nrx + run.vz * nrz;

  // nearest road sample / offroad
  const near = nearestSample(world.samples, run.x, run.z, run.hintIdx);
  run.hintIdx = near.idx; run.nearestU = near.u; run.lateral = near.lateral;
  run.offroad = Math.abs(near.lateral) > 8.2;
  run.district = Math.min(8, Math.floor(near.u * 9));

  // engine / brake / reverse
  run.boosting = !!(input.boost && run.nitro > 1 && vf > 2);
  const topSpeed = spec.top + (run.boosting ? 17 : 0);
  const throttle = input.throttle;
  if (throttle > 0) {
    const taper = vf >= topSpeed ? 0 : clamp(1 - Math.max(0, vf) / (topSpeed * 1.15), 0.12, 1);
    vf += spec.accel * throttle * taper * dt * (run.boosting ? 1.55 : 1);
  } else if (throttle < 0) {
    if (vf > 0.8) vf -= 30 * dt;                    // brake
    else vf += 13 * throttle * dt * clamp(1 + vf / 14, 0, 1); // reverse (throttle negative)
    if (vf < -13) vf = -13;
  }
  if (run.boosting) {
    run.nitro = Math.max(0, run.nitro - 34 * dt);
    vf += 9 * dt;
  }
  // drag + rolling + offroad
  const drag = 0.16 + Math.abs(vf) * 0.0035 + (run.offroad ? 0.85 : 0);
  vf -= vf * drag * dt;
  vl -= vl * drag * 0.4 * dt;
  if (input.handbrake) vf -= vf * 0.55 * dt;

  // lateral grip (kills side velocity); drifting keeps it
  const grip = (input.handbrake || Math.abs(vl) > 9) ? 1.7 : spec.grip;
  vl *= Math.exp(-grip * dt);

  const wasDrifting = run.drifting;
  run.drifting = Math.abs(vl) > 3.6 && Math.abs(vf) > 9;
  if (run.drifting) {
    run.driftTime += dt;
    const charge = clamp(Math.abs(vl) * 1.15 * dt * 3.2, 0, 30 * dt);
    run.nitro = clamp(run.nitro + charge * 2.4, 0, 100);
    run.score += 55 * run.combo * dt * clamp(Math.abs(vl) / 6, 0.4, 2.2);
    if (!wasDrifting) events.push({ type: 'driftStart' });
  } else run.driftTime = 0;

  run.vx = nfx * vf + nrx * vl;
  run.vz = nfz * vf + nrz * vl;
  run.x += run.vx * dt;
  run.z += run.vz * dt;

  // world bounds (soft walls far from route so nobody gets lost)
  const B = world.bounds;
  if (run.x < B.minX) { run.x = B.minX; run.vx = Math.abs(run.vx) * 0.4; }
  if (run.x > B.maxX) { run.x = B.maxX; run.vx = -Math.abs(run.vx) * 0.4; }
  if (run.z < B.minZ) { run.z = B.minZ; run.vz = Math.abs(run.vz) * 0.4; }
  if (run.z > B.maxZ) { run.z = B.maxZ; run.vz = -Math.abs(run.vz) * 0.4; }

  collideBuildings(run, events);

  // traffic: collision + near miss
  for (const tr of world.traffic) {
    if (tr.nearCooldown > 0) tr.nearCooldown -= dt;
    const tp = trafficPos(world, tr, run.time);
    const dx = run.x - tp.x, dz = run.z - tp.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < 3.3 * 3.3) {
      const d = Math.sqrt(d2) || 0.01, nx = dx / d, nz = dz / d;
      run.x = tp.x + nx * 3.3; run.z = tp.z + nz * 3.3;
      const vn = run.vx * nx + run.vz * nz;
      if (vn < 0) { run.vx -= vn * nx * 1.3; run.vz -= vn * nz * 1.3; }
      run.vx *= 0.4; run.vz *= 0.4;
      if (run.time - run.lastCollisionAt > 0.6) { run.lastCollisionAt = run.time; run.collisions++; events.push({ type: 'collision', strength: clamp(Math.abs(vn) / 15, 0.3, 1) }); }
      continue;
    }
    // near miss: alongside traffic, separated laterally, moving fast
    const along = dx * tp.tx + dz * tp.tz;
    const lat = dx * tp.tz - dz * tp.tx;
    if (tr.nearCooldown <= 0 && Math.abs(along) < 4.5 && Math.abs(lat) > 2.0 && Math.abs(lat) < 5.2 && speedAbs > 20) {
      tr.nearCooldown = 6;
      run.nearMisses++;
      run.combo = clamp(run.combo + 0.5, 1, 5);
      run.comboTimer = 6;
      run.nitro = clamp(run.nitro + 14, 0, 100);
      const pts = Math.round(250 * run.combo);
      run.score += pts;
      events.push({ type: 'nearMiss', points: pts, combo: run.combo });
    }
  }

  // shards
  for (const sh of world.shards) {
    if (sh.taken) continue;
    const dx = run.x - sh.x, dz = run.z - sh.z;
    if (dx * dx + dz * dz < 2.6 * 2.6) {
      sh.taken = true; run.shardsGot++;
      run.nitro = clamp(run.nitro + 16, 0, 100);
      run.timer += 1.5;
      run.score += 100;
      events.push({ type: 'shard', x: sh.x, z: sh.z });
    }
  }

  // gates (sequential): proximity to gate centre OR crossing its u
  const g = world.gates[run.gateIdx];
  if (g) {
    const dx = run.x - g.x, dz = run.z - g.z;
    const passedProx = dx * dx + dz * dz < 12 * 12;
    const passedU = !g.finale && near.u >= g.u && Math.abs(near.lateral) < 14;
    const passedFinale = g.finale && near.u > 0.985 && Math.abs(near.lateral) < 14;
    if (passedProx || passedU || passedFinale) {
      const wasFinale = g.finale;
      run.gateIdx++;
      if (wasFinale) {
        run.finished = true;
        run.score += Math.round(run.timer * 25);
        events.push({ type: 'finish' });
      } else {
        run.timer += 28;
        run.score += 500;
        events.push({ type: 'gate', idx: run.gateIdx - 1, district: g.district });
      }
    }
  }

  run.speed = Math.hypot(run.vx, run.vz);
  run.vf = vf; run.vl = vl;
  if (run.speed > run.topSpeed) run.topSpeed = run.speed;
  run.rpm01 = clamp(Math.abs(vf) / (spec.top * 1.05), 0, 1);
  for (const e of events) run.events.push(e);
  return events;
}

export function resetToRoad(run) {
  const near = nearestSample(run.world.samples, run.x, run.z, run.hintIdx);
  const s = run.world.samples[near.idx];
  run.x = s.x; run.z = s.z;
  run.heading = Math.atan2(s.tx, s.tz);
  run.vx = 0; run.vz = 0; run.hintIdx = near.idx;
  run.time += 0; // no time penalty beyond lost momentum
}

// --- Autopilot (used by tests / attract mode) -------------------------------
export function autopilotInput(run) {
  const world = run.world;
  const speed = run.speed;
  // stuck recovery: reverse out while steering toward the road centre
  if (speed < 2.5 && run.time > 2) {
    run._stuckT = (run._stuckT || 0) + 1 / 60;
  } else run._stuckT = 0;
  const lookDist = 16 + speed * 1.15;
  const targetU = clamp(run.nearestU + lookDist / world.trackLength, 0, 1);
  const tp = sampleAt(world.samples, targetU);
  const desired = Math.atan2(tp.x - run.x, tp.z - run.z);
  const diff = wrapAngle(desired - run.heading);
  // minimum speed limit within braking zone ahead
  let targetSpeed = 62;
  const brakeZone = clamp(30 + speed * speed * 0.055, 40, 150);
  const steps = Math.min(40, Math.ceil(brakeZone / 6));
  for (let i = 1; i <= steps; i++) {
    const u = clamp(run.nearestU + (i * 6) / world.trackLength, 0, 1);
    const smp = sampleAt(world.samples, u);
    const idx = Math.round(u * (world.samples.length - 1));
    targetSpeed = Math.min(targetSpeed, (world.samples[idx]?.limit ?? 40) + (i * 6) * 0.06);
  }
  targetSpeed += 4; // be brave
  let throttle = 1, handbrake = false;
  if (speed > targetSpeed + 2) throttle = speed > targetSpeed + 12 ? -0.5 : 0.1;
  const aheadU = clamp(run.nearestU + 45 / world.trackLength, 0, 1);
  const ap = sampleAt(world.samples, aheadU);
  const curvature = Math.abs(wrapAngle(Math.atan2(ap.tx, ap.tz) - Math.atan2(tp.tx, tp.tz)));
  if (curvature > 0.3 && speed > 24) { handbrake = true; throttle = Math.max(throttle, 0.3); }
  let steer = clamp(-diff * 2.2, -1, 1);
  if (Math.abs(run.lateral) > 8) {
    const d2 = Math.atan2(tp.x - run.x, tp.z - run.z);
    steer = clamp(-wrapAngle(d2 - run.heading) * 2.2, -1, 1);
    throttle = clamp(throttle, 0.35, 1);
  }
  if (run._stuckT > 0.8) {
    // reverse and steer so the nose swings back toward the road
    return { throttle: -1, steer: clamp(-steer, -1, 1), handbrake: false, boost: false };
  }
  const boost = run.nitro > 45 && curvature < 0.08 && speed > 18 && Math.abs(run.lateral) < 5 && targetSpeed > 40;
  return { throttle, steer, handbrake, boost };
}
