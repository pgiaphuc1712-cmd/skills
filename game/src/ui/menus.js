// Menu controller: builds car/mode/wingman cards from config and routes screen transitions.
import { CARS, MODES, WINGMEN, QUALITY, TIMES, WEATHER } from '../config.js';
import { CLASS_TUNING } from '../vehicle/physics.js';

const $ = id => document.getElementById(id);
export const PAINTS = ['#0b1f3a', '#e8dcc2', '#7a0f1c', '#d9a441', '#1fa7a0', '#ff6a1a', '#2c4f8a', '#2f7a3d', '#c0622b', '#8b8f98', '#1b1f2a', '#f2f4f8'];

export function showScreen(id) {
  document.querySelectorAll('#menu .screen').forEach(s => s.classList.toggle('active', s.id === id));
  const first = document.querySelector('#' + id + ' .btn, #' + id + ' .card, #' + id + ' .car-card');
  if (first && first.focus) setTimeout(() => first.focus({ preventScroll: true }), 30);
}

// Simple 0..1 normalised stats for display bars
export function carStats(spec) {
  const tune = CLASS_TUNING[spec.cls];
  const power = Math.min(1, spec.engine.peakTorque / 1150);
  const grip = Math.min(1, tune.mu / 1.25);
  const light = 1 - Math.min(1, (spec.mass - 1000) / 1450);
  const top = Math.min(1, tune.topMps / 110);
  return { power, grip, light, top };
}

