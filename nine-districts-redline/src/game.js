// The game: arcade physics, drift charging, seals, hazards, camera and race state.

import * as THREE from 'three';
import { TUNING, DISTRICTS, CARS, SEAL_BONUS_TIME, SEAL_PENALTY_TIME, STORM_TIME } from './config.js';
import { clamp, lerp, damp } from './route.js';
import { buildCar } from './car.js';

const UP = new THREE.Vector3(0, 1, 0);

export class Game {
  constructor({ scene, route, hazards, effects, sky, city, audio, hud, camera }) {
    this.scene = scene;
    this.route = route;
    this.hazards = hazards;
    this.effects = effects;
    this.sky = sky;
    this.city = city;
    this.audio = audio;
    this.hud = hud;
    this.camera = camera || new THREE.PerspectiveCamera(64, 16 / 9, 0.2, 6200);
    this.state = 'intro';
    this.time = 0;
    this.speedLines = 0;
    this.shake = 0;
    this.flash = 0;
    this.camPos = new THREE.Vector3(0, 6, -12);
    this.camLook = new THREE.Vector3();
    this.camMode = 'intro';
    this.introAngle = 0;
    this.lastSafeS = 40;
    this.events = [];
    this.onEvent = null;
    this._tmp = new THREE.Vector3();
    this._prevPlayerS = 40;
    this.cars = {};
    this.heroCar = null;
    this.paused = false;
    this.slowmo = 1;
    this.slowmoTimer = 0;
    this.finalJumpState = 'none';
    this.setupCar('vesper');
    this.resetRun({ intro: true });
  }

  emit(type, payload = {}) {
    this.events.push({ type, ...payload });
    if (this.onEvent) this.onEvent(type, payload);
  }

  setupCar(carKey) {
    if (this.heroCar) {
      this.scene.remove(this.heroCar.root);
      this.heroCar = null;
    }
    const built = buildCar(carKey, { envMap: this.sky.envMap, shadow: true });
    this.heroCar = built;
    this.scene.add(built.root);
    this.carKey = carKey;
    this.carMods = CARS.find((c) => c.key === carKey).modifiers;
    if (this.car) this.car.sampleHint = -1;
  }

  refreshEnvMap() {
    if (!this.heroCar) return;
    this.heroCar.paintMat.envMap = this.sky.envMap;
    this.heroCar.glassMat.envMap = this.sky.envMap;
    this.heroCar.paintMat.needsUpdate = true;
    this.heroCar.glassMat.needsUpdate = true;
  }

  resetRun({ intro = false } = {}) {
    const startS = 46;
    const smp = this.route.sampleAt(startS);
    this.car = {
      pos: smp.p.clone(),
      yaw: smp.heading,
      vel: new THREE.Vector3(),
      vy: 0,
      airborne: false,
      groundVy: 0,
      steer: 0,
      charge: 0,
      boosting: false,
      drifting: false,
      slip: 0,
      sampleHint: Math.round(startS / 2),
      wheelSpin: 0,
      bodyY: 0,
      roll: 0,
      pitch: 0,
    };
    this.timer = STORM_TIME;
    this.sealsBroken = 0;
    this.crashes = 0;
    this.longestDrift = 0;
    this.driftTime = 0;
    this.topSpeed = 0;
    this.distance = 0;
    this.districtIndex = 0;
    this.playerS = startS;
    this._prevPlayerS = startS;
    this.lastSafeS = startS;
    this.state = intro ? 'intro' : 'countdown';
    this.countdown = intro ? 0 : 3.4;
    this.slowmo = 1;
    this.slowmoTimer = 0;
    this.shake = 0;
    this.flash = 0;
    this.finishTime = 0;
    this.finalJumpState = 'none';
    this.respawns = 0;
    this.hazards.reset();
    this.effects.reset();
    this.applyDistrict(0, true);
    this.placeCarVisual();
    if (!intro) {
      this.hud.setPips(DISTRICTS.length, 0);
      this.hud.showHUD(true);
    }
  }

  startRun(carKey) {
    if (carKey && carKey !== this.carKey) this.setupCar(carKey);
    this.refreshEnvMap();
    this.resetRun({ intro: false });
    this.camMode = 'chase';
    this.hud.showHUD(true);
    this.audio.startMusic();
    this.emit('start');
  }

