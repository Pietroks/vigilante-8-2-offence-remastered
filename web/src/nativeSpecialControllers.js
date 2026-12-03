import { resetSuspension } from './vehicleSuspension.js';

// Controller topology decoded from TSUNAMI/LUNAR/GRBLDER/STINGER/CORSAIR/EXCELSR/VERTIGO/HALFTRAK/FRONTIER.DLL.
// 60 ticks/s, distances, speeds, damage and simplified rig animation are remaster
// calibration. In particular Compactor does not yet reproduce all 56 rig states.
export const NATIVE_CONTROLLER_STYLES = new Set([
  'hook', 'riptide', 'lunar', 'scrap', 'timewarp',
  'laser', 'lightning', 'disruptor', 'railgun', 'tomahawk',
]);
export const NATIVE_CONTROLLER_TICKS = Object.freeze({
  towPull: 30, towTotal: 45,
  riftDash: 50 + 30 + 15, collector: 239, hardWarmup: 29, hardFlight: 120, hardBurst: 90,
  // #06 CORSAIR.DLL — Mega Collider
  colliderSegments: 15, colliderStep: 2, colliderHold: 60, colliderPreShrink: 5, colliderShrink: 30,
  // #09 EXCELSR.DLL — Chain Lightning
  chainLifetime: 180, chainSparkInterval: 40, chainWildMin: 5,
  // #15 VERTIGO.DLL — Star Power
  starLockMax: 95, starCharge: 12, starBeam: 180,
  // #16 HALFTRAK.DLL — Hades Gate
  hadesRingCount: 19, hadesRingInterval: 7, hadesRingLife: 90,
  hadesDive: 30, hadesUnderground: 60, hadesPreErupt: 30, hadesErupt: 45, hadesEmerge: 45,
  hadesHazardLife: 300, hadesRipple: 257,
  // #17 FRONTIER.DLL — Tribal Magic
  tribalHuntMax: 450, tribalTornadoLife: 330, tribalTornadoShrink: 30,
});
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const motion = ['vx', 'vy', 'vz', 'yawRate', 'impactYawRate'];

