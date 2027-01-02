// Bootstrap: renderer, world, screens, the frame loop and the debug hooks.

import * as THREE from 'three';
import { Route } from './route.js';
import { Sky } from './sky.js';
import { City } from './city.js';
import { Hazards } from './hazards.js';
import { Effects } from './fx.js';
import { Game } from './game.js';
import { HUD } from './hud.js';
import { GameAudio } from './audio.js';
import { Input } from './input.js';
import { Post } from './post.js';
import { CARS, DISTRICTS, QUALITY } from './config.js';

const params = new URLSearchParams(location.search);
const renderEvery = Math.max(1, Number(params.get('renderEvery') || 1));

const QUALITY_ORDER = ['low', 'medium', 'high'];
const settings = {
  quality: params.get('quality') && QUALITY[params.get('quality')] ? params.get('quality') : 'high',
  master: 0.8,
  music: 0.5,
  muted: false,
};

function boot() {
  const canvas = document.getElementById('gl');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: settings.quality !== 'low',
      powerPreference: 'high-performance',
      stencil: false,
    });
  } catch (err) {
    showFatal();
    return;
  }
  if (!renderer.capabilities.isWebGL2) {
    showFatal();
    return;
  }

  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * QUALITY[settings.quality].scale);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0a0e18, 0.0022);
  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.25, 6200);

  const route = new Route(20260421);
  route.build(scene, QUALITY[settings.quality]);

  const sky = new Sky(scene, renderer);
  const city = new City(scene, route, {
    density: QUALITY[settings.quality].density,
    shadows: QUALITY[settings.quality].shadows,
  });
  const effects = new Effects(scene, { rain: QUALITY[settings.quality].rain });
  const hazards = new Hazards(scene, route, effects);
  const hud = new HUD();
  const audio = new GameAudio();
  const input = new Input();

  const game = new Game({ scene, route, hazards, effects, sky, city, audio, hud, camera });
  game.input = input.state;

  // shadow-casting key light follows the player
  const keyLight = sky.lights.key;
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(QUALITY[settings.quality].shadows, QUALITY[settings.quality].shadows);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 220;
  keyLight.shadow.camera.left = -55;
  keyLight.shadow.camera.right = 55;
  keyLight.shadow.camera.top = 55;
  keyLight.shadow.camera.bottom = -55;
  keyLight.shadow.bias = -0.0009;
  keyLight.shadow.normalBias = 0.035;
  scene.add(keyLight.target);
  // only the hero car needs to cast a crisp shadow; buildings would be too costly
  city.towers?.forEach((t) => (t.mesh.castShadow = false));

  // hero light: travels with the camera so the car always reads against the night
  const heroLight = new THREE.PointLight(0xffe0bc, 26, 34, 2.1);
  scene.add(heroLight);
  const rimLight = new THREE.PointLight(0x7fd8ff, 14, 26, 2.2);
  scene.add(rimLight);

  const post = new Post(renderer, scene, camera, QUALITY[settings.quality]);

  // ---------------------------------------------------------------- app state
  const app = {
    mode: 'title',
    carIndex: 0,
    pauseIndex: 0,
    settingsIndex: 0,
    settingsItems: [],
    tutorialStage: 0,
    frames: 0,
    fpsAccum: 0,
    fps: 60,
    lastTime: performance.now(),
  };

  function currentCarKey() {
    return CARS[app.carIndex].key;
  }

  function setQuality(name) {
    settings.quality = name;
    const q = QUALITY[name];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * q.scale);
    renderer.shadowMap.enabled = true;
    post.setQuality(q);
    effects.rain.mesh.geometry.setDrawRange(0, Math.min(effects.rain.count, q.rain) * 2);
    keyLight.shadow.mapSize.set(q.shadows, q.shadows);
    if (keyLight.shadow.map) {
      keyLight.shadow.map.dispose();
      keyLight.shadow.map = null;
    }
    rebuildSettings();
  }

  function rebuildSettings() {
    app.settingsItems = [
      { key: 'master', name: 'MASTER VOLUME', kind: 'range', value: settings.master },
      { key: 'music', name: 'MUSIC VOLUME', kind: 'range', value: settings.music },
      {
        key: 'quality',
        name: 'GRAPHICS',
        kind: 'choice',
        label: settings.quality.toUpperCase(),
        values: QUALITY_ORDER,
      },
      {
        key: 'bloom',
        name: 'BLOOM',
        kind: 'toggle',
        label: QUALITY[settings.quality].bloom ? 'ON' : 'OFF',
        values: ['ON', 'OFF'],
      },
      {
        key: 'shake',
        name: 'SCREEN EFFECTS',
        kind: 'choice',
        label: settings.effects ? 'ON' : 'OFF',
        values: ['ON', 'OFF'],
      },
      {
        key: 'mute',
        name: 'MUTE',
        kind: 'toggle',
        label: settings.muted ? 'ON' : 'OFF',
        values: ['OFF', 'ON'],
      },
    ];
    hud.buildSettings(app.settingsItems);
    hud.updateSettings(app.settingsItems, app.settingsIndex);
  }

  settings.effects = true;

  function applySettings() {
    audio.setVolumes({ master: settings.master, music: settings.music, muted: settings.muted });
    post.grade.uniforms.uVignette.value = settings.effects ? 0.95 : 0;
    post.grade.uniforms.uGrain.value = settings.effects ? 0.055 : 0;
    hud.updateSettings(app.settingsItems, app.settingsIndex);
  }

  function openTitle() {
    app.mode = 'title';
    audio.init();
    audio.stopMusic();
    audio.setVolumes({ master: settings.master, music: settings.music, muted: settings.muted });
    game.camMode = 'intro';
    game.state = 'intro';
    game.resetRun({ intro: true });
    game.setupCar(currentCarKey());
    game.heroCar.root.visible = true;
    hud.hideScreens();
    hud.showHUD(false);
    document.getElementById('screen-title').classList.remove('hidden');
    hud.screen = 'title';
    rebuildSettings();
  }

  function openGarage() {
    app.mode = 'garage';
    hud.showScreen('garage');
    hud.selectCard(app.carIndex);
    game.camMode = 'intro';
    game.setupCar(currentCarKey());
  }

  function startRun() {
    app.mode = 'playing';
    audio.init();
    hud.hideScreens();
    hud.showHUD(true);
    game.startRun(currentCarKey());
    app.tutorialStage = 0;
    hud.setPips(DISTRICTS.length, 0);
    hud.toast('HOLD SPACE TO DRIFT · RELEASE TO BOOST', '');
  }

  function pauseGame() {
    if (app.mode !== 'playing') return;
    app.mode = 'paused';
    game.paused = true;
    audio.pause(true);
    hud.showScreen('pause');
    hud.selectMenuItem(app.pauseIndex);
  }

  function resumeGame() {
    app.mode = 'playing';
    game.paused = false;
    audio.pause(false);
    hud.hideScreens();
  }

  function openSettings() {
    app.mode = 'settings';
    hud.showScreen('settings');
    rebuildSettings();
  }

  function backFromSettings() {
    if (game.state === 'intro') {
      openTitle();
    } else {
      app.mode = 'paused';
      hud.showScreen('pause');
    }
  }

  function restartRun() {
    app.mode = 'playing';
    game.paused = false;
    audio.pause(false);
    hud.hideScreens();
    hud.showHUD(true);
    game.startRun(currentCarKey());
    hud.setPips(DISTRICTS.length, 0);
  }

  // ---------------------------------------------------------------- events
  function onKey(e) {
    if (e.repeat) return;
    const code = e.code;
    if (code === 'KeyM') {
      settings.muted = !settings.muted;
      audio.setVolumes({ muted: settings.muted });
      hud.toast(settings.muted ? 'MUTED' : 'SOUND ON');
      return;
    }

    if (app.mode === 'title') {
      if (code === 'Enter' || code === 'Space') {
        audio.init();
        openGarage();
      } else if (code === 'Escape') {
        openGarage();
      }
      return;
    }

    if (app.mode === 'garage') {
      if (code === 'ArrowLeft' || code === 'KeyA') {
        app.carIndex = (app.carIndex + CARS.length - 1) % CARS.length;
        hud.selectCard(app.carIndex);
        game.setupCar(currentCarKey());
        audio.beep(520, 0.06);
      } else if (code === 'ArrowRight' || code === 'KeyD') {
        app.carIndex = (app.carIndex + 1) % CARS.length;
        hud.selectCard(app.carIndex);
        game.setupCar(currentCarKey());
        audio.beep(620, 0.06);
      } else if (code === 'Enter' || code === 'Space') {
        startRun();
      } else if (code === 'Escape') {
        openTitle();
      }
      return;
    }

    if (app.mode === 'playing') {
      if (code === 'Escape' || code === 'KeyP') pauseGame();
      else if (code === 'KeyR') restartRun();
      return;
    }

    if (app.mode === 'paused') {
      if (code === 'Escape' || code === 'KeyP') return resumeGame();
      if (code === 'ArrowUp') {
        app.pauseIndex = (app.pauseIndex + 3) % 4;
        hud.selectMenuItem(app.pauseIndex);
        audio.beep(500, 0.05);
      } else if (code === 'ArrowDown') {
        app.pauseIndex = (app.pauseIndex + 1) % 4;
        hud.selectMenuItem(app.pauseIndex);
        audio.beep(500, 0.05);
      } else if (code === 'Enter') {
        const acts = ['resume', 'restart', 'settings', 'title'];
        const act = acts[app.pauseIndex];
        if (act === 'resume') resumeGame();
        else if (act === 'restart') restartRun();
        else if (act === 'settings') openSettings();
        else if (act === 'title') openTitle();
      }
      return;
    }

    if (app.mode === 'settings') {
      const items = app.settingsItems;
      if (code === 'Escape') return backFromSettings();
      if (code === 'ArrowUp' || code === 'ArrowDown') {
        const dir = code === 'ArrowUp' ? -1 : 1;
        app.settingsIndex = (app.settingsIndex + dir + items.length) % items.length;
        hud.updateSettings(items, app.settingsIndex);
        audio.beep(500, 0.05);
        return;
      }
      if (code === 'ArrowLeft' || code === 'ArrowRight') {
        const dir = code === 'ArrowRight' ? 1 : -1;
        const item = items[app.settingsIndex];
        if (item.kind === 'range') {
          item.value = Math.max(0, Math.min(1, item.value + dir * 0.1));
          settings[item.key] = item.value;
          applySettings();
        } else if (item.kind === 'choice') {
          const vals = item.values || QUALITY_ORDER;
          const cur = vals.indexOf(item.label.toLowerCase());
          const next = vals[(cur + dir + vals.length) % vals.length];
          item.label = next.toUpperCase();
          if (item.key === 'quality') setQuality(next);
          else if (item.key === 'shake') settings.effects = next === 'ON';
          applySettings();
        } else if (item.kind === 'toggle') {
          if (item.key === 'bloom') {
            QUALITY[settings.quality].bloom = !QUALITY[settings.quality].bloom;
            post.setQuality(QUALITY[settings.quality]);
            item.label = QUALITY[settings.quality].bloom ? 'ON' : 'OFF';
          } else if (item.key === 'mute') {
            settings.muted = !settings.muted;
            item.label = settings.muted ? 'ON' : 'OFF';
            audio.setVolumes({ muted: settings.muted });
          }
          applySettings();
        }
        hud.updateSettings(items, app.settingsIndex);
        audio.beep(700, 0.05);
      }
      return;
    }

    if (app.mode === 'results' || app.mode === 'fail') {
      if (code === 'Enter' || code === 'Space' || code === 'KeyR') restartRun();
      else if (code === 'Escape') openTitle();
    }
  }

  input.onKey(onKey);
  document.getElementById('btn-start').addEventListener('click', () => {
    audio.init();
    if (app.mode === 'title') openGarage();
  });
  document.querySelectorAll('#pause-menu .menu-item').forEach((el) => {
    el.addEventListener('click', () => {
      const act = el.dataset.act;
      if (act === 'resume') resumeGame();
      else if (act === 'restart') restartRun();
      else if (act === 'settings') openSettings();
      else if (act === 'title') openTitle();
    });
  });
  document.getElementById('cards').addEventListener('click', (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    app.carIndex = Number(card.dataset.index);
    hud.selectCard(app.carIndex);
    game.setupCar(currentCarKey());
  });

  // game events -> hud/audio
  game.onEvent = (type, payload) => {
    if (type === 'crash') hud.bumpDamage();
    if (type === 'finished') {
      app.mode = 'results';
      audio.boost(false);
      audio.drift(false);
    }
    if (type === 'failed') {
      app.mode = 'fail';
      audio.boost(false);
      audio.drift(false);
    }
    if (type === 'sealBroken') {
      // the seal explosion also lights the whole scene for a moment
      game.flash = Math.max(game.flash, 0.35);
    }
    if (type === 'respawn') hud.bumpDamage();
    void payload;
  };

  // ---------------------------------------------------------------- resize
  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    post.setSize(w, h);
  }
  window.addEventListener('resize', resize);

  // ---------------------------------------------------------------- loop
  let accumulator = 0;
  const FIXED = 1 / 120;
  let smoothFps = 60;

  function frame() {
    try {
      tick();
    } finally {
      requestAnimationFrame(frame);
    }
  }

  function tick() {
    const now = performance.now();
    const rawDt = Math.min(0.05, (now - app.lastTime) / 1000) || 0.016;
    app.lastTime = now;
    app.frames++;
    smoothFps = smoothFps * 0.94 + (1 / Math.max(rawDt, 0.0001)) * 0.06;
    app.fps = smoothFps;

    input.update();

    if (app.mode === 'playing' && !game.paused && !app.hold) {
      accumulator += rawDt;
      let steps = 0;
      while (accumulator >= FIXED && steps < 8) {
        game.update(FIXED);
        accumulator -= FIXED;
        steps++;
      }
      if (steps === 8) accumulator = 0;
    } else {
      // menus still animate the world so the title screen is alive
      game.time += rawDt;
      game.updateCamera(rawDt);
      game.placeCarVisual();
      game.effects.update(rawDt, game.camera, game.time);
      game.hazards.update(rawDt, game.time, game.playerS);
      game.city.update(game.time, game.playerS, game.camera.position);
      game.sky.update(game.time);
      game.flash = Math.max(0, game.flash - rawDt * 2.4);
    }

    // tutorial prompts in district 1
    if (app.mode === 'playing' && game.state === 'racing') {
      if (app.tutorialStage === 0 && game.playerS > 330) {
        app.tutorialStage = 1;
        hud.toast('DRIFT THROUGH THE SEAL WHILE CHARGED', '');
      }
      if (app.tutorialStage === 1 && game.sealsBroken > 0) {
        app.tutorialStage = 2;
        hud.toast('SHIFT TO SPEND CHARGE · BOOST', '');
      }
    }

    // hero lights follow the car
    const cp = game.car.pos;
    heroLight.position.set(
      game.camera.position.x,
      game.camera.position.y + 1.2,
      game.camera.position.z,
    );
    rimLight.position.set(
      cp.x - Math.sin(game.car.yaw) * 6,
      cp.y + 3.4,
      cp.z - Math.cos(game.car.yaw) * 6,
    );
    keyLight.position.set(cp.x - 46, cp.y + 132, cp.z - 26);
    keyLight.target.position.set(cp.x, cp.y, cp.z);
    keyLight.target.updateMatrixWorld();

    game.camera.fov = game.camera.fov;
    post.update({
      time: game.time,
      speed: Math.min(1, game.speedLines * 1.1),
      flash: game.flash,
    });
    audio.tick();
    audio.engine(
      Math.min(1.35, Math.hypot(game.car.vel.x, game.car.vel.z) / 78),
      0,
      false,
      Math.hypot(game.car.vel.x, game.car.vel.z),
    );

    if (app.frames % renderEvery === 0) post.render();
  }

  // ---------------------------------------------------------------- start
  openTitle();
  rebuildSettings();
  applySettings();
  hud.setDistrict(DISTRICTS[0].data ?? DISTRICTS[0]);
  resize();
  requestAnimationFrame(() => {
    app.lastTime = performance.now();
    frame();
  });

  // ---------------------------------------------------------------- debug API
  window.__ndr = {
    game,
    app,
    settings,
    startRun,
    openGarage,
    openTitle,
    restartRun,
    skipCountdown: () => {
      game.state = 'racing';
      game.countdown = 0;
    },
    teleport: (s, opts = {}) => {
      const smp = route.sampleAt(s);
      game.car.pos.copy(smp.p);
      game.car.yaw = smp.heading;
      const speed = opts.speed ?? 62;
      game.car.vel.set(Math.sin(smp.heading), 0, Math.cos(smp.heading)).multiplyScalar(speed);
      game.car.sampleHint = Math.round(s / 2);
      game.car.airborne = false;
      game.playerS = s;
      game._prevPlayerS = s - 1;
      game.lastSafeS = s;
      game.applyDistrict(route.districtAt(s).index);
      if (opts.charge !== undefined) game.car.charge = opts.charge;
      game.state = 'racing';
      return { s, district: route.districtAt(s).data.key };
    },
    setCharge: (v) => (game.car.charge = v),
    setInput: (o) => {
      input.override = o;
    },
    input,
    // drives real (rendered) frames deterministically: headless browsers do not
    // run rAF unless the compositor asks for frames.
    renderFrames: (n = 1, dtMs = 1000 / 60) => {
      for (let i = 0; i < n; i++) {
        app.lastTime = performance.now() - dtMs;
        tick();
      }
    },
    stats: () => game.stats(),
    state: () => ({
      mode: app.mode,
      state: game.state,
      timer: game.timer,
      charge: game.car.charge,
      speed: Math.hypot(game.car.vel.x, game.car.vel.z) * 3.6,
      s: game.playerS,
      district: route.districtAt(game.playerS).data.key,
      districtIndex: route.districtAt(game.playerS).index,
      respawns: game.respawns,
      rank: game.rank(),
      seals: game.sealsBroken,
      crashes: game.crashes,
      longestDrift: game.longestDrift,
      fps: app.fps,
      car: game.carKey,
    }),
    route,
    scene,
    camera,
    THREE,
    renderer,
    post,
    quality: (name) => setQuality(name),
  };

  window.__ndrBooted = true;
}

function showFatal() {
  document.getElementById('fatal').classList.remove('hidden');
  window.__ndrFatal = true;
}

if (params.get('autostart') === '1') {
  window.addEventListener('load', () => boot());
} else {
  boot();
}
