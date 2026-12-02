import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getNormalizedVehicleStats } from '../src/vehicleStats.js';
import { getHandlingDimensions, getHandlingProfile, stepVehicleHandling } from '../src/vehicleHandling.js';
import { stepVehicleSuspension } from '../src/vehicleSuspension.js';
import { resolveVehicleContact } from '../src/vehicleContacts.js';
import { resolveCarAgainstArenaColliders } from '../src/arenaCollision.js';

const vehicles = JSON.parse(readFileSync(new URL('../public/assets/vehicles/manifest.json', import.meta.url))).vehicles;
function fixture(index = 4, speed = 0, variant = 'stock') {
  const vehicle = vehicles[index], stats = getNormalizedVehicleStats(vehicle.raw_stats);
  const profile = getHandlingProfile(stats, getHandlingDimensions(vehicle, variant),
    (vehicle.variants[variant].hd.wheel_anchors || []).map(w => ({ lz: w.position[2] })));
  return { stats, profile, car: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: speed, yaw: 0, grounded: true, handlingProfile: profile } };
}
function run(f, seconds, input = {}) {
  for (let i = 0; i < seconds * 60; i++) {
    stepVehicleHandling(f.car, 1 / 60, { stats: f.stats, profile: f.profile, ...input });
    f.car.x += f.car.vx / 60; f.car.z += f.car.vz / 60;
  }
  return f.car;
}

test('heavy truck takes time to build speed but still reaches its native speed class', () => {
  for (const variant of ['stock', 'upgraded']) {
    const f = fixture(4, 0, variant);
    run(f, 1, { throttle: 1 }); assert.ok(f.car.vz * 3.6 < 30);
    run(f, 4, { throttle: 1 }); assert.ok(f.car.vz * 3.6 > 70 && f.car.vz * 3.6 < 95);
    run(f, 25, { throttle: 1 }); assert.ok(f.car.vz * 3.6 > 100 && f.car.vz * 3.6 < 120);
  }
});

test('heavy truck retains coasting momentum and needs space to brake and turn', () => {
  const coast = fixture(4, 20); run(coast, 1);
  assert.ok(coast.car.vz * 3.6 > 65 && coast.car.vz < 20);
  const brake = fixture(4, 20); run(brake, 1, { throttle: -1 });
  assert.ok(brake.car.vz > 7 && brake.car.vz < 13);
  run(brake, 1, { throttle: -1 }); assert.ok(brake.car.vz < .5);
  assert.ok(brake.car.z > 15 && brake.car.z < 25);
  const heavy = fixture(4, 20), light = fixture(0, 20);
  run(heavy, 1, { steer: .6, throttle: .2 }); run(light, 1, { steer: .6, throttle: .2 });
  assert.ok(heavy.car.yaw > 0 && heavy.car.yaw < light.car.yaw * .7);
});

test('heavy HD truck starts uphill, recovers rollback and cannot power up extreme banks', () => {
  for (const initial of [0, -1]) {
    const f = fixture(4, initial); run(f, 30, { throttle: 1, forwardGrade: Math.tan(Math.PI / 12) });
    assert.ok(f.car.vz > 2 && f.car.vz < 20);
  }
  for (const [degrees, boost] of [[45, false], [55, true]]) {
    const f = fixture(); run(f, 30, { throttle: 1, boost, forwardGrade: Math.tan(degrees * Math.PI / 180) });
    assert.ok(f.car.vz < 0);
  }
});

test('rear suspension footprint follows the native axle positions and settles without bobbing', () => {
  const f = fixture();
  for (let i = 0; i < 600; i++) stepVehicleSuspension(f.car, 1 / 60, f.profile, () => 0);
  assert.ok(f.car.suspension.points[0].z > 2.9);
  assert.ok(Math.abs(f.car.suspension.points[2].z + 3.30) < .03);
  assert.equal(f.car.suspension.contacts, 4);
  assert.equal(f.car.y, 0); assert.equal(f.car.vy, 0);
});

test('low rolling resistance never lets reverse accelerate to highway speeds', () => {
  const f = fixture(); run(f, 30, { throttle: -1 });
  assert.ok(f.car.vz * 3.6 < -15 && f.car.vz * 3.6 > -30);
});

test('rear collision follows the native tail without making the truck wider in narrow passages', () => {
  const f = fixture(4, -5);
  const box = (cx, cz, hx, hz) => ({ cx, cz, hx, hz, br: Math.hypot(hx, hz),
    m00: 1, m02: 0, m20: 0, m22: 1, minY: 0, maxY: 5 });
  resolveCarAgainstArenaColliders(f.car, 5, 4.3, { col_boxes: [box(0, -f.profile.halfLength - .1, 4, .3)] }, new Set());
  assert.ok(f.car.z > .1); assert.ok(f.car.vz >= 0);
  const lane = fixture();
  resolveCarAgainstArenaColliders(lane.car, 5, 4.3,
    { col_boxes: [box(-3, 0, .5, 10), box(3, 0, .5, 10)] }, new Set());
  assert.equal(lane.car.x, 0); assert.equal(lane.car.z, 0);
});

test('native truck-to-bike collision mass ratio survives normalization and both vehicles move', () => {
  const truck = fixture(4, 20), bike = fixture(2);
  bike.car.z = 5;
  assert.equal(truck.stats.collisionMass / bike.stats.collisionMass, 9);
  const hit = resolveVehicleContact(truck.car, bike.car,
    { massA: truck.stats.collisionMass, massB: bike.stats.collisionMass });
  assert.ok(hit?.normalImpulse > 0);
  assert.ok(truck.car.vz < 20 && truck.car.vz > 0);
  assert.ok(Math.abs(bike.car.vz / (20 - truck.car.vz) - 9) < 1e-8);
});
