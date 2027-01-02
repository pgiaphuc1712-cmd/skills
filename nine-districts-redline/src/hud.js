// DOM HUD, menus and every screen in the game.

import { CARS, DISTRICTS } from './config.js';

const $ = (sel) => document.querySelector(sel);

function hex(n) {
  return '#' + n.toString(16).padStart(6, '0');
}

export class HUD {
  constructor() {
    this.el = {
      hud: $('#hud'),
      dnum: $('#dnum'),
      dname: $('#dname'),
      dsub: $('#dsub'),
      timer: $('#timer'),
      progress: $('#progress'),
      sealname: $('#sealname'),
      sealbar: $('#sealbar'),
      sealneed: $('#sealneed'),
      sealnote: $('#sealnote'),
      chargering: $('#chargering'),
      chargepct: $('#chargepct'),
      pips: $('#pips'),
      speed: $('#speed'),
      boosttag: $('#boosttag'),
      toasts: $('#toasts'),
      countdown: $('#countdown'),
      damage: $('#damage'),
      banner: $('#sealbanner'),
      cards: $('#cards'),
      settingsList: $('#settings-list'),
      results: $('#screen-results'),
      fail: $('#screen-fail'),
      resultsStats: $('#results-stats'),
      failStats: $('#fail-stats'),
      rank: $('#rank'),
      resultsTitle: $('#results-title'),
      resultsEyebrow: $('#results-eyebrow'),
      failSub: $('#fail-sub'),
      screens: {
        title: $('#screen-title'),
        garage: $('#screen-garage'),
        pause: $('#screen-pause'),
        settings: $('#screen-settings'),
        results: $('#screen-results'),
        fail: $('#screen-fail'),
      },
    };
    this.lastSpeed = -1;
    this.lastCharge = -1;
    this.lastTimer = -1;
    this.screen = 'title';
    this.buildPips(DISTRICTS.length);
    this.buildCards();
  }

  // ------------- screens -------------
  showScreen(name) {
    this.screen = name;
    Object.entries(this.el.screens).forEach(([key, node]) => {
      node.classList.toggle('hidden', key !== name);
    });
    this.el.hud.classList.toggle('on', name === null || name === undefined ? true : ['results', 'fail'].includes(name));
  }

  hideScreens() {
    this.showScreen(null);
  }

  showHUD(on) {
    this.el.hud.classList.toggle('on', on);
  }

  buildPips(total) {
    this.el.pips.innerHTML = '';
    for (let i = 0; i < total; i++) {
      const d = document.createElement('div');
      d.className = 'pip';
      this.el.pips.appendChild(d);
    }
  }

  setPips(total, done) {
    const pips = this.el.pips.children;
    for (let i = 0; i < pips.length; i++) {
      pips[i].className = 'pip' + (i < done ? ' done' : i === done ? ' current' : '');
    }
    void total;
  }

  setDistrict(data) {
    document.documentElement.style.setProperty('--accent', hex(data.neon[0]));
    document.documentElement.style.setProperty('--accent-soft', hex(data.neon[0]) + '44');
    this.el.dnum.textContent = data.number;
    this.el.dname.textContent = data.name;
    this.el.dsub.textContent = data.subtitle;
  }

  setSpeed(kmh, boosting) {
    const v = Math.round(kmh);
    if (v !== this.lastSpeed) {
      this.el.speed.textContent = v;
      this.lastSpeed = v;
      this.el.speed.style.color = v > 300 ? '#5cffc8' : v > 220 ? '#fff' : '';
    }
    this.el.boosttag.classList.toggle('on', !!boosting);
  }

  setCharge(v) {
    const pct = Math.round(v * 100);
    if (pct !== this.lastCharge) {
      this.lastCharge = pct;
      this.el.chargepct.textContent = pct;
      this.el.chargering.style.setProperty('--p', pct + '%');
      this.el.chargering.classList.toggle('full', pct >= 96);
    }
  }

  setTimer(t) {
    const st = Math.max(0, t);
    const mm = Math.floor(st / 60);
    const ss = Math.floor(st % 60);
    const key = mm * 100 + ss;
    if (key !== this.lastTimer) {
      this.lastTimer = key;
      this.el.timer.textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
      this.el.timer.classList.toggle('low', st < 25);
    }
  }

  setProgress(p) {
    this.el.progress.style.width = Math.min(100, Math.max(0, p * 100)) + '%';
  }

  setSealTarget(seal, charge, playerS) {
    if (!seal) {
      this.el.sealname.textContent = 'FINISH';
      this.el.sealnote.textContent = 'BOOST THE JUMP';
      this.el.sealbar.style.width = '0%';
      this.el.sealbar.parentElement.classList.add('ready');
      return;
    }
    this.el.sealname.textContent = seal.name;
    const pct = Math.round(charge * 100);
    const need = Math.round(seal.threshold * 100);
    this.el.sealbar.style.width = Math.min(pct, need) + '%';
    this.el.sealneed.style.left = need + '%';
    const dist = Math.max(0, Math.round(seal.s - playerS));
    const ready = charge >= seal.threshold;
    this.el.sealbar.parentElement.classList.toggle('ready', ready);
    this.el.sealnote.classList.toggle('ready', ready);
    this.el.sealnote.textContent = ready
      ? `CHARGED — BREAK IT · ${dist} M`
      : `DRIFT TO CHARGE · ${pct}% / ${need}% · ${dist} M`;
  }

  setCountdown(n) {
    if (n > 0) {
      const node = this.el.countdown;
      if (node.dataset.n !== String(n)) {
        node.dataset.n = String(n);
        node.textContent = n;
        node.classList.remove('on');
        void node.offsetWidth;
        node.classList.add('on');
      }
    }
  }