export class NativeSpecialControllers {
  constructor(api) { this.api = api; this.active = []; }
  busy(car) { return Boolean(car.nativeControl || this.active.some(s => s.car === car && !s.ownerReleased)); }
  lock(car, state, restoreMotion = false) {
    if (car.nativeControl) return false;
    const saved = Object.fromEntries(motion.map(k => [k, car[k] || 0]));
    const pose = Object.fromEntries(['x', 'y', 'z', 'yaw', 'pitch', 'roll'].map(k => [k, car[k] || 0]));
    car.nativeControl = { state, saved, restoreMotion, pose };
    motion.forEach(k => { car[k] = 0; });
    state.locks.add(car);
    return true;
  }
  unlock(car, state) {
    const lock = car.nativeControl;
    if (lock?.state !== state) return;
    if (lock.restoreMotion) Object.assign(car, lock.saved);
    car.pitch = lock.pose.pitch; car.roll = lock.pose.roll;
    delete car.nativeControl;
    state.locks.delete(car);
    resetSuspension(car);
  }
  visualScale(s, car, value) {
    const visual = this.api.visual(car);
    if (!visual) return;
    if (!s.visuals.has(visual)) s.visuals.set(visual, visual.scale.clone());
    visual.scale.copy(s.visuals.get(visual)).multiplyScalar(value);
  }
  placeFull(mesh, x, y, z, yaw, pitch = 0, roll = 0, sx = 1, sy = sx, sz = sx) {
    if (!mesh) return;
    if (this.api.placeTransform) {
      this.api.placeTransform(mesh, x, y, z, yaw, pitch, roll, sx, sy, sz);
    } else {
      this.api.place(mesh, x, y, z, yaw, sx);
    }
  }
  setVisible(mesh, visible) {
    if (!mesh) return;
    if (this.api.setVisible) this.api.setVisible(mesh, visible);
    else mesh.visible = visible;
  }
  snapChain(s, fromIndex = 0) {
    if (!s.links) return;
    for (let i = fromIndex; i < s.links.length; i++) {
      const link = s.links[i];
      if (link.toCar && link.toCar._electrocutedBy === s) delete link.toCar._electrocutedBy;
      this.api.remove(link.boltMesh);
      this.api.remove(link.auraMesh);
    }
    s.links.length = fromIndex;
  }
  finish(s) {
    for (const car of [...s.locks]) this.unlock(car, s);
    for (const [visual, scale] of s.visuals) visual.scale.copy(scale);
    this.api.remove(s.mesh);
    if (s.segments) {
      for (const seg of s.segments) this.api.remove(seg.mesh);
      this.api.remove(s.emitterMesh);
      this.api.remove(s.tipMesh);
    }
    if (s.links) {
      this.snapChain(s, 0);
      this.api.remove(s.flareMesh);
      this.api.remove(s.wildBoltMesh);
    }
    if (s.style === 'disruptor') {
      this.api.remove(s.satMesh);
      this.api.remove(s.reticleMesh);
      this.api.remove(s.lockMesh);
      this.api.remove(s.beamMesh);
      this.api.remove(s.scorchMesh);
    }
    if (s.style === 'railgun') {
      // Always restore Goliath visibility on finish/interrupt (HALFTRAK.DLL safety).
      this.setVisible(this.api.visual(s.car), true);
      if (s.rings) for (const r of s.rings) this.api.remove(r.mesh);
      this.api.remove(s.portalMesh);
    }
    if (s.style === 'tomahawk') {
      this.api.remove(s.eagleMesh);
      this.api.remove(s.tornadoMesh);
      if (s.trails) for (const t of s.trails) this.api.remove(t.mesh);
    }
    if (s.style === 'hook') {
      this.api.remove(s.hookMesh);
      if (s.chainMeshes) for (const m of s.chainMeshes) this.api.remove(m);
    }
    s.done = true;
  }
  clear() { for (const s of this.active) this.finish(s); this.active.length = 0; }
  start(style, owner, car, target, variant, damageMultiplier) {
    if (!NATIVE_CONTROLLER_STYLES.has(style) || this.busy(car)) return false;
    const s = { style, owner, car, target, variant, damageMultiplier, age: 0, phase: 'opening',
      locks: new Set(), visuals: new Map(), hit: new Set(), freezes: [], done: false };
    if (style === 'hook') {
      if (!this.startTowTwister(s)) return false;
    } else if (style === 'riptide') {
      this.lock(car, s);
      s.mesh = this.api.model(`rift_blade_${variant}`);
    } else if (style === 'timewarp') {
      s.mesh = this.api.model(`hard_time_${variant}`);
      s.x = car.x; s.y = car.y + 1.8; s.z = car.z;
      s.yaw = car.yaw;
    } else if (style === 'laser') {
      this.startMegaCollider(s);
    } else if (style === 'lightning') {
      this.startChainLightning(s);
    } else if (style === 'disruptor') {
      this.startStarPower(s);
    } else if (style === 'railgun') {
      if (!this.startHadesGate(s)) return false;
    } else if (style === 'tomahawk') {
      this.startTribalMagic(s);
    }
    this.active.push(s);
    return true;
  }
  candidates(s) { return this.api.actors().filter(c => c !== s.car && this.api.alive(c)); }
  releaseVictim(s, launch) {
    const v = s.victim;
    if (!v) return;
    this.unlock(v, s);
    if (launch && this.api.alive(v)) {
      v.vx = (s.car.vx || 0) + Math.sin(s.car.yaw) * 26;
      v.vz = (s.car.vz || 0) + Math.cos(s.car.yaw) * 26;
      v.vy = s.style === 'lunar' ? 23 : 15;
      v.impactYawRate = s.style === 'lunar' ? 4 : -5;
      v.grounded = false;
    }
    s.victim = null;
  }
  tickCapture(s, dt) {
    const c = s.car, fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    const anchor = { x: c.x + fx * 4, y: c.y + 1.5, z: c.z + fz * 4 };
    if (!s.victim) {
      // Contact at the front attachment, not an instantaneous remote abduction.
      const victim = this.candidates(s).find(v => !v.nativeControl && distance(v, anchor) < 3.8 && Math.abs(v.y - c.y) < 3.5);
      if (victim && this.lock(victim, s)) { s.victim = victim; s.captureAge = s.age; }
    }
    if (s.victim) {
      const v = s.victim;
      if (!this.api.alive(v)) { this.releaseVictim(s, false); this.finish(s); return; }
      const held = s.age - s.captureAge;
      if (s.style === 'lunar' && held >= (s.nextDamage || 0.5)) {
        s.nextDamage = held + 0.5;
        this.api.damage(v, 6 * s.damageMultiplier, s);
      }
      // LUNAR 0x270..0x2CC halves distance to the gripping attachment per tick.
      const k = 1 - Math.pow(0.5, dt * 60);
      v.x += (anchor.x - v.x) * k; v.z += (anchor.z - v.z) * k;
      v.y += (anchor.y + (s.style === 'scrap' ? Math.min(held * 2, 2) : 0) - v.y) * k;
      v.yaw = c.yaw + held * (s.style === 'lunar' ? 5 : 1.5);
      v.grounded = false;
      if (s.style === 'scrap') {
        const squeeze = Math.max(0.45, 1 - Math.max(0, held - 0.5) * 0.45);
        this.visualScale(s, v, squeeze);
        v.roll = Math.sin(held * 42) * 0.09;
        if (held >= 1.5 && !s.crushed) {
          s.crushed = true; this.api.damage(v, 55 * s.damageMultiplier, s);
        }
        if (held >= 2.5) {
          this.api.damage(v, 35 * s.damageMultiplier, s);
          this.releaseVictim(s, true); this.finish(s); return;
        }
      }
    }
    if (s.age >= NATIVE_CONTROLLER_TICKS.collector / 60) {
      this.releaseVictim(s, true); this.finish(s);
    }
  }
  tickRift(s, dt) {
    const c = s.car, opening = 0.5, dashEnd = opening + NATIVE_CONTROLLER_TICKS.riftDash / 60;
    let blend;
    if (s.age < opening) blend = s.age / opening;
    else if (s.age < dashEnd) {
      blend = 1;
      if (s.target && this.api.alive(s.target)) {
        const desired = Math.atan2(s.target.x - c.x, s.target.z - c.z);
        const delta = Math.atan2(Math.sin(desired - c.yaw), Math.cos(desired - c.yaw));
        c.yaw += Math.max(-dt * 2.5, Math.min(dt * 2.5, delta));
      }
      const x = c.x + Math.sin(c.yaw) * 55 * dt, z = c.z + Math.cos(c.yaw) * 55 * dt;
      if (!this.api.blocked(x, c.y + 1, z)) {
        c.x = x; c.z = z; c.y = this.api.height(x, z, c.y);
      } else s.age = dashEnd;
      for (const v of this.candidates(s)) {
        if (distance(v, c) < 4 && Math.abs(v.y - c.y) < 4 && !s.hit.has(v)) {
          s.hit.add(v); this.api.damage(v, 65 * s.damageMultiplier, s);
        }
      }
    } else blend = Math.max(0, 1 - (s.age - dashEnd) / 0.25);
    this.visualScale(s, c, 1 - 0.9 * blend);
    this.api.place(s.mesh, c.x, c.y, c.z, c.yaw, 0.1 + 0.9 * blend);
    if (s.age >= dashEnd + 0.25) this.finish(s);
  }
  detonate(s) {
    this.api.remove(s.mesh);
    s.mesh = this.api.model(`hard_time_burst_${s.variant}`);
    s.phase = 'burst'; s.burstAge = s.age;
    // STINGER 0x3A8 radius squared 100; 0x3C0..0x410 uses distance to
    // determine suspension duration. World scale remains calibrated here.
    for (const v of [...this.candidates(s), ...this.api.projectiles().filter(p => p.owner !== s.owner)]) {
      const d = distance(v, s);
      if (d >= 10 || Math.abs(v.y - s.y) > 10 || !this.lock(v, s, true)) continue;
      s.freezes.push({ car: v, until: s.age + (240 + (10 - d) * 24) / 60 });
    }
  }
  tickTime(s, dt) {
    if (s.phase === 'opening') {
      // Object grows at the firing mount before it flies (STINGER 29 ticks).
      s.x = s.car.x + Math.sin(s.car.yaw) * 2; s.z = s.car.z + Math.cos(s.car.yaw) * 2;
      s.y = s.car.y + 1.8; s.yaw = s.car.yaw;
      if (s.age >= NATIVE_CONTROLLER_TICKS.hardWarmup / 60) {
        s.phase = 'flight'; s.flightAge = s.age;
        s.vx = Math.sin(s.yaw) * 42 + (s.car.vx || 0);
        s.vz = Math.cos(s.yaw) * 42 + (s.car.vz || 0);
      }
    } else if (s.phase === 'flight') {
      s.x += s.vx * dt; s.z += s.vz * dt;
      const contact = this.candidates(s).some(v => distance(v, s) < 2.8 && Math.abs(v.y + 1 - s.y) < 3);
      if (contact || this.api.blocked(s.x, s.y, s.z) || s.y <= this.api.height(s.x, s.z, s.y)
        || s.age - s.flightAge >= NATIVE_CONTROLLER_TICKS.hardFlight / 60) this.detonate(s);
    } else {
      for (const f of s.freezes) {
        if (s.age >= f.until || !this.api.alive(f.car)) this.unlock(f.car, s);
        else if (f.car.nativeControl?.state === s) {
          Object.assign(f.car, f.car.nativeControl.pose);
          motion.forEach(k => { f.car[k] = 0; });
        }
      }
      if (s.age - s.burstAge >= NATIVE_CONTROLLER_TICKS.hardBurst / 60) {
        this.api.remove(s.mesh); s.mesh = null;
        if (s.locks.size === 0) this.finish(s);
      }
    }
    this.api.place(s.mesh, s.x, s.y, s.z, s.yaw, s.phase === 'opening' ? Math.min(1, 0.1 + s.age * 2) : 1);
  }
  // #06 Palomino XIII — Mega Collider (CORSAIR.DLL 0x738, controller 0x234, segment contact 0x60)
  startMegaCollider(s) {
    s.phase = 'extending';
    s.phaseAge = 0;
    s.stepAccum = 0;
    s.revealedCount = 0;
    s.crossScale = 1;
    s.flipBit = 0;
    s.segLen = 4.2;
    s.emitterMesh = this.api.model(`mega_emitter_${s.variant}`);
    s.tipMesh = this.api.model(`mega_tip_${s.variant}`);
    s.segments = Array.from({ length: NATIVE_CONTROLLER_TICKS.colliderSegments }, () => {
      const mesh = this.api.model(`mega_seg_${s.variant}`);
      this.setVisible(mesh, false);
      return { mesh, hitSet: new Set() };
    });
    this.setVisible(s.tipMesh, false);
  }
  tickMegaCollider(s, dt) {
    const c = s.car;
    // CORSAIR.DLL 0x44C..0x500 damps firing car linear & angular velocity by 25%/tick.
    const damp = Math.pow(0.75, dt * 60);
    c.vx = (c.vx || 0) * damp;
    c.vz = (c.vz || 0) * damp;
    c.yawRate = (c.yawRate || 0) * damp;

    s.phaseAge += dt;
    s.flipBit ^= 1;
    if (s.phase === 'extending') {
      s.stepAccum += dt;
      const stepDur = NATIVE_CONTROLLER_TICKS.colliderStep / 60;
      while (s.stepAccum >= stepDur && s.revealedCount < s.segments.length) {
        s.stepAccum -= stepDur;
        s.revealedCount++;
      }
      if (s.revealedCount >= s.segments.length) {
        s.phase = 'holding';
        s.phaseAge = 0;
      }
    } else if (s.phase === 'holding') {
      if (s.phaseAge >= NATIVE_CONTROLLER_TICKS.colliderHold / 60) {
        s.phase = 'preShrink';
        s.phaseAge = 0;
      }
    } else if (s.phase === 'preShrink') {
      if (s.phaseAge >= NATIVE_CONTROLLER_TICKS.colliderPreShrink / 60) {
        s.phase = 'shrinking';
        s.phaseAge = 0;
        s.crossScale = 1;
      }
    } else if (s.phase === 'shrinking') {
      // CORSAIR.DLL 0x408 decrements transverse scale by -129/4096 per tick over 30 ticks.
      s.crossScale = Math.max(0.02, s.crossScale - dt * 60 * (129 / 4096));
      if (s.phaseAge >= NATIVE_CONTROLLER_TICKS.colliderShrink / 60) {
        this.finish(s);
        return;
      }
    }

    const pitch = c.pitch || 0;
    const cp = Math.cos(pitch);
    const fx = Math.sin(c.yaw) * cp, fy = -Math.sin(pitch), fz = Math.cos(c.yaw) * cp;
    const ox = c.x + fx * 2.1, oy = c.y + 1.85 + fy * 2.1, oz = c.z + fz * 2.1;
    this.placeFull(s.emitterMesh, ox, oy, oz, c.yaw, pitch, 0, 1, 1, 1);

    const canHit = s.phase === 'extending' || s.phase === 'holding' || (s.phase === 'shrinking' && s.crossScale >= 0.25);
    const actors = canHit ? this.candidates(s) : [];
    for (let i = 0; i < s.segments.length; i++) {
      const seg = s.segments[i];
      const visible = i < s.revealedCount;
      this.setVisible(seg.mesh, visible);
      if (!visible) continue;
      const distFwd = (i + 0.5) * s.segLen;
      const sx = ox + fx * distFwd, sy = oy + fy * distFwd, sz = oz + fz * distFwd;
      const roll = ((i + s.flipBit) & 1) ? Math.PI : 0;
      this.placeFull(seg.mesh, sx, sy, sz, c.yaw, pitch, roll, s.crossScale, s.crossScale, 1);
      for (const v of actors) {
        if (seg.hitSet.has(v)) continue;
        if (Math.hypot(v.x - sx, v.z - sz) < 2.8 && Math.abs((v.y + 1.2) - sy) < 3.2) {
          seg.hitSet.add(v);
          this.api.damage(v, 7 * s.damageMultiplier, s);
          if (this.api.applyImpulse) {
            this.api.applyImpulse(v, fx * 9, 6.5, fz * 9, 0, 0);
          } else {
            v.vx = (v.vx || 0) + fx * 9;
            v.vz = (v.vz || 0) + fz * 9;
            v.vy = Math.max(v.vy || 0, 0) + 6.5;
            v.grounded = false;
          }
          this.api.fx?.('sparkBurst', { x: v.x, y: v.y + 1.3, z: v.z, color: 0x00f2ff, count: 4 });
        }
      }
    }

    if (s.revealedCount > 0) {
      const tipDist = s.revealedCount * s.segLen;
      const ex = ox + fx * tipDist, ey = oy + fy * tipDist, ez = oz + fz * tipDist;
      this.setVisible(s.tipMesh, true);
      this.placeFull(s.tipMesh, ex, ey, ez, c.yaw, pitch, 0, s.crossScale, s.crossScale, s.crossScale);
      this.api.fx?.('colliderBeam', { ox, oy, oz, ex, ey, ez, crossScale: s.crossScale, flipBit: s.flipBit });
    }
  }
  // #09 Excelsior Stretch — Chain Lightning (EXCELSR.DLL 0x93C, active chain 0x0F8)
  startChainLightning(s) {
    s.phase = 'active';
    s.maxPrimaryRange = 54;
    s.maxHopRange = 36;
    s.links = [];
    s.sparkAccum = 0;
    s.dotAccum = 0;
    s.wildTimer = 0;
    s.wildPoint = null;
    s.flareMesh = this.api.model(`chain_flare_${s.variant}`);
    s.wildBoltMesh = null;

    const eligible = c => !this.api.hasShield?.(c) && !c._electrocutedBy;
    const pool = this.candidates(s).filter(eligible);
    let best = null, bestD = s.maxPrimaryRange;
    for (const v of pool) {
      const d = distance(s.car, v);
      if (d <= bestD) { bestD = d; best = v; }
    }
    const chained = new Set();
    let prev = s.car;
    let cur = best;
    while (cur) {
      chained.add(cur);
      cur._electrocutedBy = s;
      const boltMesh = this.api.model(`chain_bolt_${s.variant}`);
      const auraMesh = this.api.model(`chain_aura_${s.variant}`);
      s.links.push({ fromCar: prev, toCar: cur, boltMesh, auraMesh });
      // EXCELSR.DLL 0xD90 / 0x11C4 applies heavy initial strike damage (-100 native).
      this.api.damage(cur, 28 * s.damageMultiplier, s);
      this.api.fx?.('sparkBurst', { x: cur.x, y: cur.y + 1.4, z: cur.z, color: 0xffe066, count: 6 });

      // Greedy hop scan (0xF78..0x1284) to nearest un-electrocuted rival within hop range.
      let next = null, nextD = s.maxHopRange;
      for (const cand of pool) {
        if (chained.has(cand) || !eligible(cand)) continue;
        const d = distance(cur, cand);
        if (d <= nextD) { nextD = d; next = cand; }
      }
      prev = cur;
      cur = next;
    }
  }
  tickChainLightning(s, dt) {
    if (s.age >= NATIVE_CONTROLLER_TICKS.chainLifetime / 60) {
      this.finish(s);
      return;
    }
    const c = s.car;
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    const ox = c.x + fx * 1.9, oy = c.y + 1.9, oz = c.z + fz * 1.9;
    this.placeFull(s.flareMesh, ox, oy, oz, c.yaw, 0, s.age * 16, 1, 1, 1);

    if (s.links.length > 0) {
      const first = s.links[0].toCar;
      // EXCELSR.DLL 0x4C4..0x604: stretching beyond max primary link snaps the entire chain.
      if (!this.api.alive(first) || this.api.hasShield?.(first) || distance(c, first) > s.maxPrimaryRange * 1.15) {
        this.snapChain(s, 0);
      } else {
        for (let i = 1; i < s.links.length; i++) {
          const link = s.links[i];
          if (!this.api.alive(link.toCar) || this.api.hasShield?.(link.toCar)
            || distance(link.fromCar, link.toCar) > s.maxHopRange * 1.3) {
            this.snapChain(s, i);
            break;
          }
        }
      }
    }

    if (s.links.length > 0) {
      s.dotAccum += dt;
      s.sparkAccum += dt;
      const doDot = s.dotAccum >= 1 / 15;
      if (doDot) s.dotAccum -= 1 / 15;
      const doSpark = s.sparkAccum >= NATIVE_CONTROLLER_TICKS.chainSparkInterval / 60;
      if (doSpark) s.sparkAccum -= NATIVE_CONTROLLER_TICKS.chainSparkInterval / 60;

      for (let i = 0; i < s.links.length; i++) {
        const link = s.links[i];
        const ax = i === 0 ? ox : link.fromCar.x;
        const ay = i === 0 ? oy : link.fromCar.y + 1.4;
        const az = i === 0 ? oz : link.fromCar.z;
        const bx = link.toCar.x, by = link.toCar.y + 1.4, bz = link.toCar.z;
        const dx = bx - ax, dy = by - ay, dz = bz - az;
        const dist = Math.max(0.5, Math.hypot(dx, dy, dz));
        const yaw = Math.atan2(dx, dz);
        const pitch = -Math.asin(Math.max(-1, Math.min(1, dy / dist)));
        this.placeFull(link.boltMesh, (ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5, yaw, pitch, s.age * 24, 1, 1, Math.max(0.4, dist / 6));
        this.placeFull(link.auraMesh, bx, by, bz, link.toCar.yaw + s.age * 8, 0, 0, 1.15, 1.15, 1.15);
        this.api.fx?.('lightningArc', { x0: ax, y0: ay, z0: az, x1: bx, y1: by, z1: bz, color: i === 0 ? 0xffe066 : 0x99eeff });

        // EXCELSR.DLL 0x1DC..0x264 continuous electrocution jitter + 0x3AC (-2 DoT).
        if (this.api.applyImpulse) {
          this.api.applyImpulse(link.toCar, (Math.random() - 0.5) * 2.2, 0.9, (Math.random() - 0.5) * 2.2, 0, 0);
        } else {
          link.toCar.vy = (link.toCar.vy || 0) + 0.9 * dt * 10;
        }
        if (doDot) this.api.damage(link.toCar, 1.2 * s.damageMultiplier, s);
      }
      if (doSpark) {
        const p = s.links[0].toCar;
        this.api.fx?.('sparkBurst', { x: p.x, y: p.y + 1.5, z: p.z, color: 0xffe066, count: 5 });
        this.api.fx?.('sfx', { kind: 'chain_zap', x: p.x, y: p.y + 1.5, z: p.z, isPlayer: s.owner === 'player' });
      }
    } else {
      // Untethered wild crackling arc (EXCELSR.DLL 0x620..0x738, retargets every 5..14 ticks).
      s.wildTimer -= dt;
      if (s.wildTimer <= 0 || !s.wildPoint) {
        s.wildTimer = (NATIVE_CONTROLLER_TICKS.chainWildMin + Math.floor(Math.random() * 10)) / 60;
        const spread = (Math.random() - 0.5) * 1.1;
        const len = 16 + Math.random() * 12;
        const wy = c.yaw + spread;
        s.wildPoint = { x: ox + Math.sin(wy) * len, y: oy + (Math.random() - 0.3) * 4, z: oz + Math.cos(wy) * len };
      }
      if (!s.wildBoltMesh) s.wildBoltMesh = this.api.model(`chain_bolt_${s.variant}`);
      const wp = s.wildPoint;
      const dx = wp.x - ox, dy = wp.y - oy, dz = wp.z - oz;
      const dist = Math.max(0.5, Math.hypot(dx, dy, dz));
      this.placeFull(s.wildBoltMesh, (ox + wp.x) * 0.5, (oy + wp.y) * 0.5, (oz + wp.z) * 0.5,
        Math.atan2(dx, dz), -Math.asin(Math.max(-1, Math.min(1, dy / dist))), s.age * 28, 1, 1, dist / 6);
      this.api.fx?.('lightningArc', { x0: ox, y0: oy, z0: oz, x1: wp.x, y1: wp.y, z1: wp.z, color: 0xffe066 });
    }
  }
  // #15 Vertigo — Star Power (VERTIGO.DLL 0xCE8, satellite controller 0x124)
  startStarPower(s) {
    const c = s.car;
    s.phase = 'approach';
    s.phaseAge = 0;
    s.x = c.x;
    s.y = c.y + 6.5;
    s.z = c.z;
    s.yaw = c.yaw;
    s.spin = 0;
    s.fallbackX = c.x + Math.sin(c.yaw) * 32;
    s.fallbackZ = c.z + Math.cos(c.yaw) * 32;
    s.beamHitCd = new Map();
    s.scorchAccum = 0;
    s.satMesh = this.api.model(`star_sat_${s.variant}`);
    s.reticleMesh = null;
    s.lockMesh = null;
    s.beamMesh = null;
    s.scorchMesh = null;
  }
  tickStarPower(s, dt) {
    s.phaseAge += dt;
    s.spin += dt * 4.2;
    const hasLiveTarget = s.target && this.api.alive(s.target);
    const tx = hasLiveTarget ? s.target.x : s.fallbackX;
    const tz = hasLiveTarget ? s.target.z : s.fallbackZ;
    const moveToward = (gx, gz, speed) => {
      const dx = gx - s.x, dz = gz - s.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.01) {
        const step = Math.min(d, speed * dt);
        s.x += (dx / d) * step;
        s.z += (dz / d) * step;
      }
      return d;
    };
    const groundY = this.api.height(s.x, s.z, s.y);
    const hoverY = groundY + 16;

    if (s.phase === 'approach') {
      const d = moveToward(tx, tz, 46);
      s.y += (hoverY - s.y) * Math.min(1, dt * 6);
      if (d < 22 || s.phaseAge >= 0.75) {
        s.phase = 'lock';
        s.phaseAge = 0;
        s.reticleMesh = this.api.model(`star_reticle_${s.variant}`);
        s.lockMesh = this.api.model(`star_lock_${s.variant}`);
      }
    } else if (s.phase === 'lock') {
      moveToward(tx, tz, 36);
      s.y += (hoverY - s.y) * Math.min(1, dt * 6);
      this.placeFull(s.reticleMesh, s.x, groundY + 0.18, s.z, s.spin * 1.4, 0, 0, 1.4, 1.4, 1.4);
      this.placeFull(s.lockMesh, s.x, s.y - 1.5, s.z, -s.spin, 0, 0, 1, 1, 1);
      // VERTIGO.DLL 0x4F8..0x5EC: locks after 95 ticks OR early when directly overhead.
      const arrived = Math.abs(tx - s.x) <= 4.5 && Math.abs(tz - s.z) <= 4.5;
      if (arrived || s.phaseAge >= NATIVE_CONTROLLER_TICKS.starLockMax / 60) {
        this.api.remove(s.reticleMesh); s.reticleMesh = null;
        this.api.remove(s.lockMesh); s.lockMesh = null;
        s.beamMesh = this.api.model(`star_beam_${s.variant}`);
        this.api.fx?.('sfx', { kind: 'star_lock', x: s.x, y: s.y, z: s.z, isPlayer: s.owner === 'player' });
        s.phase = 'charge';
        s.phaseAge = 0;
      }
    } else if (s.phase === 'charge') {
      s.y += (hoverY - s.y) * Math.min(1, dt * 6);
      const frac = Math.min(1, s.phaseAge / (NATIVE_CONTROLLER_TICKS.starCharge / 60));
      this.placeFull(s.beamMesh, s.x, (s.y + groundY) * 0.5, s.z, s.spin, 0, 0, 0.25 + 0.75 * frac, 1, 0.25 + 0.75 * frac);
      if (s.phaseAge >= NATIVE_CONTROLLER_TICKS.starCharge / 60) {
        s.scorchMesh = this.api.model(`star_scorch_${s.variant}`);
        s.phase = 'beam';
        s.phaseAge = 0;
      }
    } else if (s.phase === 'beam') {
      moveToward(tx, tz, 14);
      const gY = this.api.height(s.x, s.z, s.y);
      s.y += ((gY + 16) - s.y) * Math.min(1, dt * 6);
      this.placeFull(s.beamMesh, s.x, (s.y + gY) * 0.5, s.z, s.spin * 2, 0, 0, 1, 1, 1);
      this.placeFull(s.scorchMesh, s.x, gY + 0.16, s.z, s.spin, 0, 0, 1.35, 1.35, 1.35);
      this.api.fx?.('starBeam', { x: s.x, y: s.y, z: s.z, groundY: gY });

      s.scorchAccum += dt;
      if (s.scorchAccum >= 0.12) {
        s.scorchAccum -= 0.12;
        this.api.fx?.('scorchMark', { x: s.x, y: gY + 0.12, z: s.z, color: 0xff4d94 });
        this.api.fx?.('sfx', { kind: 'star_beam', x: s.x, y: gY + 1.0, z: s.z, isPlayer: s.owner === 'player' });
      }
      // Beam column contact (VERTIGO.DLL 0x994..0xA14)
      for (const v of this.candidates(s)) {
        if (distance(v, s) < 4.6) {
          const nextHit = s.beamHitCd.get(v) || 0;
          if (s.age >= nextHit) {
            s.beamHitCd.set(v, s.age + 0.25);
            this.api.damage(v, 11 * s.damageMultiplier, s);
            if (this.api.applyImpulse) this.api.applyImpulse(v, 0, 5.5, 0, 0, 0);
            else { v.vy = (v.vy || 0) + 5.5; v.grounded = false; }
            this.api.fx?.('sparkBurst', { x: v.x, y: v.y + 1.3, z: v.z, color: 0xff4d94, count: 4 });
          }
        }
      }
      if (s.phaseAge >= NATIVE_CONTROLLER_TICKS.starBeam / 60) {
        this.api.remove(s.beamMesh); s.beamMesh = null;
        this.api.remove(s.scorchMesh); s.scorchMesh = null;
        s.phase = 'return';
        s.phaseAge = 0;
      }
    } else if (s.phase === 'return') {
      const k = Math.min(1, dt * 8);
      s.x += (s.car.x - s.x) * k;
      s.y += ((s.car.y + 6.5) - s.y) * k;
      s.z += (s.car.z - s.z) * k;
      if (s.phaseAge >= 0.55) {
        this.finish(s);
        return;
      }
    }

    this.placeFull(s.satMesh, s.x, s.y, s.z, s.spin, Math.sin(s.spin * 0.6) * 0.12, 0, 1.2, 1.2, 1.2);
  }
  // #16 Goliath Halftrack — Hades Gate (HALFTRAK.DLL 0x1494, controller 0x8DC, hazard 0x64C, ripple 0x090)
  startHadesGate(s) {
    const c = s.car;
    if (this.api.isGrounded && !this.api.isGrounded(c)) return false;
    const hasTarget = s.target && this.api.alive(s.target);
    let destX = hasTarget ? s.target.x : c.x + Math.sin(c.yaw) * 40;
    let destZ = hasTarget ? s.target.z : c.z + Math.cos(c.yaw) * 40;
    const b = this.api.arenaBounds?.();
    if (b) {
      if (hasTarget && (destX < b.minX || destX > b.maxX || destZ < b.minZ || destZ > b.maxZ)) return false;
      destX = Math.max(b.minX, Math.min(b.maxX, destX));
      destZ = Math.max(b.minZ, Math.min(b.maxZ, destZ));
    }
    if (!this.lock(c, s, false)) return false;
    s.phase = 'opening';
    s.phaseAge = 0;
    s.originX = c.x;
    s.originY = this.api.height(c.x, c.z, c.y);
    s.originZ = c.z;
    s.destX = destX;
    s.destZ = destZ;
    s.rings = [];
    s.ringsSpawned = 0;
    s.ringAccum = 0;
    s.portalMesh = null;
    s.hazardAge = 0;
    s.flameCount = 0;
    s.flameAccum = 0;
    s.hazardHitCd = new Map();
    s.warningEmitted = false;
    return true;
  }
  tickHadesHazard(s, dt) {
    s.hazardAge += dt;
    const gY = this.api.height(s.destX, s.destZ, s.car.y);
    this.placeFull(s.portalMesh, s.destX, gY + 0.16, s.destZ, s.hazardAge * 2.4, 0, 0, 1.6, 1.6, 1.6);
    // HALFTRAK.DLL 0x870..0x880: spawns 12 rising flames every 3 ticks.
    if (s.flameCount < 12) {
      s.flameAccum += dt;
      while (s.flameAccum >= 3 / 60 && s.flameCount < 12) {
        s.flameAccum -= 3 / 60;
        s.flameCount++;
        const ox = s.destX + (Math.random() - 0.5) * 4.5;
        const oz = s.destZ + (Math.random() - 0.5) * 4.5;
        this.api.fx?.('fireGeyser', { x: ox, y: gY + 0.4, z: oz, count: 1 });
      }
    }
    // HALFTRAK.DLL 0x71C..0x774: blasts hit rivals skyward + fire damage.
    for (const v of this.candidates(s)) {
      if (Math.hypot(v.x - s.destX, v.z - s.destZ) < 6.5) {
        const nextHit = s.hazardHitCd.get(v) || 0;
        if (s.age >= nextHit) {
          s.hazardHitCd.set(v, s.age + 0.8);
          this.api.damage(v, 38 * s.damageMultiplier, s);
          if (this.api.applyImpulse) this.api.applyImpulse(v, (Math.random() - 0.5) * 8, 26, (Math.random() - 0.5) * 8, 5, 0);
          else { v.vy = 26; v.grounded = false; }
          this.api.fx?.('sparkBurst', { x: v.x, y: v.y + 1.5, z: v.z, color: 0xff3838, count: 6 });
        }
      }
    }
  }
  tickHadesGate(s, dt) {
    const c = s.car;
    s.phaseAge += dt;

    // Update rising portal rings (HALFTRAK.DLL 0xAE4..0xB40)
    const ringLife = NATIVE_CONTROLLER_TICKS.hadesRingLife / 60;
    for (const r of s.rings) {
      r.age += dt;
      r.y += 7.5 * dt;
      r.spin += (3 + r.age * 10) * dt;
      const sc = Math.max(0.05, 1.35 * (1 - r.age / ringLife));
      this.placeFull(r.mesh, r.x, r.y, r.z, r.spin, 0, 0, sc, sc, sc);
      if (r.age >= ringLife) { this.api.remove(r.mesh); r.done = true; }
    }
    s.rings = s.rings.filter(r => !r.done);

    if (s.phase === 'opening') {
      // Smoothly center Goliath over the opening portal (0x91C..0xAC8)
      const k = Math.min(1, dt * 8);
      c.x += (s.originX - c.x) * k;
      c.z += (s.originZ - c.z) * k;
      c.y += (s.originY - c.y) * k;
      c.pitch *= 1 - k;
      c.roll *= 1 - k;
      const interval = NATIVE_CONTROLLER_TICKS.hadesRingInterval / 60;
      s.ringAccum += dt;
      while (s.ringAccum >= interval && s.ringsSpawned < NATIVE_CONTROLLER_TICKS.hadesRingCount) {
        s.ringAccum -= interval;
        s.ringsSpawned++;
        const mesh = this.api.model(`hades_ring_${s.variant}`);
        s.rings.push({ mesh, x: s.originX, y: s.originY + 0.15, z: s.originZ, spin: s.ringsSpawned * 0.4, age: 0, done: false });
      }
      if (s.ringsSpawned >= NATIVE_CONTROLLER_TICKS.hadesRingCount) {
        s.phase = 'dive';
        s.phaseAge = 0;
        this.api.fx?.('fireGeyser', { x: s.originX, y: s.originY + 0.5, z: s.originZ, count: 3 });
      }
    } else if (s.phase === 'dive') {
      const dur = NATIVE_CONTROLLER_TICKS.hadesDive / 60;
      const frac = Math.min(1, s.phaseAge / dur);
      c.y = s.originY - frac * 8.5;
      c.pitch = frac * 0.45;
      if (s.phaseAge >= dur) {
        this.setVisible(this.api.visual(c), false);
        s.phase = 'underground';
        s.phaseAge = 0;
      }
    } else if (s.phase === 'underground') {
      const waitDur = (NATIVE_CONTROLLER_TICKS.hadesUnderground + NATIVE_CONTROLLER_TICKS.hadesPreErupt) / 60;
      if (s.target && this.api.alive(s.target)) {
        const b = this.api.arenaBounds?.();
        s.destX = b ? Math.max(b.minX, Math.min(b.maxX, s.target.x)) : s.target.x;
        s.destZ = b ? Math.max(b.minZ, Math.min(b.maxZ, s.target.z)) : s.target.z;
      }
      const gY = this.api.height(s.destX, s.destZ, c.y);
      c.x = s.destX;
      c.z = s.destZ;
      c.y = gY - 6;
      if (!s.warningEmitted && s.phaseAge >= NATIVE_CONTROLLER_TICKS.hadesUnderground / 60) {
        s.warningEmitted = true;
        this.api.fx?.('scorchMark', { x: s.destX, y: gY + 0.14, z: s.destZ, color: 0xff3838 });
      }
      if (s.phaseAge >= waitDur) {
        s.portalMesh = this.api.model(`hades_portal_${s.variant}`);
        this.api.fx?.('fireGeyser', { x: s.destX, y: gY + 0.5, z: s.destZ, count: 3 });
        this.api.fx?.('sfx', { kind: 'hades_erupt', x: s.destX, y: gY + 1.0, z: s.destZ, isPlayer: s.owner === 'player' });
        s.phase = 'erupt';
        s.phaseAge = 0;
      }
    } else if (s.phase === 'erupt') {
      this.tickHadesHazard(s, dt);
      if (s.phaseAge >= NATIVE_CONTROLLER_TICKS.hadesErupt / 60) {
        const gY = this.api.height(s.destX, s.destZ, c.y);
        this.setVisible(this.api.visual(c), true);
        this.api.fx?.('terrainRipple', { x: s.destX, y: gY + 0.18, z: s.destZ, duration: NATIVE_CONTROLLER_TICKS.hadesRipple / 60 });
        this.api.fx?.('sfx', { kind: 'hades_erupt', x: s.destX, y: gY + 1.2, z: s.destZ, isPlayer: s.owner === 'player' });
        // Seismic ripple jolt on nearby rivals within 18m (HALFTRAK.DLL 0x090)
        for (const v of this.candidates(s)) {
          if (Math.hypot(v.x - s.destX, v.z - s.destZ) < 18) {
            if (this.api.applyImpulse) this.api.applyImpulse(v, 0, 10, 0, 2.5, 0);
            else { v.vy = Math.max(v.vy || 0, 10); v.grounded = false; }
          }
        }
        s.phase = 'emerge';
        s.phaseAge = 0;
      }
    } else if (s.phase === 'emerge') {
      this.tickHadesHazard(s, dt);
      const dur = NATIVE_CONTROLLER_TICKS.hadesEmerge / 60;
      const frac = Math.min(1, s.phaseAge / dur);
      const gY = this.api.height(s.destX, s.destZ, c.y);
      c.x = s.destX;
      c.z = s.destZ;
      c.y = gY - 3.5 + frac * 6.7;
      c.pitch = -0.35 * (1 - frac * 0.5);
      if (s.phaseAge >= dur) {
        this.unlock(c, s);
        c.vx = Math.sin(c.yaw) * 14;
        c.vz = Math.cos(c.yaw) * 14;
        c.vy = 11;
        c.grounded = false;
        this.api.fx?.('sfx', { kind: 'hades_close', x: s.destX, y: gY + 1.0, z: s.destZ, isPlayer: s.owner === 'player' });
        s.ownerReleased = true;
        s.phase = 'hazard';
        s.phaseAge = 0;
      }
    } else if (s.phase === 'hazard') {
      this.tickHadesHazard(s, dt);
      if (s.hazardAge >= NATIVE_CONTROLLER_TICKS.hadesHazardLife / 60) {
        this.finish(s);
      }
    }
  }
  // #17 Wapiti 4WD — Tribal Magic (FRONTIER.DLL 0xBC0, eagle 0x4EC, tornado 0x070)
  startTribalMagic(s) {
    const c = s.car;
    s.phase = 'hunt';
    s.phaseAge = 0;
    s.x = c.x;
    s.y = c.y + 5.5;
    s.z = c.z;
    s.yaw = c.yaw;
    s.fallbackX = c.x + Math.sin(c.yaw) * 48;
    s.fallbackZ = c.z + Math.cos(c.yaw) * 48;
    s.eagleMesh = this.api.model(`tribal_eagle_${s.variant}`);
    s.tornadoMesh = null;
    s.trails = [];
    s.trailAccum = 0;
    s.dustAccum = 0;
    s.tornadoAge = 0;
    s.tornadoHitCd = new Map();
  }
  tickTribalMagic(s, dt) {
    s.phaseAge += dt;

    // Fade dive afterimage trails (FRONTIER.DLL 0x86C..0x8D8)
    for (const t of s.trails) {
      t.age += dt;
      if (t.age >= 0.25) { this.api.remove(t.mesh); t.done = true; }
    }
    s.trails = s.trails.filter(t => !t.done);

    const resolveTarget = () => {
      if (s.target && this.api.alive(s.target)) return s.target;
      let best = null, bestD = 90;
      for (const v of this.candidates(s)) {
        const d = Math.hypot(v.x - s.x, v.z - s.z);
        if (d < bestD) { bestD = d; best = v; }
      }
      return best;
    };

    if (s.phase === 'hunt') {
      const tgt = resolveTarget();
      const tx = tgt ? tgt.x : s.fallbackX;
      const tz = tgt ? tgt.z : s.fallbackZ;
      const dx = tx - s.x, dz = tz - s.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.01) {
        s.yaw = Math.atan2(dx, dz);
        const step = Math.min(dist, 38 * dt);
        s.x += (dx / dist) * step;
        s.z += (dz / dist) * step;
      }
      const gY = this.api.height(s.x, s.z, s.y);
      s.y += ((gY + 14) - s.y) * Math.min(1, dt * 6);
      this.placeFull(s.eagleMesh, s.x, s.y, s.z, s.yaw, 0, Math.sin(s.age * 7) * 0.25, 1.2, 1.2, 1.2);
      if (dist < 12 || s.phaseAge >= NATIVE_CONTROLLER_TICKS.tribalHuntMax / 60) {
        this.api.fx?.('sfx', { kind: 'tribal_dive', x: s.x, y: s.y, z: s.z, isPlayer: s.owner === 'player' });
        s.phase = 'dive';
        s.phaseAge = 0;
      }
    } else if (s.phase === 'dive') {
      const tgt = resolveTarget();
      const tx = tgt ? tgt.x : s.x;
      const tz = tgt ? tgt.z : s.z;
      const gY = this.api.height(s.x, s.z, s.y);
      const dx = tx - s.x, dy = gY - s.y, dz = tz - s.z;
      const dist = Math.max(0.01, Math.hypot(dx, dy, dz));
      const step = Math.min(dist, 48 * dt);
      s.x += (dx / dist) * step;
      s.y += (dy / dist) * step;
      s.z += (dz / dist) * step;
      s.yaw = Math.atan2(dx, dz);
      this.placeFull(s.eagleMesh, s.x, s.y, s.z, s.yaw, -0.65, 0, 1.2, 1.2, 1.2);

      s.trailAccum += dt;
      if (s.trailAccum >= 2 / 60 && s.trails.length < 6) {
        s.trailAccum = 0;
        const tm = this.api.model(`tribal_trail_${s.variant}`);
        this.placeFull(tm, s.x, s.y, s.z, s.yaw, -0.65, 0, 1.0, 1.0, 1.0);
        s.trails.push({ mesh: tm, age: 0, done: false });
      }

      if (s.y <= gY + 1.5 || s.phaseAge >= 1.5) {
        this.api.remove(s.eagleMesh); s.eagleMesh = null;
        s.tornadoMesh = this.api.model(`tribal_tornado_${s.variant}`);
        s.y = gY;
        // FRONTIER.DLL 0x9C8 releases eagle busy state once tornado spawns.
        s.ownerReleased = true;
        s.phase = 'tornado';
        s.phaseAge = 0;
        s.tornadoAge = 0;
        this.api.fx?.('dustPuff', { x: s.x, y: gY + 0.6, z: s.z });
      }
    } else if (s.phase === 'tornado') {
      s.tornadoAge += dt;
      const life = NATIVE_CONTROLLER_TICKS.tribalTornadoLife / 60;
      const frac = Math.min(1, s.tornadoAge / life);
      // FRONTIER.DLL 0x13C decelerates tornado speed linearly (-33/tick from 12207).
      const speed = 28 - 24.5 * frac;
      const tgt = resolveTarget();
      if (tgt) {
        const dx = tgt.x - s.x, dz = tgt.z - s.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.2) {
          s.x += (dx / d) * Math.min(d, speed * dt);
          s.z += (dz / d) * Math.min(d, speed * dt);
        }
      }
      const gY = this.api.height(s.x, s.z, s.y);
      s.y = gY;
      this.placeFull(s.tornadoMesh, s.x, s.y, s.z, s.age * 9, 0, 0, 1.25, 1.25, 1.25);

