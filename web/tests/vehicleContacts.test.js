import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveVehicleContact, resolveWallContact } from '../src/vehicleContacts.js';
import { getNormalizedVehicleStats } from '../src/vehicleStats.js';
import { getHandlingProfile, stepVehicleHandling } from '../src/vehicleHandling.js';
import { stepVehicleSuspension, resetSuspension } from '../src/vehicleSuspension.js';
import { ArenaCombatSystem } from '../src/arenaCombat.js';
import { resolveCarAgainstArenaColliders } from '../src/arenaCollision.js';
import { readFileSync } from 'node:fs';
import { blockTerrainStep } from '../src/drivingPhysics.js';

const stats = getNormalizedVehicleStats({ mass: 8000 });
const profile = getHandlingProfile(stats, { length: 4.8, width: 2.8, height: 2.3 });
const car = (changes = {}) => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0,
  vx: 0, vy: 0, vz: 0, grounded: true, handlingProfile: profile, ...changes });
function energy(c) {
  const p = c.handlingProfile, inertia = p.mass * (p.halfWidth ** 2 + p.halfLength ** 2) / 3;
  return p.mass * (c.vx ** 2 + c.vz ** 2) / 2 + inertia * ((c.yawRate || 0) + (c.impactYawRate || 0)) ** 2 / 2;
}

test('central head-on collision conserves momentum, dissipates energy and adds no spin', () => {
  const a = car({ vz: 20 }), b = car({ z: 4, vz: -10 });
  const before = energy(a) + energy(b), momentum = a.vz + b.vz;
  assert.ok(resolveVehicleContact(a, b).impact > 20);
  assert.ok(Math.abs(a.vz + b.vz - momentum) < 1e-9);
  assert.ok(energy(a) + energy(b) < before);
  assert.equal(a.impactYawRate, 0); assert.equal(b.impactYawRate, 0);
});

test('offset collisions produce mirrored angular impulses and never create kinetic energy', () => {
  const outcomes = [];
  for (const offset of [-1.5, 1.5]) {
    const a = car({ vz: 20 }), b = car({ x: offset, z: 4 });
    const before = energy(a) + energy(b);
    assert.ok(resolveVehicleContact(a, b));
    assert.ok(Math.abs(a.impactYawRate) > 0.1);
    assert.ok(energy(a) + energy(b) <= before + 1e-8);
    outcomes.push(a.impactYawRate);
  }
  assert.ok(Math.abs(outcomes[0] + outcomes[1]) < 1e-9);
});

test('heavy chassis receives less velocity change and positional correction', () => {
  const a = car({ vz: 20 }), b = car({ z: 4 });
  const oldA = a.z, oldB = b.z;
  resolveVehicleContact(a, b, { massA: 2, massB: 0.55 });
  assert.ok(Math.abs(a.vz - 20) < Math.abs(b.vz));
  assert.ok(Math.abs(a.z - oldA) < Math.abs(b.z - oldB));
});

test('vertical clearance and separated oriented hulls do not collide', () => {
  assert.equal(resolveVehicleContact(car(), car({ y: 4, z: 1 })), null);
  assert.equal(resolveVehicleContact(car(), car({ x: 4, z: 0 })), null);
  const a = car(), b = car({ z: 0 });
  assert.ok(resolveVehicleContact(a, b));
  assert.ok(Number.isFinite(a.x) && Number.isFinite(b.x));
});

test('already separating overlapping cars are not impulsed a second time', () => {
  const a = car({ vz: -5 }), b = car({ z: 4, vz: 5 });
  const hit = resolveVehicleContact(a, b);
  assert.equal(hit.normalImpulse, 0);
  assert.equal(a.vz, -5); assert.equal(b.vz, 5);
});