  showDistrictCard(data) {
    const b = this.el.banner;
    b.innerHTML = `<div class="b-num">${data.number}</div><div class="b-name">${data.name}</div><div class="b-sub">${data.subtitle} · ${data.notes}</div>`;
    b.classList.remove('on');
    void b.offsetWidth;
    b.classList.add('on');
  }

  toast(text, kind = '') {
    const d = document.createElement('div');
    d.className = 'toast ' + kind;
    d.textContent = text;
    this.el.toasts.appendChild(d);
    setTimeout(() => d.remove(), 2100);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
  }

  sealBurst(name, bonus) {
    this.toast(`${name} SEAL BROKEN · +${bonus}s`, 'good');
  }

  sealFail(name, penalty) {
    this.toast(`${name} SEAL HELD · −${penalty}s`, 'bad');
  }

  bumpDamage() {
    const d = this.el.damage;
    d.classList.add('hit');
    clearTimeout(this._dmg);
    this._dmg = setTimeout(() => d.classList.remove('hit'), 120);
  }

  respawnNotice(reason) {
    this.toast(reason === 'gap' ? 'MISSED THE JUMP · RETRY' : 'RECOVERED', 'bad');
  }

  // ------------- garage -------------
  buildCards() {
    this.el.cards.innerHTML = '';
    CARS.forEach((car, i) => {
      const card = document.createElement('div');
      card.className = 'card' + (i === 0 ? ' sel' : '');
      card.dataset.index = String(i);
      card.style.setProperty('--accent', hex(car.accent));
      const statRow = (label, value) =>
        `<div class="stat"><b>${label}</b><span class="bar"><i style="width:${value * 10}%"></i></span></div>`;
      card.innerHTML = `
        <div class="c-role">${car.role}</div>
        <h3>${car.name}</h3>
        <div class="c-livery">LIVERY ${car.livery}</div>
        <p class="c-blurb">${car.blurb}</p>
        ${statRow('SPD', car.stats.speed)}
        ${statRow('DFT', car.stats.drift)}
        ${statRow('GRP', car.stats.grip)}
      `;
      this.el.cards.appendChild(card);
    });
  }

  selectCard(index) {
    [...this.el.cards.children].forEach((c, i) => c.classList.toggle('sel', i === index));
  }

  // ------------- settings -------------
  buildSettings(items) {
    this.el.settingsList.innerHTML = '';
    items.forEach((item, i) => {
      const row = document.createElement('div');
      row.className = 'setting' + (i === 0 ? ' sel' : '');
      row.dataset.index = String(i);
      const meter =
        item.kind === 'range'
          ? `<span class="meter"><i style="width:${Math.round(item.value * 100)}%"></i></span>`
          : '';
      const label = item.kind === 'range' ? Math.round(item.value * 100) + '%' : item.label;
      row.innerHTML = `<span>${item.name}</span><span class="val">${meter}<span data-val>${label}</span></span>`;
      this.el.settingsList.appendChild(row);
    });
  }

  updateSettings(items, sel) {
    [...this.el.settingsList.children].forEach((row, i) => {
      row.classList.toggle('sel', i === sel);
      const item = items[i];
      const meter = row.querySelector('.meter i');
      const val = row.querySelector('[data-val]');
      if (meter && item.kind === 'range') meter.style.width = Math.round(item.value * 100) + '%';
      if (val) val.textContent = item.kind === 'range' ? Math.round(item.value * 100) + '%' : item.label;
    });
  }

  selectMenuItem(index) {
    const items = [...document.querySelectorAll('#pause-menu .menu-item')];
    items.forEach((el, i) => el.classList.toggle('selected', i === index));
  }

  // ------------- results -------------
  showResults(stats) {
    this.el.rank.textContent = stats.rank;
    const all = DISTRICTS.length - 1;
    this.el.resultsEyebrow.textContent =
      stats.seals >= all
        ? 'EVERY SEAL BROKEN'
        : stats.seals >= Math.round(all * 0.6)
          ? `SPIRE REACHED · ${stats.seals}/${all} SEALS`
          : 'SPIRE REACHED · THE STORM OWES YOU';
    this.el.resultsTitle.textContent = 'DELIVERED';
    this.el.resultsStats.innerHTML = statBlocks(stats);
    this.showScreen('results');
  }

  showFail(stats) {
    this.el.rank.textContent = 'D';
    this.el.resultsEyebrow.textContent = 'STORM CLOSED';
    this.el.failSub.textContent = `The storm took the city at district ${
      DISTRICTS[Math.min(DISTRICTS.length - 1, Math.floor((stats.district ?? 1) - 1))].number
    }.`;
    this.el.failStats.innerHTML = statBlocks(stats);
    this.showScreen('fail');
  }
}

function statBlocks(stats) {
  const fmt = (v) => (v === undefined || v === null ? '—' : v);
  const mm = Math.floor((stats.timer || 0) / 60);
  const ss = Math.floor((stats.timer || 0) % 60);
  return `
    <div class="stat-block"><span>STORM LEFT</span><b>${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}</b></div>
    <div class="stat-block"><span>SEALS BROKEN</span><b>${fmt(stats.seals)}/8</b></div>
    <div class="stat-block"><span>CRASHES</span><b>${fmt(stats.crashes)}</b></div>
    <div class="stat-block"><span>LONGEST DRIFT</span><b>${(stats.longestDrift || 0).toFixed(1)}s</b></div>
    <div class="stat-block"><span>TOP SPEED</span><b>${Math.round(stats.topSpeed || 0)}</b></div>
    <div class="stat-block"><span>PROTOTYPE</span><b style="font-size:0.7em;letter-spacing:0.1em">${fmt(stats.car)}</b></div>
  `;
}
