// ai/spline.ts — Track representation as Catmull-Rom spline resampled every 0.5 m.
// One query answers: lap distance, lateral offset, curvature, tangent.
// Pure: no imports.

export interface Vec2 { x: number; y: number; }

export interface SplinePoint {
  /** Arc length along spline from start (m). */
  s: number;
  /** Position in world space. */
  p: Vec2;
  /** Unit tangent (forward direction). */
  t: Vec2;
  /** Unit normal (left of travel). */
  n: Vec2;
  /** Curvature (1/m). Signed: + is left turn, − is right turn. */
  k: number;
}

export interface TrackSpline {
  /** Resampled points every 0.5 m (or finer near high curvature). */
  points: SplinePoint[];
  /** Total length (m). */
  length: number;
  /** Is the track closed (lap)? */
  closed: boolean;
}

/**
 * Build a track spline from control points.
 * @param controlPoints Catmull-Rom control points (world coords, x/z or x/y).
 * @param closed Whether the track loops (circuit / canyon duel).
 * @param step Resample step (m). Default 0.5 m.
 */
export function buildTrackSpline(controlPoints: Vec2[], closed: boolean, step = 0.5): TrackSpline {
  if (controlPoints.length < 2) throw new Error("Need >= 2 control points");
  // Catmull-Rom interpolation (uniform parameterization)
  const raw: Vec2[] = [];
  const n = controlPoints.length;
  const segments = closed ? n : n - 1;
  for (let seg = 0; seg < segments; seg++) {
    const p0 = controlPoints[(seg - 1 + n) % n];
    const p1 = controlPoints[seg % n];
    const p2 = controlPoints[(seg + 1) % n];
    const p3 = controlPoints[(seg + 2) % n];
    // Sample segment at fine resolution then decimate
    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const samples = Math.max(8, Math.ceil(segLen / (step * 0.25)));
    for (let i = 0; i < samples; i++) {
      const u = i / samples;
      raw.push(catmullRom(p0, p1, p2, p3, u));
    }
  }
  if (!closed) raw.push(controlPoints[n - 1]);

  // Arc-length parameterize by walking raw points
  const arc: number[] = [0];
  for (let i = 1; i < raw.length; i++) {
    arc.push(arc[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y));
  }
  const totalLength = arc[arc.length - 1] + (closed ? Math.hypot(raw[0].x - raw[raw.length - 1].x, raw[0].y - raw[raw.length - 1].y) : 0);

  // Resample at fixed step
  const points: SplinePoint[] = [];
  let cursor = 0;
  for (let s = 0; s <= totalLength; s += step) {
    const p = sampleArc(raw, arc, s, closed);
    const t = tangentAt(raw, arc, s, closed);
    const nrm: Vec2 = { x: -t.y, y: t.x };
    // Curvature: difference of tangent / ds
    const tNext = tangentAt(raw, arc, s + step * 0.5, closed);
    const dTheta = Math.atan2(tNext.y, tNext.x) - Math.atan2(t.y, t.x);
    const k = (dTheta + (dTheta > Math.PI ? -2 * Math.PI : dTheta < -Math.PI ? 2 * Math.PI : 0)) / (step * 0.5);
    points.push({ s, p, t, n: nrm, k });
    cursor = s;
  }

  return { points, length: totalLength, closed };
}

/** Sample world position at arc length s. */
export function sampleArc(raw: Vec2[], arc: number[], s: number, closed: boolean): Vec2 {
  const total = arc[arc.length - 1] + (closed ? Math.hypot(raw[0].x - raw[raw.length - 1].x, raw[0].y - raw[raw.length - 1].y) : 0);
  let ss = s % total;
  if (ss < 0) ss += total;
  // Binary search for segment
  let lo = 0, hi = arc.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (arc[mid] <= ss) lo = mid; else hi = mid;
  }
  const t = (ss - arc[lo]) / Math.max(1e-6, arc[hi] - arc[lo]);
  return {
    x: raw[lo].x + (raw[hi].x - raw[lo].x) * t,
    y: raw[lo].y + (raw[hi].y - raw[lo].y) * t,
  };
}

/** Tangent at arc length s (finite difference). */
export function tangentAt(raw: Vec2[], arc: number[], s: number, closed: boolean): Vec2 {
  const eps = 0.05;
  const a = sampleArc(raw, arc, s - eps, closed);
  const b = sampleArc(raw, arc, s + eps, closed);
  const dx = b.x - a.x, dy = b.y - a.y;
  const m = Math.hypot(dx, dy) || 1;
  return { x: dx / m, y: dy / m };
}

/** Find the closest point on spline to world point p. Returns {s, lateralOffset, point}. */
export function queryClosest(spline: TrackSpline, p: Vec2): { s: number; lateral: number; point: Vec2 } {
  let bestS = 0, bestDist = Infinity, bestPoint: Vec2 = spline.points[0].p;
  let bestIdx = 0;
  for (let i = 0; i < spline.points.length; i++) {
    const sp = spline.points[i];
    const dx = p.x - sp.p.x, dy = p.y - sp.p.y;
    const d = dx * dx + dy * dy;
    if (d < bestDist) { bestDist = d; bestS = sp.s; bestPoint = sp.p; bestIdx = i; }
  }
  // Lateral offset is signed dot product with normal at closest point
  const sp = spline.points[bestIdx];
  const dx = p.x - sp.p.x, dy = p.y - sp.p.y;
  const lateral = dx * sp.n.x + dy * sp.n.y;
  return { s: bestS, lateral, point: bestPoint };
}

/** Sample point + tangent at arc length s (interpolated from resampled points). */
export function sampleAtS(spline: TrackSpline, s: number): SplinePoint {
  const n = spline.points.length;
  let ss = s % spline.length;
  if (ss < 0) ss += spline.length;
  let idx = Math.floor(ss / 0.5);
  if (idx >= n - 1) idx = n - 2;
  const a = spline.points[idx];
  const b = spline.points[idx + 1];
  const t = (ss - a.s) / Math.max(1e-6, b.s - a.s);
  return {
    s: ss,
    p: { x: a.p.x + (b.p.x - a.p.x) * t, y: a.p.y + (b.p.y - a.p.y) * t },
    t: { x: a.t.x + (b.t.x - a.t.x) * t, y: a.t.y + (b.t.y - a.t.y) * t },
    n: { x: a.n.x + (b.n.x - a.n.x) * t, y: a.n.y + (b.n.y - a.n.y) * t },
    k: a.k + (b.k - a.k) * t,
  };
}

function catmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, u: number): Vec2 {
  const u2 = u * u, u3 = u2 * u;
  const x = 0.5 * (
    (2 * p1.x) +
    (-p0.x + p2.x) * u +
    (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u2 +
    (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u3
  );
  const y = 0.5 * (
    (2 * p1.y) +
    (-p0.y + p2.y) * u +
    (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u2 +
    (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u3
  );
  return { x, y };
}