export function buildMenus(callbacks) {
  // ----- mode & wingman cards
  const modeCards = $('modeCards');
  let mode = 'free', wing = 'blocker', carIdx = 0, cls = 'all';
  const renderModes = () => {
    modeCards.innerHTML = '';
    for (const [key, m] of Object.entries(MODES)) {
      const el = document.createElement('div');
      el.className = 'card' + (key === mode ? ' sel' : '');
      el.tabIndex = 0;
      el.innerHTML = `<div class="tag">${key === 'free' ? 'TIMED RUN' : key === 'drift' ? 'SCORE ATTACK' : 'TWO-HEAT PURSUIT'}</div><h3>${m.label}</h3><p>${m.desc}</p>`;
      el.onclick = () => { mode = key; renderModes(); renderInfo(); callbacks.onMode?.(mode); };
      el.onkeydown = e => { if (e.key === 'Enter') el.click(); };
      modeCards.appendChild(el);
    }
  };
  const wingCards = $('wingCards');
  const renderWing = () => {
    wingCards.innerHTML = '';
    for (const [key, w] of Object.entries(WINGMEN)) {
      const el = document.createElement('div');
      el.className = 'card' + (key === wing ? ' sel' : '');
      el.tabIndex = 0;
      el.innerHTML = `<div class="tag">COOLDOWN ${w.cooldown}s</div><h3>${w.label}</h3><p>${w.desc}</p>`;
      el.onclick = () => { wing = key; renderWing(); renderInfo(); callbacks.onWing?.(wing); };
      el.onkeydown = e => { if (e.key === 'Enter') el.click(); };
      wingCards.appendChild(el);
    }
  };
  const renderInfo = () => { $('modeInfo').textContent = `${MODES[mode].label} · Wingman: ${WINGMEN[wing].label} — ${WINGMEN[wing].desc}`; };

  // ----- car grid
  const grid = $('carGrid');
  const renderCars = () => {
    grid.innerHTML = '';
    CARS.forEach((c, i) => {
      if (cls !== 'all' && c.cls !== cls) return;
      const st = carStats(c);
      const el = document.createElement('div');
      el.className = 'car-card' + (i === carIdx ? ' sel' : '');
      el.tabIndex = 0;
      el.innerHTML = `<span class="cls ${c.cls}">${CLASS_TUNING[c.cls].label}</span><h4>${c.name}</h4>
        <div class="muted" style="font-size:12px">${c.engine.cyl ? c.engine.cyl + '-cyl ' : ''}${c.engine.type === 'ev' ? 'electric' : c.engine.type === 'na' ? 'NA' : c.engine.type === 'turbo' ? 'turbo' : 'supercharged'} · ${c.mass} kg</div>
        <div class="stat">Power<i><b style="width:${st.power * 100}%"></b></i></div>
        <div class="stat">Grip<i><b style="width:${st.grip * 100}%"></b></i></div>
        <div class="stat">Light<i><b style="width:${st.light * 100}%"></b></i></div>
        <div class="stat">Top<i><b style="width:${st.top * 100}%"></b></i></div>`;
      el.onclick = () => { carIdx = i; renderCars(); renderCarInfo(); callbacks.onCar?.(i); };
      el.onkeydown = e => { if (e.key === 'Enter') el.click(); };
      grid.appendChild(el);
    });
  };
  const renderCarInfo = () => { const c = CARS[carIdx]; $('carInfo').innerHTML = `<b>${c.name}</b> · ${c.blurb}`; };
  document.querySelectorAll('#classTabs .tab').forEach(t => t.onclick = () => {
    cls = t.dataset.cls;
    document.querySelectorAll('#classTabs .tab').forEach(x => x.classList.toggle('active', x === t));
    renderCars();
  });
  $('btnToGarage').onclick = () => callbacks.onGarage?.();

  // ----- garage panel
  const sw = $('swatches');
  PAINTS.forEach(p => {
    const b = document.createElement('div');
    b.className = 'swatch'; b.style.background = p; b.title = p;
    b.onclick = () => { [...sw.children].forEach(x => x.classList.toggle('on', x === b)); callbacks.onPaint?.(p); };
    sw.appendChild(b);
  });
  sw.firstChild.classList.add('on');
  const segWire = (id, cb) => {
    const seg = $(id);
    [...seg.children].forEach(b => b.onclick = () => { [...seg.children].forEach(x => x.classList.toggle('on', x === b)); cb(b.dataset.v); });
  };
  segWire('rimSeg', v => callbacks.onRim?.(v));
  segWire('lightSeg', v => { $('gLight').textContent = { studio: 'Studio', showroom: 'Showroom', neon: 'Neon night' }[v]; callbacks.onShowLight?.(v); });
  segWire('camSeg', v => callbacks.onCamPreset?.(v));
  $('btnStart').onclick = () => callbacks.onStart?.();
  $('btnGarage').onclick = () => callbacks.onGarage?.();
  $('btnCredits').onclick = () => showScreen('s-credits');

  // ----- options
  const q = $('optQuality');
  Object.entries(QUALITY).forEach(([k, v]) => q.add(new Option(v.label, k)));
  const tm = $('optTime');
  Object.entries(TIMES).forEach(([k, v]) => tm.add(new Option(v.label, k)));
  const wt = $('optWeather');
  Object.entries(WEATHER).forEach(([k, v]) => wt.add(new Option(v.label, k)));
  const bind = (id, ev, key) => $(id).addEventListener(ev, e => callbacks.onOption?.(key, e.target.type === 'checkbox' ? e.target.checked : (e.target.type === 'range' || e.target.tagName === 'SELECT') && !isNaN(+e.target.value) && e.target.type === 'range' ? +e.target.value : e.target.value));
  bind('optQuality', 'change', 'quality'); bind('optTime', 'change', 'time'); bind('optWeather', 'change', 'weather');
  bind('optAuto', 'change', 'auto'); bind('optAO', 'change', 'ao'); bind('optDOF', 'change', 'dof'); bind('optHaze', 'change', 'haze');
  bind('optMB', 'input', 'motionBlur'); bind('optBloom', 'input', 'bloom'); bind('optTraffic', 'input', 'traffic'); bind('optFps', 'change', 'fps');
  document.querySelectorAll('[data-vol]').forEach(r => r.addEventListener('input', e => callbacks.onOption?.('vol_' + r.dataset.vol, +e.target.value)));
  $('optMute').addEventListener('change', e => callbacks.onOption?.('mute', e.target.checked));
  $('btnResetOpts').onclick = () => callbacks.onOption?.('reset');

  // ----- pause & results
  $('btnResume').onclick = () => callbacks.onResume?.();
  $('btnRestart').onclick = () => callbacks.onRestart?.();
  $('btnQuit').onclick = () => callbacks.onQuit?.();
  $('btnRetry').onclick = () => callbacks.onRestart?.();
  $('btnResGarage').onclick = () => callbacks.onGarage?.();
  $('btnResTitle').onclick = () => callbacks.onTitle?.();
  $('btnResume').blur && 0;

  // navigation: data-go buttons
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
    const target = b.dataset.go;
    if (target === 's-options' && b.dataset.fromPlay) { callbacks.onOptionsFromPause?.(); }
    showScreen(target);
  }));

  renderModes(); renderWing(); renderInfo(); renderCars(); renderCarInfo();
  // keyboard/gamepad spatial navigation: arrow keys move focus within the active screen
  document.addEventListener('keydown', e => {
    const active = document.querySelector('#menu .screen.active');
    if (!active || e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
    if (e.key === 'Escape') { const back = active.querySelector('[data-go]'); if (back && back.classList.contains('small')) back.click(); return; }
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const items = [...active.querySelectorAll('button, .card, .car-card, .swatch, .tab')].filter(x => x.offsetParent !== null);
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    const dir = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
    const next = items[(i + dir + items.length) % items.length];
    next.focus(); e.preventDefault();
  });
  return {
    getSelection: () => ({ mode, wing, carIdx }),
    setCar(i) { carIdx = i; renderCars(); renderCarInfo(); },
    setMode(m) { mode = m; renderModes(); renderInfo(); },
    setWing(w) { wing = w; renderWing(); renderInfo(); },
    setOptions(o) {
      if (o.quality) q.value = o.quality;
      $('optAuto').checked = !!o.auto; if (o.time) tm.value = o.time; if (o.weather) wt.value = o.weather;
      $('optAO').checked = !!o.ao; $('optDOF').checked = !!o.dof; $('optHaze').checked = !!o.haze;
      $('optMB').value = o.motionBlur ?? 0.6; $('optBloom').value = o.bloom ?? 1; $('optTraffic').value = o.traffic ?? 20; $('optFps').checked = !!o.fps;
      document.querySelectorAll('[data-vol]').forEach(r => { r.value = o.vol?.[r.dataset.vol] ?? 0.7; });
      $('optMute').checked = !!o.mute;
    },
    setResults({ won, reason, mode: m, score, stats, drift, time }) {
      const b = $('resBanner'); b.textContent = won ? 'VICTORY' : 'DEFEAT'; b.className = 'result-banner ' + (won ? 'win' : 'lose');
      $('resReason').textContent = reason;
      const cells = [['Score', fmtScore(score)], ['Top speed', Math.round(stats.topMph) + ' mph'], ['Distance', (stats.distance / 1000).toFixed(2) + ' km'], ['Time', Math.round(time) + ' s']];
      if (m === 'drift') cells.push(['Drift banked', fmtScore(drift || 0)], ['Max angle', Math.round(stats.maxDrift) + '°']);
      if (m === 'free') cells.push(['Near misses', stats.nearMiss]);
      if (m === 'duel') cells.push(['Rails broken', stats.rails], ['Passes', stats.passes]);
      $('resGrid').innerHTML = cells.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
    },
  };
}
const fmtScore = n => Math.round(n).toLocaleString('en-US');