  applyDistrict(index, force = false) {
    if (!force && index === this.districtIndex) return;
    this.districtIndex = index;
    const d = this.route.districts[index];
    if (!d) return;
    this.sky.applyTheme(d, index);
    this.refreshEnvMap();
    this.fogTarget = new THREE.Color(d.data.sky).lerp(new THREE.Color(d.data.neon[0]), 0.22);
    if (this.scene.fog) {
      this.scene.fog.color.copy(this.fogTarget);
      this.scene.fog.density = d.data.fog;
    }
    this.audio.setDistrict(index);
    this.hud.setDistrict(d.data);
    if (!force) {
      this.hud.showDistrictCard(d.data);
      this.audio.districtStinger(index);
      this.emit('district', { index, name: d.data.name });
    }
  }

  // ---------------------------------------------------------------- physics
  update(dt) {
    if (this.paused) return;
    // slow-motion on seal breaks
    if (this.slowmoTimer > 0) {
      this.slowmoTimer -= dt;
      this.slowmo = damp(this.slowmo, 0.35, 14, dt);
    } else {
      this.slowmo = damp(this.slowmo, 1, 6, dt);
    }
    const sdt = dt * this.slowmo;
    this.time += sdt;

    if (this.state === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.state = 'racing';
        this.audio.beep(880, 0.18, 'go');
        this.emit('go');
      } else {
        const n = Math.ceil(this.countdown);
        if (n !== this.lastCount) {
          this.lastCount = n;
          this.audio.beep(440, 0.12);
        }
      }
    }

    if (this.state === 'racing') {
      this.timer -= sdt;
      if (this.timer <= 0) {
        this.timer = 0;
        this.state = 'failed';
        this.emit('failed');
        this.hud.showFail(this.stats());
        this.audio.stormFail();
      }
    }

    if (this.state === 'racing' || this.state === 'countdown' || this.state === 'finished') {
      this.stepCar(sdt);
    }
    this.updateCamera(dt);
    this.placeCarVisual();
    this.updateHud();
    this.effects.update(dt, this.camera, this.time);
    this.hazards.update(sdt, this.time, this.playerS);
    this.city.update(this.time, this.playerS, this.camera.position);
    this.sky.update(this.time);

    // seal charge readout
    for (const seal of this.hazards.seals) {
      if (Math.abs(seal.s - this.playerS) < 260) {
        seal.mat.uniforms.uCharge.value = this.car.charge;
      }
    }
    this.flash = Math.max(0, this.flash - dt * 2.4);