test('front wall stops centrally; angled wall contact spins without adding energy', () => {
  const central = car({ vz: 20 });
  resolveWallContact(central, 0, -1);
  assert.ok(central.vz < 0); assert.equal(central.impactYawRate, 0);
  const angled = car({ vx: 20, vz: 10, yaw: 0.4 });
  const before = energy(angled);
  resolveWallContact(angled, -1, 0);
  assert.ok(Math.abs(angled.impactYawRate) > 0);
  assert.ok(energy(angled) < before);
});

test('actual native arena box collision uses the hull angular response', () => {
  const c = car({ x: 1.5, y: 0, vx: -15, yaw: 0.4 });
  const meta = { col_boxes: [{ cx: 0, cz: 0, hx: 1, hz: 5, br: 6,
    m00: 1, m02: 0, m20: 0, m22: 1, minY: 0, maxY: 3 }] };
  resolveCarAgainstArenaColliders(c, 1, 2.1, meta, new Set());
  assert.ok(c.x >= 2 - 1e-8);
  assert.ok(Math.abs(c.impactYawRate) > 0);
});

test('combat vehicle collision respects height and keeps ramming damage callbacks', () => {
  const pc = car({ vz: 20 }), enemy = car({ z: 4, alive: true, hp: 100, mass: 1 });
  const system = Object.create(ArenaCombatSystem.prototype);
  const damage = [];
  Object.assign(system, { getPlayerCar: () => pc, enemies: [enemy],
    player: { deadTimer: 0, vehStats: { mass: 1 }, shake: 0 },
    _applyDamageToEnemy: (...args) => damage.push(args), damagePlayer() {}, spawnFlipbook() {}, onPopup() {} });
  enemy.y = 6;
  system.resolveVehicleCollisions(); assert.equal(damage.length, 0);
  enemy.y = 0;
  system.resolveVehicleCollisions(); assert.ok(damage.length > 0);
});

test('four springs hold still on a flat surface without continuous bobbing', () => {
  const c = car();
  for (let i = 0; i < 600; i++) stepVehicleSuspension(c, 1 / 60, profile, () => 0);
  assert.equal(c.y, 0); assert.equal(c.vy, 0);
  assert.equal(c.suspension.contacts, 4); assert.equal(c.wheelSupport, 1);
});

test('spawned chassis settles on a 25-degree ramp and a lateral bank', () => {
  for (const terrain of [(x, z) => z * Math.tan(25 * Math.PI / 180), x => x * 0.2]) {
    const c = car();
    for (let i = 0; i < 600; i++) stepVehicleSuspension(c, 1 / 60, profile, terrain);
    assert.ok(c.grounded && c.y > -0.3 && c.y < 0.3);
    assert.ok(Math.abs(c.vy) < 0.01);
  }
});

test('a fast landing is caught, absorbed and settles without falling through the floor', () => {
  const c = car({ y: 1, vy: -100, grounded: false });
  let event = 0;
  for (let i = 0; i < 600; i++) {
    event = Math.max(event, stepVehicleSuspension(c, 1 / 60, profile, () => 0).landingSpeed);
    assert.ok(c.y >= -0.23);
  }
  assert.ok(event > 90);
  assert.ok(Math.abs(c.y) < 0.01 && Math.abs(c.vy) < 0.01);
});

test('missing wheel support reduces tractive acceleration and resets cleanly', () => {
  const full = car(), partial = car({ wheelSupport: 0.5 });
  stepVehicleHandling(full, 1 / 60, { stats, profile, throttle: 1, boost: true });
  stepVehicleHandling(partial, 1 / 60, { stats, profile, throttle: 1, boost: true });
  assert.ok(partial.vz < full.vz * 0.6);
  stepVehicleSuspension(partial, 1 / 60, profile, () => 0);
  resetSuspension(partial);
  assert.equal(partial.suspension, undefined); assert.equal(partial.wheelSupport, undefined);
});

test('one high cliff sample cannot teleport the chassis onto a mountaintop', () => {
  const c = car();
  for (let i = 0; i < 60; i++) stepVehicleSuspension(c, 1 / 60, profile, (x, z) => z > 1 ? 20 : 0);
  assert.ok(c.y < 1);
  assert.ok(c.suspension.contacts <= 2);
});