      s.dustAccum += dt;
      if (s.dustAccum >= 16 / 60) {
        s.dustAccum -= 16 / 60;
        this.api.fx?.('dustPuff', { x: s.x, y: gY + 0.5, z: s.z });
        this.api.fx?.('sfx', { kind: 'tribal_tornado', x: s.x, y: gY + 1.0, z: s.z, isPlayer: s.owner === 'player' });
      }

      // FRONTIER.DLL 0x460..0x4D0: lifts victim skyward, spins +4000/tick, -30 dmg at 1/32 ticks.
      for (const v of this.candidates(s)) {
        if (distance(v, s) < 4.8) {
          if (this.api.applyImpulse) {
            this.api.applyImpulse(v, 0, Math.max(0, 17 - (v.vy || 0)), 0, 6.5 * dt * 60, 0);
          } else {
            v.vy = Math.max(v.vy || 0, 17);
            v.impactYawRate = Math.max(-14, Math.min(14, (v.impactYawRate || 0) + 6.5 * dt * 60));
            v.grounded = false;
          }
          const nextHit = s.tornadoHitCd.get(v) || 0;
          if (s.age >= nextHit) {
            s.tornadoHitCd.set(v, s.age + 0.45);
            this.api.damage(v, 10 * s.damageMultiplier, s);
            this.api.fx?.('sparkBurst', { x: v.x, y: v.y + 1.5, z: v.z, color: 0xff9f1a, count: 4 });
          }
        }
      }

