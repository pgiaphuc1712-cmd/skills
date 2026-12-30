// HUD: DOM text/bars + canvas tachometer and minimap, plus transient toast messages.
import { WINGMEN } from '../config.js';
import { fmtTime, fmtInt } from '../util.js';

const $ = id => document.getElementById(id);
const els = {};
export function initHud() {
  ['hud', 'hMode', 'hWeather', 'hTimer', 'hScore', 'hSpeed', 'hGear', 'hCar', 'hNitro', 'hSb', 'hWing', 'hWingName', 'hDrift', 'hAngle', 'hChain', 'hTotal', 'hMult',
   'hDuel', 'hHeat', 'hGap', 'hPoints', 'hHold', 'hPointsBar', 'hMsgs', 'hRpm', 'hMini'].forEach(k => (els[k] = $(k)));
  els.rpmCtx = els.hRpm.getContext('2d');
  els.miniCtx = els.hMini.getContext('2d');
  els.msgCount = 0;
}
export function showHud(on) { els.hud.classList.toggle('hidden', !on); }
export function hudMessage(text, tone = '') {
  const d = document.createElement('div');
  d.className = 'hud-msg ' + tone;
  d.textContent = text;
  els.hMsgs.appendChild(d);
  setTimeout(() => d.remove(), 3000);
  while (els.hMsgs.children.length > 4) els.hMsgs.firstChild.remove();
}
export function setHudHeader({ modeLabel, weather, car, wing }) {
  els.hMode.textContent = modeLabel;
  els.hWeather.textContent = weather;
  els.hCar.textContent = car;
  els.hWingName.textContent = (wing ? WINGMEN[wing].label : 'WINGMAN').toUpperCase();
}
function drawRpm(rpm, redline, gearType) {
  const c = els.rpmCtx, W = 360, H = 200;
  c.clearRect(0, 0, W, H);
  const cx = W / 2, cy = H - 6, R = 170;
  const a0 = Math.PI * 1.08, a1 = Math.PI * 1.92;
  // ticks
  for (let i = 0; i <= 10; i++) {
    const a = a0 + (a1 - a0) * (i / 10);
    const r1 = R - 8, r2 = R - (i % 2 ? 16 : 24);
    c.strokeStyle = i >= 8 ? '#ff4a7a' : 'rgba(190,210,240,.45)';
    c.lineWidth = i % 2 ? 2 : 3;
    c.beginPath(); c.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); c.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); c.stroke();
  }
  // redline band
  c.strokeStyle = 'rgba(255,74,122,.55)'; c.lineWidth = 6;
  c.beginPath(); c.arc(cx, cy, R - 4, a0 + (a1 - a0) * 0.8, a1); c.stroke();
  // value arc
  const f = Math.min(1, rpm / (redline || 8000));
  const grad = c.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, '#35f0ff'); grad.addColorStop(0.7, '#ffb347'); grad.addColorStop(1, '#ff3ec8');
  c.strokeStyle = grad; c.lineWidth = 8; c.lineCap = 'round';
  c.beginPath(); c.arc(cx, cy, R - 4, a0, a0 + (a1 - a0) * f); c.stroke();
  // needle
  const na = a0 + (a1 - a0) * f;
  c.strokeStyle = '#fff'; c.lineWidth = 3;
  c.beginPath(); c.moveTo(cx + Math.cos(na) * (R - 26), cy + Math.sin(na) * (R - 26)); c.lineTo(cx + Math.cos(na) * (R - 4), cy + Math.sin(na) * (R - 4)); c.stroke();
  c.fillStyle = 'rgba(190,210,240,.9)'; c.font = '600 14px ui-monospace,Menlo,Consolas,monospace'; c.textAlign = 'center';
  c.fillText(`${fmtInt(rpm)} rpm`, cx, cy - 26);
}
function drawMini(snap, track, samples) {
  const c = els.miniCtx, W = 220, H = 220;
  c.clearRect(0, 0, W, H);
  if (!samples) return;
  const { minX, maxX, minZ, maxZ, pts } = samples;
  const sc = Math.min((W - 24) / (maxX - minX), (H - 24) / (maxZ - minZ));
  const tx = x => (x - (minX + maxX) / 2) * sc + W / 2, tz = z => (z - (minZ + maxZ) / 2) * sc + H / 2;
  // car-centred rotation for a heading-up map
  const p = snap.player || { x: 0, z: 0 };
  c.strokeStyle = 'rgba(180,200,240,.55)'; c.lineWidth = 3; c.beginPath();
  pts.forEach((q, i) => (i ? c.lineTo(tx(q[0]), tz(q[1])) : c.moveTo(tx(q[0]), tz(q[1]))));
  c.stroke();
  // shortcuts
  for (const s of snap.shortcuts || []) {
    c.fillStyle = s.kind === 'apex' ? 'rgba(255,179,71,.85)' : 'rgba(255,62,200,.8)';
    c.beginPath(); c.arc(tx(s.x), tz(s.z), 2.4, 0, Math.PI * 2); c.fill();
  }
  if (snap.rival) { c.fillStyle = '#ff4a4a'; c.beginPath(); c.arc(tx(snap.rival.x), tz(snap.rival.z), 4.5, 0, Math.PI * 2); c.fill(); }
  if (snap.wingPos && snap.wingPos.x !== undefined) { c.fillStyle = '#ff3ec8'; c.beginPath(); c.arc(tx(snap.wingPos.x), tz(snap.wingPos.z), 4, 0, Math.PI * 2); c.fill(); }
  c.fillStyle = '#35f0ff'; c.beginPath(); c.arc(tx(p.x), tz(p.z), 5.5, 0, Math.PI * 2); c.fill();
  c.strokeStyle = 'rgba(53,240,255,.7)'; c.lineWidth = 1.5; c.beginPath(); c.arc(tx(p.x), tz(p.z), 9, 0, Math.PI * 2); c.stroke();
}
let lastMsgCheck = 0;
export function updateHud(snap, { spec, mode, weather }, minimap) {
  const sp = Math.round(snap.mph);
  els.hSpeed.textContent = sp;
  els.hGear.textContent = snap.gear;
  els.hScore.textContent = fmtInt(snap.score);
  els.hTimer.textContent = snap.timeLeft !== null && snap.timeLeft !== undefined && mode !== 'duel' ? fmtTime(snap.timeLeft) : fmtTime(snap.time || 0);
  els.hNitro.style.width = (snap.nitro * 100).toFixed(1) + '%';
  els.hSb.style.width = (snap.sb * 100).toFixed(1) + '%';
  els.hWing.style.width = ((snap.wingReady ? 1 : 1 - snap.wingCooldown / (WINGMEN[snap.wingKind].cooldown)) * 100).toFixed(1) + '%';
  els.hWing.parentElement.parentElement.style.opacity = snap.wingReady ? 1 : 0.8;
  drawRpm(snap.rpm, snap.redline, spec.engine.type);
  // drift panel
  const d = snap.drift;
  els.hDrift.classList.toggle('hidden', mode === 'duel' || !(d.active || d.angle > 12));
  els.hAngle.textContent = Math.round(d.angle);
  els.hChain.textContent = fmtInt(d.chain);
  els.hTotal.textContent = fmtInt(d.total);
  els.hMult.textContent = d.mult.toFixed(1);
  // duel panel
  els.hDuel.classList.toggle('hidden', mode !== 'duel');
  if (mode === 'duel') {
    els.hHeat.textContent = 'HEAT ' + snap.heat + (snap.heat === 1 ? ' · PURSUE' : ' · LEAD');
    els.hGap.textContent = Math.round(snap.gap) + ' m';
    els.hPoints.textContent = fmtInt(snap.points);
    els.hHold.textContent = snap.passT.toFixed(1) + ' / 10 s';
    els.hPointsBar.style.width = Math.max(0, Math.min(100, snap.points / 6)).toFixed(1) + '%';
  }
  drawMini(snap, null, minimap);
  if (snap.slip) els.hWingName.textContent = 'SLIPSTREAM';
  if (snap.airborne && mode !== 'duel') { /* airborne cue */ }
}
export function updateHudHeader(extra) {
  if (extra.weather) els.hWeather.textContent = extra.weather;
}
