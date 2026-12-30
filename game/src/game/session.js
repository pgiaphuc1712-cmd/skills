import * as THREE from 'three';
import { createState, advance, CLASS_TUNING, mps2mph, NITRO_SECONDS } from '../vehicle/physics.js';
import { WINGMEN, MODES } from '../config.js';
import { CANYON } from '../world/track.js';
import { canyonHeight } from '../world/terrain.js';
import { breakRail } from '../world/build.js';
import { clamp, mulberry32 } from '../util.js';

const RIVAL_MAX = 44;   // m/s (~98 mph) rival cap on straights

// Game session: owns player car physics, the active mode rules, scoring, wingman and win/lose logic.
export class Session {
  constructor({ mode, spec, wingman, world, sounds, smoke, onEvent }) {
    this.mode = mode; this.spec = spec; this.wingType = wingman; this.w = world; this.sounds = sounds; this.smoke = smoke;
    this.emit = onEvent || (() => {});
    this.tune = CLASS_TUNING[spec.cls];
    this.t = 0; this.events = [];
    this.stats = { topMph: 0, distance: 0, passes: 0, falls: 0, rails: 0, maxDrift: 0, driftBanked: 0, nearMiss: 0 };
    this.score = 0;
    this.drift = { chain: 0, total: 0, active: false, idle: 0, lastAngle: 0, mult: 1 };
    this.sb = 1;          // speedbreaker charge 0..1
    this.wing = { cooldown: 0, ready: true, active: 0, kind: wingman, pos: null, target: null, hitFlash: 0 };
    this.shortcuts = [];
    this.result = null;
    this.rng = mulberry32(1234);
    this.last = { nearMiss: new Map() };
    if (mode === 'duel') this.initDuel(); else this.initFree();
    this.wingPos = { s: 0, lat: 0, v: 0, x: 0, z: 0, heading: 0 };
  }
  // ----- setup
  initFree() {
    const tr = this.w.track;
    const p = tr.pointAt(0); const t = tr.tangentAt(0);
    this.p = createState(p.x, p.z, Math.atan2(t.z, t.x));
    this.p.vx = 0;
    this.player = { s: 0, lat: 0 };
    this.timeLimit = this.mode === 'drift' ? 120 : 150;
    this.buildShortcuts();
  }
  initDuel() {
    const tr = this.w.track;
    const p = tr.pointAt(0); const t = tr.tangentAt(0);
    this.p = createState(p.x, p.z, Math.atan2(t.z, t.x));
    this.p.y = this.w.groundAt(p.x, p.z) + 0.1;
    this.heat = 1; this.heatT = 0; this.heatLen = 80;
    this.points = 0;
    this.pass = { t: 0 };
    this.rival = { s: 30, v: 20, lat: -2.5, targetGap: 34, slowT: 0, x: 0, z: 0, heading: 0 };
    this.timeLimit = 2 * this.heatLen + 40;
    this.buildShortcuts();
  }
  buildShortcuts() {
    const tr = this.w.track; const L = tr.length;
    if (this.mode === 'duel') {
      // apex markers: points of high curvature on the canyon road
      for (let s = 60; s < L - 60; s += 90) {
        const a = tr.tangentAt(s - 12), b = tr.tangentAt(s + 12);
        const curv = Math.acos(clamp(a.x * b.x + a.z * b.z, -1, 1));
        if (curv > 0.05) { const p = tr.pointAt(s); this.shortcuts.push({ x: p.x, z: p.z, s, kind: 'apex' }); }
      }
      return;
    }
    for (let s = 150; s < L; s += 210) {
      const sign = this.rng() < 0.5 ? -1 : 1;
      const p = tr.pointAt(s), r = tr.rightAt(s);
      this.shortcuts.push({ x: p.x + r.x * 46 * sign, z: p.z + r.z * 46 * sign, s, kind: 'alley' });
    }
  }
  // ----- helpers
  playerTrack() { const tr = this.w.track; const n = tr.nearest(this.p.x, this.p.z); return n; }
  rivalPose() {
    const tr = this.w.track;
    const p = tr.pointAt(this.rival.s); const r = tr.rightAt(this.rival.s);
    const t = tr.tangentAt(this.rival.s);
    return { x: p.x + r.x * this.rival.lat, z: p.z + r.z * this.rival.lat, heading: Math.atan2(t.x, t.z), y: this.w.groundAt(p.x, p.z) + 0.05 };
  }
  // ----- per-frame update. Returns HUD snapshot.
  update(dt, input, timeScale = 1) {
    this.events.length = 0;
    this.t += dt;
    const tr = this.w.track;
    const sbActive = input.speedbreaker && this.sb > 0.02;
    if (sbActive) this.sb = Math.max(0, this.sb - dt / 4.0); else this.sb = Math.min(1, this.sb + dt / 9.0);
    const nitroOn = input.nitro && this.p.nitroLeft > 0;
    if (nitroOn && !this._nitroPrev) this.events.push({ type: 'nitro' });
    this._nitroPrev = nitroOn;
    // wingman drafter gives slipstream
    this.p.dragMul = this.wing.slipActive ? 0.62 : 1;
    this.p.powerMul = this.wing.slipActive ? 1.04 : 1;
    // throttle assist: when drifting, keep a steady throttle the player holds
    const prevBoost = this.p.boost;
    const inp = { throttle: input.throttle, brake: input.brake, steer: input.steer, handbrake: input.handbrake, nitro: nitroOn, speedbreaker: sbActive, drift: input.drift };
    const beforeX = this.p.x, beforeZ = this.p.z;
    advance(this.p, this.spec, inp, dt, this.tune);
    const moved = Math.hypot(this.p.x - beforeX, this.p.z - beforeZ);
    this.stats.distance += moved;
    const mph = mps2mph(this.p.vx);
    this.stats.topMph = Math.max(this.stats.topMph, mph);
    if (this.p.boost > 0.5 && prevBoost <= 0.5 && this.spec.engine.type === 'turbo') this.events.push({ type: 'bov' });
    if (input.throttle < 0.05 && prevBoost > 0.6) this.events.push({ type: 'bov' });
    if (this.p.shift > 0.31 && !this._shifting) { this.events.push({ type: 'shift' }); }
    this._shifting = this.p.shift > 0;
    // ground / airborne
    const nTr = tr.nearest(this.p.x, this.p.z);
    const ground = this.w.groundAt(this.p.x, this.p.z);
    if (this.p.y === undefined) this.p.y = ground;
    if (this.p.y > ground + 0.02 || this.p.vyAir) {
      this.p.vyAir = (this.p.vyAir || 0) - 9.81 * dt;
      this.p.y += this.p.vyAir * dt;
      if (this.p.y <= ground) { this.p.y = ground; if (this.p.vyAir < -6) this.events.push({ type: 'crash' }); this.p.vyAir = 0; }
    } else this.p.y = ground;
    this.p.airborne = this.p.y > ground + 0.1;
    // canyon-specific rules
    if (this.mode === 'duel') this.updateDuelCar(dt, nTr);
    else this.updateFreeCar(dt, nTr);
    // wingman
    this.updateWingman(dt, input, nTr);
    // drift scoring
    this.updateDrift(dt, mph);
    // free / drift timers
    this.timeLeft = Math.max(0, this.timeLimit - this.t);
    if (this.mode !== 'duel' && this.timeLeft <= 0 && !this.result) this.finish(this.mode === 'drift' ? 'Session complete' : 'Run complete');
    if (this.mode === 'duel') this.updateDuelRules(dt);
    // notify
    for (const e of this.events) this.emit(e);
    return this.hud(mph);
  }
  updateFreeCar(dt, nTr) {
    // score: distance and clean passes
    this.score = Math.floor(this.stats.distance / 10 + this.stats.topMph * 2 + this.stats.nearMiss * 40);
    // traffic near-miss scoring
    const near = this.w.trafficNearby ? this.w.trafficNearby(this.p.x, this.p.z, 4.2) : [];
    for (const c of near) {
      const id = c.idx;
      const last = this.last.nearMiss.get(id) ?? -10;
      if (this.t - last > 2.0) { this.stats.nearMiss++; this.last.nearMiss.set(id, this.t); this.events.push({ type: 'nearmiss' }); }
    }
    // traffic collisions: simple shove
    if (this.w.trafficHit && this.w.trafficHit(this.p.x, this.p.z, 2.1)) {
      this.p.vx *= 0.92; this.p.vy *= 0.8; this.events.push({ type: 'crash' });
    }
  }
  updateDuelCar(dt, nTr) {
    // guardrails: lateral beyond the cliff rail breaks it (speed loss + push toward the drop)
    const lat = nTr.lat;
    this.player = { s: nTr.s, lat };
    const railSide = CANYON.cliffU + 0.85;
    if (lat > railSide - 0.1 && this.w.decor) {
      const idx = Math.floor(nTr.s / 5);
      const seg = this.w.decor.segs[idx];
      if (seg && seg.alive) {
        breakRail(this.w.decor, idx);
        this.stats.rails++;
        this.p.vx *= 0.82; this.p.vy -= 4.2;
        this.events.push({ type: 'rail' });
      }
    }
    // falling off the cliff: player under the road by >25 m and beyond the cliff
    if (lat > CANYON.cliffU + 1.5 && this.p.y < this.w.roadYAt(this.p.x) - 18) {
      this.finish('Fell off the canyon edge', false, 'fall');
    }
  }
  updateFreeCar2() {}
  // Duel: heats, rival behaviour, pass-and-hold win condition
  updateDuelRules(dt) {
    if (this.result) return;
    const tr = this.w.track;
    // rival AI: follow a target gap behind/ahead the player with curvature-limited speed
    const r = this.rival;
    const ps = this.player.s;
    const gapTarget = this.heat === 1 ? r.targetGap : 18;
    const cur = (this.heat === 1 ? r.s - ps : ps - r.s);   // + when rival is ahead in heat1; + when player is ahead in heat2
    const curv = this.curvatureAt(r.s);
    const vCorner = Math.sqrt(12.5 / Math.max(curv, 0.0006));
    let vTarget = Math.min(RIVAL_MAX, vCorner, Math.max(8, this.p.vx + 0.35 * (cur - gapTarget)));
    if (r.slowT > 0) { vTarget *= 0.35; r.slowT -= dt; }
    r.v += (vTarget - r.v) * Math.min(1, dt * 1.6);
    r.s = Math.min(tr.length - 1, r.s + r.v * dt);
    r.lat += (-2.5 - r.lat) * Math.min(1, dt * 1.4);
    // heat clock
    this.heatT += dt;
    // score bookkeeping
    const gap = this.heat === 1 ? (r.s - this.player.s) : (this.player.s - r.s);
    if (this.heat === 1) {
      const g = clamp(gap, 0, 220);
      this.points += (g / 10) * dt * (this.p.vx > 1 ? 1 : 0);
    } else {
      this.points -= clamp(gap, 0, 220) / 10 * dt;
    }
    // pass-and-hold: heat 1 -> player ahead for 10 s wins; heat 2 -> rival ahead for 10 s wins
    const ahead = this.heat === 1 ? (this.player.s > r.s + 2) : (r.s > this.player.s + 2);
    if (ahead) this.pass.t += dt; else this.pass.t = Math.max(0, this.pass.t - dt * 2);
    if (this.heat === 1 && ahead && this.pass.t === dt) { this.stats.passes++; this.events.push({ type: 'pass' }); }
    if (this.pass.t >= 10) {
      if (this.heat === 1) this.finish('Passed and held the lead for 10 s', true, 'instant');
      else this.finish('Rival passed and held for 10 s', false, 'instant');
      return;
    }
    if (this.heat === 2 && this.points <= 0) { this.finish('Points drained to zero', false, 'drain'); return; }
    if (this.heatT >= this.heatLen) {
      if (this.heat === 1) {
        this.heat = 2; this.heatT = 0; this.pass.t = 0;
        // swap roles: player takes the lead (rival starts behind)
        this.events.push({ type: 'heat2' });
        this.rival.s = Math.max(0, this.player.s - 22);
        this.rival.v = Math.max(15, this.p.vx);
      } else {
        this.finish(this.points > 0 ? 'Survived heat 2 with points' : 'Points drained', this.points > 0, 'timeout');
      }
    }
  }
  curvatureAt(s) {
    const tr = this.w.track;
    const a = tr.tangentAt(s - 10), b = tr.tangentAt(s + 10);
    return Math.acos(clamp(a.x * b.x + a.z * b.z, -1, 1)) / 20;
  }
  updateDrift(dt, mph) {
    const d = this.drift;
    if (this.p.drifting && mph > 15 && (this.mode === 'drift' || this.mode === 'free')) {
      const angle = Math.abs(this.p.slipAngle) * 57.2958;
      this.stats.maxDrift = Math.max(this.stats.maxDrift, angle);
      const nearest = this.w.trafficNearest ? this.w.trafficNearest(this.p.x, this.p.z) : 99;
      const prox = 1 + 2 * clamp((12 - nearest) / 9, 0, 1);
      d.mult = prox;
      const pts = mph * angle * prox * dt * 0.05;
      d.chain += pts;
      d.active = true; d.idle = 0;
      d.lastAngle = angle;
    } else {
      d.idle += dt;
      if (d.active && d.idle > 0.9) { d.total += d.chain; this.events.push({ type: 'bank', amount: Math.round(d.chain) }); d.chain = 0; d.active = false; }
    }
    if (this.mode === 'drift') this.score = Math.floor(d.total + d.chain);
  }
  // Wingman: formation follow, blocker ram, drafter wake, scout reveal
  updateWingman(dt, input, nTr) {
    const w = this.wing, tr = this.w.track;
    w.cooldown = Math.max(0, w.cooldown - dt);
    w.ready = w.cooldown <= 0;
    if (w.active > 0) w.active -= dt;
    if (w.hitFlash > 0) w.hitFlash -= dt;
    if (input.tapWing && w.ready && !this.result) this.activateWing();
    const info = WINGMEN[w.kind];
    const wp = this.wingPos;
    let targetS = nTr.s - 18, targetLat = -3.2;
    if (w.kind === 'drafter' && w.active > 0) { targetS = nTr.s + 13; targetLat = 0; }
    if (w.kind === 'scout' && w.active > 0) { targetS = nTr.s + 120; targetLat = 0; }
    if (w.kind === 'blocker' && w.active > 0 && w.target) {
      const tg = w.target();
      if (tg) { targetS = tg.s; targetLat = tg.lat; const dist = Math.abs(tg.s - wp.s) + Math.abs(tg.lat - wp.lat);
        if (dist < 4.6 && !w.hit) { w.hit = true; this.onBlockerHit(tg); } }
    }
    const k = Math.min(1, dt * 2.5);
    if (w.kind !== 'blocker' || w.active <= 0) w.hit = false;
    wp.s += (targetS - wp.s) * k * 0.9;
    wp.lat += (targetLat - wp.lat) * k;
    wp.v = (w.kind === 'drafter' && w.active > 0) ? this.p.vx : this.p.vx * 0.98;
    const p = tr.pointAt(wp.s), r = tr.rightAt(wp.s), t = tr.tangentAt(wp.s);
    wp.x = p.x + r.x * wp.lat; wp.z = p.z + r.z * wp.lat;
    wp.heading = Math.atan2(t.x, t.z);
    // drafter wake: slipstream when the player is directly behind the wingman
    w.slipActive = false;
    if (w.kind === 'drafter' && w.active > 0) {
      const gap = wp.s - nTr.s;
      if (gap > 3 && gap < 22) w.slipActive = true;
      if (this.smoke && this.smoke.emit && Math.random() < 0.6) {
        const Vector3 = THREE.Vector3;
        this.smoke.emit(new Vector3(wp.x - Math.sin(wp.heading) * 2.6, 0.5, wp.z - Math.cos(wp.heading) * 2.6), new Vector3(-Math.sin(wp.heading) * 2, 0.6, -Math.cos(wp.heading) * 2), 1.6, 0.16, 1.0);
      }
    }
    if (w.kind === 'scout' && w.active > 0) this.scoutMarks = this.shortcuts.filter(s => Math.abs(s.s - nTr.s) < 220 && s.s > nTr.s - 10).slice(0, 4);
    else this.scoutMarks = [];
  }
  activateWing() {
    const w = this.wing, info = WINGMEN[w.kind];
    w.cooldown = info.cooldown;
    if (w.kind === 'blocker') {
      const cands = this.blockerCandidates();
      if (!cands.length) { w.cooldown = 3; return; }
      w.target = () => cands[0].get();
      w.active = 4; w.hit = false;
      this.events.push({ type: 'wing', kind: 'blocker' });
    } else if (w.kind === 'drafter') { w.active = 6; this.events.push({ type: 'wing', kind: 'drafter' }); }
    else { w.active = 8; this.events.push({ type: 'wing', kind: 'scout' }); }
  }
  blockerCandidates() {
    const out = [];
    if (this.mode === 'duel') out.push({ get: () => ({ s: this.rival.s, lat: this.rival.lat, car: this.rival }), dist: 0 });
    else {
      const near = this.w.trafficAhead ? this.w.trafficAhead(this.p.x, this.p.z, 160) : [];
      near.slice(0, 1).forEach(c => out.push({ get: () => ({ s: c.s, lat: c.lane, car: c }), dist: 0 }));
    }
    return out;
  }
  onBlockerHit(tg) {
    tg.car.slowT = 2.2;
    if (tg.car.v !== undefined) tg.car.v *= 0.35;
    this.wing.hitFlash = 0.6;
    this.events.push({ type: 'ram' });
  }
  // ----- duel result / free result
  finish(reason, win = null, cause = '') {
    if (this.result) return;
    if (this.mode === 'duel') {
      const won = win === null ? this.points > 0 : win;
      this.result = { mode: 'duel', won, reason, score: Math.round(this.points), heat: this.heat, stats: { ...this.stats }, time: this.t };
    } else {
      this.result = { mode: this.mode, won: true, reason, score: this.score, stats: { ...this.stats }, time: this.t, drift: this.drift.total };
    }
    if (cause === 'fall') this.stats.falls++;
    this.events.push({ type: 'end', won: this.result.won });
    this.emit({ type: 'end', won: this.result.won });
  }
  activateWingPress() { this.activateWing(); }
  hud(mph) {
    const p = this.p;
    const nearest = this.w.trafficNearest ? this.w.trafficNearest(p.x, p.z) : 99;
    return {
      mph, rpm: p.rpm, redline: this.spec.engine.redline, gear: this.spec.engine.type === 'ev' ? 'D' : p.gear,
      nitro: p.nitroLeft / NITRO_SECONDS, sb: this.sb, sbActive: p.speedbreaker > 0,
      wingReady: this.wing.ready, wingCooldown: this.wing.cooldown, wingActive: this.wing.active, wingKind: this.wing.kind,
      drift: { angle: Math.abs(p.slipAngle) * 57.3, chain: this.drift.chain, total: this.drift.total, active: this.drift.active, mult: this.drift.mult },
      score: this.score, mode: this.mode, time: this.t, timeLeft: this.timeLeft ?? null, distance: this.stats.distance,
      heat: this.heat, heatT: this.heatT, points: this.points, gap: this.mode === 'duel' ? (this.heat === 1 ? this.rival.s - this.player.s : this.player.s - this.rival.s) : 0,
      passT: this.pass ? this.pass.t : 0, wingPos: this.wingPos, rival: this.mode === 'duel' ? this.rivalPose() : null,
      shortcuts: this.shortcuts, scoutMarks: this.scoutMarks || [], slip: this.wing.slipActive,
      slipGap: this.wingPos.s - this.player.s, traffic: nearest, result: this.result, falls: this.stats.falls,
      airborne: p.airborne, gripLoss: p.gripLoss || 0, wet: this.w.wet || 0,
    };
  }
}