      if (s.tornadoAge >= life) {
        s.phase = 'dissipate';
        s.phaseAge = 0;
      }
    } else if (s.phase === 'dissipate') {
      const dur = NATIVE_CONTROLLER_TICKS.tribalTornadoShrink / 60;
      const sc = Math.max(0.02, 1.25 * (1 - s.phaseAge / dur));
      this.placeFull(s.tornadoMesh, s.x, s.y, s.z, s.age * 9, 0, 0, sc, sc, sc);
      if (s.phaseAge >= dur) this.finish(s);
    }
  }
  // #03 Samson Tow Truck — Tow Twister (TOWTRUCK.DLL 0x9A8 target required, 0xC10 parts 2/3)
  startTowTwister(s) {
    if (!s.target || !this.api.alive(s.target) || distance(s.car, s.target) > 72) return false;
    s.phase = 'pull';
    s.flung = false;
    s.hookMesh = this.api.model(`tow_hook_${s.variant}`);
    s.chainMeshes = Array.from({ length: 4 }, () => this.api.model(`tow_link_${s.variant}`));
    this.api.fx?.('sfx', { kind: 'whip_crack', x: s.car.x, y: s.car.y + 1.4, z: s.car.z, isPlayer: s.owner === 'player' });
    return true;
  }
  tickTowTwister(s, dt) {
    const src = s.car, tgt = s.target;
    if (!tgt || !this.api.alive(tgt)) { this.finish(s); return; }
    const x0 = src.x, y0 = src.y + 1.4, z0 = src.z;
    const x1 = tgt.x, y1 = tgt.y + 1.2, z1 = tgt.z;
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const len = Math.max(0.5, Math.hypot(dx, dy, dz));
    const yaw = Math.atan2(dx, dz);
    const pitch = -Math.asin(Math.max(-1, Math.min(1, dy / len)));
    this.placeFull(s.hookMesh, x1, y1, z1, yaw, pitch, 0, 1.15, 1.15, 1.15);
    for (let i = 0; i < s.chainMeshes.length; i++) {
      const t = (i + 1) / (s.chainMeshes.length + 1);
      this.placeFull(s.chainMeshes[i], x0 + dx * t, y0 + dy * t, z0 + dz * t, yaw, pitch, s.age * 10 + i, 1, 1, 1);
    }
    this.api.fx?.('towCable', { x0, y0, z0, x1, y1, z1 });

    const pullEnd = NATIVE_CONTROLLER_TICKS.towPull / 60;
    const totalDur = NATIVE_CONTROLLER_TICKS.towTotal / 60;
    if (s.age < pullEnd) {
      if (this.api.applyImpulse) {
        this.api.applyImpulse(tgt, -(dx / len) * 58 * dt, Math.max(0, 5.5 - (tgt.vy || 0)), -(dz / len) * 58 * dt, 0, 0);
      } else {
        tgt.vx = (tgt.vx || 0) - (dx / len) * 58 * dt;
        tgt.vz = (tgt.vz || 0) - (dz / len) * 58 * dt;
        tgt.vy = Math.max(tgt.vy || 0, 5.5);
      }
    } else if (!s.flung) {
      s.flung = true;
      const flx = -dz / len, flz = dx / len;
      if (this.api.applyImpulse) {
        this.api.applyImpulse(tgt, flx * 26, Math.max(0, 18 - (tgt.vy || 0)), flz * 26, 5, 0);
      } else {
        tgt.vx = (tgt.vx || 0) + flx * 26;
        tgt.vz = (tgt.vz || 0) + flz * 26;
        tgt.vy = 18;
      }
      this.api.damage(tgt, 54 * s.damageMultiplier, s);
      this.api.fx?.('sparkBurst', { x: x1, y: y1, z: z1, color: 0xff9f43, count: 6 });
    }
    if (s.age >= totalDur) this.finish(s);
  }
  getHudStatus(playerCar) {
    let playerActive = null;
    let incomingThreat = null;
    const durationFor = s => {
      if (s.style === 'laser') return (NATIVE_CONTROLLER_TICKS.colliderSegments * NATIVE_CONTROLLER_TICKS.colliderStep
        + NATIVE_CONTROLLER_TICKS.colliderHold + NATIVE_CONTROLLER_TICKS.colliderPreShrink + NATIVE_CONTROLLER_TICKS.colliderShrink) / 60;
      if (s.style === 'lightning') return NATIVE_CONTROLLER_TICKS.chainLifetime / 60;
      if (s.style === 'disruptor') return (NATIVE_CONTROLLER_TICKS.starLockMax + NATIVE_CONTROLLER_TICKS.starCharge + NATIVE_CONTROLLER_TICKS.starBeam) / 60 + 1.2;
      if (s.style === 'railgun') return (NATIVE_CONTROLLER_TICKS.hadesRingCount * NATIVE_CONTROLLER_TICKS.hadesRingInterval
        + NATIVE_CONTROLLER_TICKS.hadesDive + NATIVE_CONTROLLER_TICKS.hadesUnderground
        + NATIVE_CONTROLLER_TICKS.hadesPreErupt + NATIVE_CONTROLLER_TICKS.hadesErupt + NATIVE_CONTROLLER_TICKS.hadesEmerge) / 60;
      if (s.style === 'tomahawk') return 3.2;
      if (s.style === 'riptide') return 0.75 + NATIVE_CONTROLLER_TICKS.riftDash / 60;
      if (s.style === 'timewarp') return (NATIVE_CONTROLLER_TICKS.hardWarmup + NATIVE_CONTROLLER_TICKS.hardFlight + NATIVE_CONTROLLER_TICKS.hardBurst) / 60;
      if (s.style === 'hook') return NATIVE_CONTROLLER_TICKS.towTotal / 60;
      return NATIVE_CONTROLLER_TICKS.collector / 60;
    };
    const phaseLabels = {
      extending: 'ESTENDENDO', holding: 'FEIXE ATIVO', preShrink: 'FEIXE ATIVO', shrinking: 'DISSIPANDO',
      active: 'CARREGANDO', approach: 'EM VOO', lock: 'TRAVANDO', charge: 'CARREGANDO', beam: 'FEIXE ORBITAL', return: 'RETORNANDO',
      opening: 'ABRINDO', dive: 'MERGULHO', underground: 'SUBSOLO', erupt: 'ERUPÇÃO', emerge: 'EMERGINDO',
      hunt: 'CAÇANDO', pull: 'PUXANDO', flight: 'EM VOO', burst: 'CONGELANDO',
    };
    for (const s of this.active) {
      if (s.done) continue;
      if (s.car === playerCar && !s.ownerReleased && !playerActive) {
        const total = Math.max(0.5, durationFor(s));
        playerActive = {
          style: s.style,
          phase: s.phase,
          label: `★ ${phaseLabels[s.phase] || 'ATIVO'}`,
          progress: Math.max(0, Math.min(1, s.age / total)),
        };
      }
      if (s.car !== playerCar && playerCar) {
        if (s.style === 'disruptor' && s.target === playerCar && ['approach', 'lock', 'charge', 'beam'].includes(s.phase)) {
          const urgent = s.phase === 'charge' || s.phase === 'beam';
          if (!incomingThreat || urgent) {
            incomingThreat = { kind: 'star_power', label: urgent ? '⚠ FEIXE STAR POWER EM VOCÊ!' : '⚠ ALERTA: STAR POWER TRAVADO EM VOCÊ!', color: '#ff4d94', urgent };
          }
        } else if (s.style === 'railgun' && s.target === playerCar && ['opening', 'dive', 'underground', 'erupt'].includes(s.phase)) {
          const urgent = s.phase === 'underground' || s.phase === 'erupt';
          if (!incomingThreat || urgent) {
            incomingThreat = { kind: 'hades_gate', label: urgent ? '⚠ HADES GATE ERUPÇÃO SOB VOCÊ!' : '⚠ ALERTA: HADES GATE MIRANDO VOCÊ!', color: '#ff3838', urgent };
          }
        } else if (s.style === 'tomahawk' && s.target === playerCar && ['hunt', 'dive', 'tornado'].includes(s.phase)) {
          const urgent = s.phase === 'dive' || s.phase === 'tornado';
          if (!incomingThreat || urgent) {
            incomingThreat = { kind: 'tribal_magic', label: urgent ? '⚠ TORNADO TRIBAL PERSEGUINDO!' : '⚠ ALERTA: ÁGUIA TRIBAL EM VOCÊ!', color: '#ff9f1a', urgent };
          }
        } else if (s.style === 'lightning' && s.links?.some(l => l.toCar === playerCar)) {
          incomingThreat = { kind: 'chain_lightning', label: '⚡ CHAIN LIGHTNING — AFASTE-SE!', color: '#ffe066', urgent: true };
        }
      }
    }
    return { playerActive, incomingThreat };
  }
  update(dt) {
    for (const s of this.active) {
      if (!s.ownerReleased && (!this.api.alive(s.car) || (s.car.nativeControl && s.car.nativeControl.state !== s))) {
        this.finish(s); continue;
      }
      s.age += dt;
      if (s.style === 'hook') this.tickTowTwister(s, dt);
      else if (s.style === 'riptide') this.tickRift(s, dt);
      else if (s.style === 'timewarp') this.tickTime(s, dt);
      else if (s.style === 'laser') this.tickMegaCollider(s, dt);
      else if (s.style === 'lightning') this.tickChainLightning(s, dt);
      else if (s.style === 'disruptor') this.tickStarPower(s, dt);
      else if (s.style === 'railgun') this.tickHadesGate(s, dt);
      else if (s.style === 'tomahawk') this.tickTribalMagic(s, dt);
      else this.tickCapture(s, dt);
    }
    this.active = this.active.filter(s => !s.done);
  }
}
