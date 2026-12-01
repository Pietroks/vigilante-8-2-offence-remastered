import { resetSuspension } from './vehicleSuspension.js';

// Controller topology decoded from TSUNAMI/LUNAR/GRBLDER/STINGER.DLL.
// 60 ticks/s, distances, speeds, damage and simplified rig animation are remaster
// calibration. In particular Compactor does not yet reproduce all 56 rig states.
export const NATIVE_CONTROLLER_STYLES = new Set(['riptide', 'lunar', 'scrap', 'timewarp']);
export const NATIVE_CONTROLLER_TICKS = Object.freeze({
  riftDash: 50 + 30 + 15, collector: 239, hardWarmup: 29, hardFlight: 120, hardBurst: 90,
});
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const motion = ['vx', 'vy', 'vz', 'yawRate', 'impactYawRate'];

export class NativeSpecialControllers {
  constructor(api) { this.api = api; this.active = []; }
  busy(car) { return Boolean(car.nativeControl || this.active.some(s => s.car === car)); }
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
  finish(s) {
    for (const car of [...s.locks]) this.unlock(car, s);
    for (const [visual, scale] of s.visuals) visual.scale.copy(scale);
    this.api.remove(s.mesh);
    s.done = true;
  }
  clear() { for (const s of this.active) this.finish(s); this.active.length = 0; }
  start(style, owner, car, target, variant, damageMultiplier) {
    if (!NATIVE_CONTROLLER_STYLES.has(style) || this.busy(car)) return false;
    const s = { style, owner, car, target, variant, damageMultiplier, age: 0, phase: 'opening',
      locks: new Set(), visuals: new Map(), hit: new Set(), freezes: [], done: false };
    if (style === 'riptide') {
      this.lock(car, s);
      s.mesh = this.api.model(`rift_blade_${variant}`);
    } else if (style === 'timewarp') {
      s.mesh = this.api.model(`hard_time_${variant}`);
      s.x = car.x; s.y = car.y + 1.8; s.z = car.z;
      s.yaw = car.yaw;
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
  update(dt) {
    for (const s of this.active) {
      if (!this.api.alive(s.car) || (s.car.nativeControl && s.car.nativeControl.state !== s)) {
        this.finish(s); continue;
      }
      s.age += dt;
      if (s.style === 'riptide') this.tickRift(s, dt);
      else if (s.style === 'timewarp') this.tickTime(s, dt);
      else this.tickCapture(s, dt);
    }
    this.active = this.active.filter(s => !s.done);
  }
}