test('moving suspension follows an ordinary uphill ramp instead of damping world altitude', () => {
  const c = car({ vz: 15 });
  const terrain = (x, z) => Math.max(0, z - 5) * Math.tan(15 * Math.PI / 180);
  for (let i = 0; i < 300; i++) {
    const oldX = c.x, oldZ = c.z;
    stepVehicleHandling(c, 1 / 60, { stats, profile, throttle: 0.7, forwardGrade: c.z > 5 ? Math.tan(15 * Math.PI / 180) : 0 });
    c.x += c.vx / 60; c.z += c.vz / 60;
    blockTerrainStep(c, oldX, oldZ, terrain);
    stepVehicleSuspension(c, 1 / 60, profile, terrain);
    assert.ok(c.y > terrain(c.x, c.z) - 0.5);
  }
  assert.ok(c.z > 20 && c.grounded);
});

test('all 18 chassis remain stable while driving over rolling ground with combined suspension and tires', () => {
  const { vehicles } = JSON.parse(readFileSync(new URL('../public/assets/vehicles/manifest.json', import.meta.url)));
  const terrain = (x, z) => Math.sin(z * 0.08) * 0.4 + Math.sin(x * 0.1) * 0.2;
  for (const vehicle of vehicles) {
    const vStats = getNormalizedVehicleStats(vehicle.raw_stats);
    const vProfile = getHandlingProfile(vStats, vehicle.variants.stock.ps1.dimensions);
    const c = car({ handlingProfile: vProfile });
    for (let i = 0; i < 360; i++) {
      const oldX = c.x, oldZ = c.z;
      stepVehicleHandling(c, 1 / 60, { stats: vStats, profile: vProfile, throttle: 0.7, steer: Math.sin(i / 100) * 0.3 });
      c.x += c.vx / 60; c.z += c.vz / 60;
      blockTerrainStep(c, oldX, oldZ, terrain);
      stepVehicleSuspension(c, 1 / 60, vProfile, terrain);
      assert.ok(Number.isFinite(c.y) && Math.abs(c.y) < 2, vehicle.name);
      assert.ok(Math.abs(c.vy) < 40, vehicle.name);
    }
  }
});

test('ram damage uses the resolved physical impulse once for both attacker and victim', () => {
  const pc = car({ vz: 5 }), enemy = car({ z: 4, vz: -20, alive: true, hp: 1000, maxHp: 1000, shield: 0, mass: 1 });
  const expectedPlayer = car({ vz: 5 }), expectedEnemy = car({ z: 4, vz: -20 });
  resolveVehicleContact(expectedPlayer, expectedEnemy, { massA: 1, massB: 1 });
  const system = Object.create(ArenaCombatSystem.prototype);
  Object.assign(system, { getPlayerCar: () => pc, enemies: [enemy], questSystem: { state: { active: false } },
    player: { deadTimer: 0, vehStats: { mass: 1 }, shake: 0, shield: 0, hp: 1000, maxHp: 1000, score: 0 },
    _updateChassisDamageVisual() {}, spawnCarPartBurst() {}, spawnFlipbook() {}, onPopup() {} });
  system.resolveVehicleCollisions();
  assert.ok(enemy.hp < 1000 && system.player.hp < 1000);
  assert.ok(Math.abs(pc.vz - expectedPlayer.vz) < 1e-9);
  assert.ok(Math.abs(enemy.vz - expectedEnemy.vz) < 1e-9);
});

test('cornering leans outward and transfers spring load toward the outer contact patches', () => {
  const c = car({ lateralAccel: 15 });
  for (let i = 0; i < 180; i++) stepVehicleSuspension(c, 1 / 60, profile, () => 0);
  assert.ok(c.roll > 0);
  const points = c.suspension.points;
  assert.ok(points[0].load + points[2].load > points[1].load + points[3].load);
});