    // anti-frustration: if the car is beached, put it back on the racing line
    const moving = Math.hypot(this.car.vel.x, this.car.vel.z);
    if (this.state === 'racing' && !this.car.airborne && moving < 7 && this.car.pos.y > 0.2) {
      this.stuckTime = (this.stuckTime || 0) + dt;
      if (this.stuckTime > 2.4) {
        this.stuckTime = 0;
        this.respawn('beached');
      }
    } else if (moving > 12) {
      this.stuckTime = 0;
    }
  }

  stepCar(dt) {
    const car = this.car;
    const inp = this.input;
    const T = TUNING;
    const mod = this.carMods;
    const racing = this.state === 'racing';

    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    const rx = Math.cos(car.yaw);
    const rz = -Math.sin(car.yaw);

    let vF = car.vel.x * fx + car.vel.z * fz;
    let vL = car.vel.x * rx + car.vel.z * rz;
    let speed = Math.hypot(car.vel.x, car.vel.z);

    const near = this.route.nearest(car.pos.x, car.pos.z, car.sampleHint);
    car.sampleHint = near.index;
    const smp = near.sample;
    const district = this.route.districtAt(near.s);
    if (district.index !== this.districtIndex) this.applyDistrict(district.index);
    this.playerS = near.s;
    const lateral = near.lateral;
    const halfW = smp.halfWidth;
    const offroad = Math.abs(lateral) > halfW;
    const grazing = Math.abs(lateral) > halfW - 2.4 && !offroad;

    // ground / air
    const hasGround = !smp.gap;
    const groundY = smp.p.y;
    const aheadSmp = this.route.sampleAt(near.s + 5);
    const groundSlope = (aheadSmp.p.y - smp.p.y) / 5;

    const throttle = racing && inp.throttle ? 1 : 0;
    const brake = racing && inp.brake ? 1 : 0;
    const steerTarget = racing ? inp.steer : 0;
    car.steer = damp(car.steer, steerTarget, 11, dt);

    car.drifting = racing && inp.drift && speed > 12 && !car.airborne && hasGround;
    car.boosting = racing && inp.boost && car.charge > T.boostMinCharge && speed > 4;

    if (car.boosting) {
      car.charge = Math.max(0, car.charge - T.boostDrain * dt);
      if (this.effects) this.speedLines = Math.min(1, this.speedLines + dt * 3);
    } else {
      this.speedLines = Math.max(0, this.speedLines - dt * 2.5);
    }
    this.speedLines = Math.max(this.speedLines, clamp((speed - 55) / 45, 0, 1) * 0.7);

    if (!car.airborne) {
      const gripBase = car.drifting ? T.gripDrift : T.gripNormal;
      const gripDistrict = district.data.grip;
      const grip = gripBase * (car.drifting ? 1 : gripDistrict) * (offroad ? 0.7 : 1) * (1 + (mod.gripNormal || 0) * 0.12);
      vL *= Math.exp(-Math.max(0.6, grip) * dt);

      // steering
      const authority = (1 / (1 + speed * 0.013)) * clamp(speed / 8, 0, 1);
      const driftMul = car.drifting ? T.driftYawBoost + (mod.driftYawBoost || 0) : 1;
      let yawRate = car.steer * T.steerRate * authority * driftMul;
      if (offroad) yawRate *= 0.85;
      car.yaw += yawRate * dt;

      // self-aligning torque: heading catches up with the velocity vector
      const slipNow = Math.atan2(vL, Math.abs(vF) + 0.5);
      const align = car.drifting ? 1.15 : 3.1;
      car.yaw += slipNow * align * dt * clamp(speed / 10, 0, 1);

      // engine
      const maxSpeed = (car.boosting ? T.boostMaxSpeed : T.maxSpeed) + (mod.maxSpeed || 0) - (offroad ? 26 : 0);
      let accel = 0;
      if (throttle) accel += T.engineAccel * (1 + (mod.accel || 0) * 0.1) * (1 - clamp(vF / maxSpeed, 0, 1) * 0.75);
      if (brake) accel -= vF > 1.5 ? T.brakeAccel : T.reverseAccel;
      if (car.boosting) accel += T.boostAccel * (1 - clamp(vF / maxSpeed, 0, 1) * 0.55);
      if (!throttle && !brake) accel -= Math.sign(vF) * T.coastDrag * 0.4;
      if (offroad) accel -= Math.sign(vF) * 7;
      accel -= T.drag * vF * Math.abs(vF);
      vF += accel * dt;
      if (vF > maxSpeed) vF = maxSpeed + (vF - maxSpeed) * Math.exp(-6 * dt);
    } else {
      // airborne: no steering authority, just a touch of air control
      car.yaw += car.steer * 0.55 * dt;
      this.speedLines = Math.max(this.speedLines, 0.5);
    }

    // recompose velocity
    car.vel.x = fx * vF + rx * vL;
    car.vel.z = fz * vF + rz * vL;
    car.pos.x += car.vel.x * dt;
    car.pos.z += car.vel.z * dt;
    speed = Math.hypot(car.vel.x, car.vel.z);
    car.slip = Math.atan2(vL, Math.abs(vF) + 0.5);

    // vertical motion
    if (!car.airborne) {
      const prevY = car.pos.y;
      if (hasGround) {
        car.pos.y = groundY;
        const gv = (car.pos.y - prevY) / Math.max(dt, 0.0001);
        car.groundVy = clamp(gv, -40, 40);
        if (car.pos.y - prevY < -0.6) {
          // ground fell away: launch, kicking up off the ramp slope
          car.airborne = true;
          car.vy = clamp(-car.groundVy, 0, 26) * 0.6 + speed * 0.06;
        } else if (car.groundSlope > 0.04) {
          car.launchSlope = car.groundSlope;
        }
      } else {
        car.airborne = true;
        const kick = (car.launchSlope || 0) * speed * 1.75;
        car.vy = Math.max(0, car.groundVy) * 0.5 + Math.max(kick, speed * 0.05);
        this.audio.land?.(0.2);
      }
    } else {
      car.vy -= 26 * dt;
      car.pos.y += car.vy * dt;
      if (hasGround && car.pos.y <= groundY) {
        const impact = Math.abs(car.vy);
        car.pos.y = groundY;
        car.vy = 0;
        car.airborne = false;
        this.shake = Math.min(1, this.shake + impact * 0.03);
        if (impact > 4) {
          this.audio.land(Math.min(1, impact / 18));
          for (let i = 0; i < 8; i++) this.effects.groundDust(this._tmp.set(car.pos.x, groundY, car.pos.z), 0.8);
          this.emit('land', { impact });
        }
      }
      // fell into the void
      if (!hasGround && car.pos.y < groundY - 4) {
        this.respawn('gap');
        return;
      }
    }

    // walls
    const wallLimit = halfW + 0.35;
    if (Math.abs(lateral) > wallLimit) {
      const overshoot = Math.abs(lateral) - wallLimit;
      const dir = Math.sign(lateral);
      car.pos.addScaledVector(smp.right, -dir * overshoot);
      // kill the outward component of velocity
      const outward = car.vel.dot(smp.right) * dir;
      if (outward > 0) car.vel.addScaledVector(smp.right, -dir * outward * 1.9);
      // small inward nudge so the car never grinds itself to a halt on the wall
      car.vel.addScaledVector(smp.right, -dir * 1.4);
      if (!this.wallCooldown || this.time - this.wallCooldown > 0.22) {
        this.wallCooldown = this.time;
        const speedKeep = T.wallSpeedKeep;
        car.vel.multiplyScalar(speedKeep);
        car.charge = Math.max(0, car.charge - 0.18);
        this.shake = Math.min(1, this.shake + 0.5);
        this.audio.crash(0.5);
        for (let i = 0; i < 10; i++) {
          this.effects.burstSparks(
            this._tmp.copy(car.pos).addScaledVector(smp.right, dir * halfW),
            1,
            9,
          );
        }
        this.emit('wall');
      }
    }

    // hazard collision
    const hit = this.hazards.collide(car.pos, T.carRadius, this.playerS);
    if (hit && hit.lastHit && this.time - hit.lastHit < 0.9) {
      // already punished by this obstacle: just shove the car clear
      const pom = this._tmp.set(car.pos.x - hit.mesh.position.x, 0, car.pos.z - hit.mesh.position.z);
      if (pom.lengthSq() < 0.001) pom.set(1, 0, 0);
      pom.normalize();
      car.pos.addScaledVector(pom, 3.2);
    } else if (hit) {
      hit.lastHit = this.time;
      const away = this._tmp.set(car.pos.x - hit.mesh.position.x, 0, car.pos.z - hit.mesh.position.z);
      if (away.lengthSq() < 0.001) away.set(1, 0, 0);
      away.normalize();
      car.pos.addScaledVector(away, 3.4);
      car.vel.multiplyScalar(T.hitSpeedKeep);
      car.charge *= T.hitChargeKeep;
      car.vy = 2.5;
      car.airborne = true;
      this.shake = Math.min(1.2, this.shake + 0.9);
      this.flash = 0.6;
      this.crashes++;
      if (this.state === 'racing') this.timer = Math.max(0, this.timer - T.hitTimePenalty);
      this.audio.crash(1);
      this.effects.burstSparks(hit.mesh.position.clone().setY(hit.mesh.position.y + 1), 18, 16);
      this.effects.burstShards(hit.mesh.position.clone().setY(hit.mesh.position.y + 1), 8, 8);
      this.emit('crash', { kind: hit.kind });
      this.hud.bumpDamage();
    }

    // charge from drifting
    car.groundSlope = hasGround ? groundSlope : 0;
    if (car.drifting && !car.airborne) {
      const slipFactor = clamp(Math.abs(car.slip) / T.chargeRefSlip, 0, 2.0);
      const speedFactor = clamp(speed / T.chargeRefSpeed, 0, 1.5);
      const grazeMul = grazing ? 1 + T.chargeGrazing : 1;
      if (slipFactor > 0.14 && speed > 14) {
        car.charge = Math.min(1, car.charge + T.chargeFillRate * dt * slipFactor * speedFactor * 1.9 * grazeMul);
        this.driftTime += dt;
        this.longestDrift = Math.max(this.longestDrift, this.driftTime);
        if (grazing) {
          this.effects.burstSparks(
            this._tmp.copy(car.pos).addScaledVector(smp.right, Math.sign(lateral) * halfW),
            1,
            6,
          );
        }
      }
      // drift smoke + skids
      this._smokeAcc = (this._smokeAcc || 0) + dt;
      if (this._smokeAcc > 0.02) {
        this._smokeAcc = 0;
        const back = this._tmp.set(-Math.sin(car.yaw), 0, -Math.cos(car.yaw));
        for (const side of [-1, 1]) {
          const p = new THREE.Vector3(
            car.pos.x + back.x * 1.5 + Math.cos(car.yaw) * side * 0.8,
            car.pos.y,
            car.pos.z + back.z * 1.5 - Math.sin(car.yaw) * side * 0.8,
          );
          this.effects.driftSmoke(p, back, clamp(Math.abs(car.slip), 0.2, 1));
          this.effects.skids.emit(p.x, car.pos.y, p.z, car.yaw, 0.36);
        }
      }
    } else {
      this.driftTime = Math.max(0, this.driftTime - dt * 2);
      if (offroad && speed > 12) {
        this._dustAcc = (this._dustAcc || 0) + dt;
        if (this._dustAcc > 0.05) {
          this._dustAcc = 0;
          this.effects.groundDust(this._tmp.copy(car.pos), 0.6);
        }
      }
    }

    // camera shake from speed and grazing
    if (grazing && speed > 30) this.shake = Math.min(0.5, this.shake + dt * 0.6);

    this.topSpeed = Math.max(this.topSpeed, speed * 3.6);
    this.distance = Math.max(this.distance, near.s);
    car.speed = speed;

    // seals + finish + district-safe respawn point
    this.checkProgress(near.s, district);
    if (!offroad && !car.airborne && !smp.gap && !smp.ramp && Math.abs(near.lateral) < halfW - 3) {
      this.lastSafeS = near.s;
    }

    // audio + visuals
    const rpm = clamp(speed / 78, 0, 1.35) + (car.boosting ? 0.25 : 0);
    this.audio.engine(rpm, throttle, car.drifting, speed);
    this.audio.boost(car.boosting);
    this.audio.drift(car.drifting && Math.abs(car.slip) > 0.2 && speed > 18, clamp(Math.abs(car.slip) * 1.6, 0, 1));
    this.heroCar.headMat.color.setScalar(1);
    const braking = brake && speed > 1;
    this.heroCar.tailGlowMat.opacity = braking ? 0.85 : 0.32;
    this.heroCar.tailMat.color.setHex(braking ? 0xff5a2a : 0xff1e14);
    this.heroCar.flameMat.opacity = car.boosting ? 0.85 : 0;
    const flameScale = car.boosting ? 1 + Math.random() * 0.35 : 0.001;
    this.heroCar.boostFlame.scale.set(flameScale, flameScale, flameScale);
    this.heroCar.wing.rotation.x = damp(
      this.heroCar.wing.rotation.x,
      braking ? 0.22 : car.boosting ? -0.12 : 0,
      6,
      dt,
    );
  }

  checkProgress(s, district) {
    const prev = this._prevPlayerS;
    for (const seal of this.hazards.seals) {
      if (seal.passed) continue;
      if (prev < seal.s && s >= seal.s) {
        seal.passed = true;
        const charged = this.car.charge >= seal.threshold - 0.001;
        if (charged) {
          seal.broken = true;
          this.sealsBroken++;
          this.car.charge = Math.max(0, this.car.charge - seal.threshold);
          this.timer += SEAL_BONUS_TIME;
          this.slowmoTimer = 0.55;
          this.flash = 0.5;
          this.hud.setPips(DISTRICTS.length, this.sealsBroken);
          this.hud.sealBurst(seal.name, SEAL_BONUS_TIME);
          this.audio.sealBreak();
          this.effects.burstShards(seal.position.clone().setY(seal.position.y + 4.5), 70, 20);
          this.effects.burstSparks(seal.position.clone().setY(seal.position.y + 4), 40, 18);
          this.shake = Math.min(1, this.shake + 0.45);
          this.emit('sealBroken', { index: seal.index, name: seal.name });
        } else {
          this.timer = Math.max(0, this.timer - SEAL_PENALTY_TIME);
          this.flash = 0.9;
          this.car.vel.multiplyScalar(0.62);
          this.car.charge *= 0.5;
          this.shake = Math.min(1.2, this.shake + 0.8);
          this.hud.sealFail(seal.name, SEAL_PENALTY_TIME);
          this.audio.sealFail();
          this.effects.burstSparks(seal.position.clone().setY(seal.position.y + 3), 30, 12);
          this.emit('sealFailed', { index: seal.index, name: seal.name });
        }
      }
    }
    if (this.state === 'racing' && s >= this.route.finishS && this.state !== 'finished') {
      this.finish();
    }
    void district;
    this._prevPlayerS = s;
  }

  finish() {
    this.state = 'finished';
    this.finishTime = this.timer;
    this.camMode = 'finish';
    this.slowmoTimer = 1.6;
    this.audio.sealBreak();
    this.audio.finishFanfare();
    this.hud.showResults(this.stats());
    this.emit('finished', this.stats());
    for (let i = 0; i < 6; i++) {
      const p = this.car.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 40, 8 + Math.random() * 18, (Math.random() - 0.5) * 40));
      this.effects.burstShards(p, 24, 16);
    }
  }

  respawn(reason) {
    const isGap = reason === 'gap';
    const s = isGap
      ? Math.max(40, this.route.rampS - 175)
      : Math.max(40, Math.min(this.playerS - 6, this.lastSafeS - 14));
    const smp = this.route.sampleAt(s);
    this.car.pos.copy(smp.p);
    this.car.pos.y = smp.p.y + 0.4;
    this.car.yaw = smp.heading;
    this.car.vel.set(Math.sin(smp.heading), 0, Math.cos(smp.heading)).multiplyScalar(isGap ? 74 : 34);
    this.car.vy = 0;
    this.car.airborne = false;
    this.car.charge = isGap ? 1 : 0.6;
    this.car.launchSlope = 0;
    this.car.sampleHint = Math.round(s / 2);
    this.playerS = s;
    this._prevPlayerS = s;
    this.timer = Math.max(0, this.timer - (isGap ? 3 : 2));
    this.respawns++;
    this.hud.respawnNotice(reason);
    this.emit('respawn', { reason });
    this.audio.crash(0.7);
  }

  stats() {
    return {
      timer: this.timer,
      seals: this.sealsBroken,
      crashes: this.crashes,
      longestDrift: this.longestDrift,
      topSpeed: this.topSpeed,
      distance: this.distance,
      rank: this.rank(),
      car: CARS.find((c) => c.key === this.carKey)?.name || '',
    };
  }

  rank() {
    if (this.state === 'failed') return 'D';
    let score = 0;
    score += this.sealsBroken * 40;
    score += clamp(this.timer / 60, 0, 2) * 30;
    score -= this.crashes * 3;
    if (score >= 330) return 'S';
    if (score >= 265) return 'A';
    if (score >= 195) return 'B';
    if (score >= 110) return 'C';
    return 'D';
  }

  // ---------------------------------------------------------------- camera
  updateCamera(dt) {
    const car = this.car;
    const speed = Math.hypot(car.vel.x, car.vel.z);
    const speedN = clamp(speed / 90, 0, 1.2);
    const cam = this.camera;

    if (this.camMode === 'intro') {
      this.introAngle += dt * 0.16;
      const a = this.introAngle;
      const r = 7.6 + Math.sin(a * 0.6) * 0.9;
      cam.position.set(
        car.pos.x + Math.sin(a) * r,
        car.pos.y + 1.25 + Math.sin(a * 0.9) * 0.3,
        car.pos.z + Math.cos(a) * r,
      );
      this.camPos.copy(cam.position);
      // aim just past the car so it sits in the lower right of the title layout
      const side = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
      const target = new THREE.Vector3().copy(car.pos).addScaledVector(side, -2.1);
      target.y += 0.95;
      this.camLook.lerp(target, 0.18);
      cam.lookAt(this.camLook);
      cam.fov = damp(cam.fov, 40, 3, dt);
      cam.updateProjectionMatrix();
      return;
    }

    if (this.camMode === 'finish') {
      this.introAngle += dt * 0.5;
      const r = 14;
      cam.position.set(
        car.pos.x + Math.sin(this.introAngle) * r,
        car.pos.y + 7 + Math.sin(this.introAngle) * 2,
        car.pos.z + Math.cos(this.introAngle) * r,
      );
      this.camLook.copy(car.pos).add(new THREE.Vector3(0, 1, 0));
      cam.lookAt(this.camLook);
      cam.fov = damp(cam.fov, 48, 3, dt);
      cam.updateProjectionMatrix();
      this.camPos.copy(cam.position);
      return;
    }

    const velYaw = speed > 4 ? Math.atan2(car.vel.x, car.vel.z) : car.yaw;
    let dy = velYaw - car.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    const camYaw = car.yaw + clamp(dy, -0.5, 0.5) * 0.62;
    const back = 6.3 + speedN * 2.0;
    const height = 2.3 + speedN * 0.75;
    const desired = this._tmp.set(
      car.pos.x - Math.sin(camYaw) * back,
      car.pos.y + height,
      car.pos.z - Math.cos(camYaw) * back,
    );
    const lambda = 13 + speedN * 5;
    this.camPos.x = damp(this.camPos.x, desired.x, lambda, dt);
    this.camPos.y = damp(this.camPos.y, desired.y, 5.5, dt);
    this.camPos.z = damp(this.camPos.z, desired.z, lambda, dt);
    cam.position.copy(this.camPos);

    // shake
    this.shake = Math.max(0, this.shake - dt * 2.2);
    const shakeAmt = this.shake * 0.34 + clamp((speed - 60) / 60, 0, 1) * 0.035;
    if (shakeAmt > 0.001) {
      cam.position.x += (Math.random() - 0.5) * shakeAmt;
      cam.position.y += (Math.random() - 0.5) * shakeAmt;
      cam.position.z += (Math.random() - 0.5) * shakeAmt;
    }

    const lookAhead = 11 + speedN * 15;
    this.camLook.x = damp(this.camLook.x, car.pos.x + Math.sin(camYaw) * lookAhead, 12, dt);
    this.camLook.y = damp(this.camLook.y, car.pos.y + 1.15, 9, dt);
    this.camLook.z = damp(this.camLook.z, car.pos.z + Math.cos(camYaw) * lookAhead, 12, dt);
    cam.lookAt(this.camLook);

    // roll into the drift + FOV kick
    const roll = clamp(-car.slip * 0.16 - car.steer * 0.012, -0.09, 0.09);
    cam.rotateZ(damp(0, roll, 1, 1) + roll * 0.6);
    const targetFov = 62 + speedN * 13 + (car.boosting ? 9 : 0);
    cam.fov = damp(cam.fov, targetFov, 4, dt);
    cam.updateProjectionMatrix();
  }

  placeCarVisual() {
    const car = this.car;
    const g = this.heroCar;
    const speed = Math.hypot(car.vel.x, car.vel.z);
    g.root.position.set(car.pos.x, car.pos.y, car.pos.z);
    g.root.rotation.y = car.yaw;
    // suspension lean
    const accel = (car.speed || 0) - (this._lastSpeed || 0);
    this._lastSpeed = car.speed || 0;
    const targetRoll = clamp(-car.slip * 0.18, -0.1, 0.1);
    const targetPitch = clamp(-accel * 0.006, -0.05, 0.05) + (car.boosting ? 0.012 : 0);
    car.roll = damp(car.roll, targetRoll, 6, 1 / 60);
    car.pitch = damp(car.pitch, targetPitch, 5, 1 / 60);
    g.body.rotation.z = car.roll;
    g.body.rotation.x = car.pitch;
    g.body.position.y = damp(g.body.position.y, car.airborne ? 0.06 : 0, 6, 1 / 60);
    // wheels
    car.wheelSpin += (speed * 1.0) / 0.365 / 60;
    g.wheels.forEach((w) => {
      w.spin.rotation.x = -car.wheelSpin;
      if (w.front) w.hub.rotation.y = car.steer * 0.42;
    });
    // headlight cones only in the dark districts
    const dawn = this.route.districts[this.districtIndex]?.data.dawn ?? 0;
    g.beams.visible = dawn < 0.75;
    void speed;
  }

  updateHud() {
    if (!this.hud) return;
    const kmh = Math.max(0, Math.hypot(this.car.vel.x, this.car.vel.z) * 3.6);
    this.hud.setSpeed(kmh, this.car.boosting);
    this.hud.setCharge(this.car.charge);
    this.hud.setTimer(this.timer);
    this.hud.setProgress(this.playerS / this.route.length);
    const seal = this.hazards.seals.find((s) => !s.passed && s.s > this.playerS);
    this.hud.setSealTarget(seal, this.car.charge, this.playerS);
    this.hud.setCountdown(this.state === 'countdown' ? Math.ceil(this.countdown) : 0);
  }
}
