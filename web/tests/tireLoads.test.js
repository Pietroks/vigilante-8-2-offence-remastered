import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { updateTireLoads, solveTireForces } from '../src/tireLoads.js';
import { getHandlingProfile, stepVehicleHandling, resetHandling } from '../src/vehicleHandling.js';
import { getNormalizedVehicleStats } from '../src/vehicleStats.js';
import { stepVehicleSuspension } from '../src/vehicleSuspension.js';
import { ChaseHeightFilter } from '../src/chaseHeightFilter.js';

const profile = getHandlingProfile(getNormalizedVehicleStats({ mass: 8000 }), { width: 2.8, length: 4.8, height: 2.3 });
const sum = values => [...values].reduce((a, b) => a + b, 0);

test('braking loads the front, acceleration loads the rear, without changing total weight', () => {
  const braking = updateTireLoads({ longitudinalAccel: -15 }, profile);
  const accelerating = updateTireLoads({ longitudinalAccel: 15 }, profile);
  assert.ok(braking.front > braking.rear);
  assert.ok(accelerating.rear > accelerating.front);
  assert.ok(Math.abs(sum(braking.loads) - 1) < 1e-12);
  assert.ok(Math.abs(sum(accelerating.loads) - 1) < 1e-12);
});

test('corner load transfer is symmetric and a taller center of gravity transfers more weight', () => {
  const left = updateTireLoads({ lateralAccel: 12 }, profile);
  const right = updateTireLoads({ lateralAccel: -12 }, profile);
  const tall = updateTireLoads({ lateralAccel: 12 }, { ...profile, centerHeight: profile.centerHeight * 1.5 });
  assert.ok(left.loads[0] > left.loads[1]);
  assert.ok(Math.abs(left.loads[0] - right.loads[1]) < 1e-12);
  assert.ok(tall.loads[0] > left.loads[0]);
});

test('airborne tires stay unloaded even with extreme acceleration and missing contacts reduce total grip', () => {
  const car = { wheelSupport: 0.5, longitudinalAccel: 100, lateralAccel: 100,
    suspension: { points: [{ load: 0 }, { load: 0 }, { load: 52 }, { load: 52 }] } };
  const state = updateTireLoads(car, profile);
  assert.equal(state.loads[0], 0); assert.equal(state.loads[1], 0);
  assert.ok(Math.abs(sum(state.loads) - 0.5) < 1e-12);
  const airborne = updateTireLoads({ wheelSupport: 0, longitudinalAccel: 100 }, profile);
  solveTireForces(airborne, profile, 40, 30, 1, false, false);
  assert.equal(airborne.drive, 0); assert.equal(airborne.lateral, 0);
});

test('concentrated load reduces combined grip and each tire remains inside its ellipse', () => {
  const balanced = updateTireLoads({}, profile), transferred = updateTireLoads({ lateralAccel: 25 }, profile);
  solveTireForces(balanced, profile, 30, -30, 1, false, false);
  solveTireForces(transferred, profile, 30, -30, 1, false, false);
  assert.ok(Math.hypot(transferred.drive, transferred.lateral) < Math.hypot(balanced.drive, balanced.lateral));
  assert.ok([...transferred.usage].every(x => x >= 0 && x <= 1));
  for (let i = 0; i < 4; i++) {
    const capacity = Math.pow(transferred.loads[i] * 4, 0.88) / 4;
    const ellipse = Math.hypot(transferred.driveForces[i] / (profile.longitudinalGrip * capacity),
      transferred.sideForces[i] / (profile.lateralGrip * capacity));
    assert.ok(ellipse <= 1 + 1e-9);
  }
});

test('rear handbrake saturates the rear tires before the steering axle', () => {
  const tires = updateTireLoads({}, profile);
  solveTireForces(tires, profile, -24, -12, 1, true, true);
  assert.ok(tires.rearSlip > tires.frontSlip);
  assert.ok(tires.usage[2] >= tires.usage[0]);
});

test('a loaded front axle improves steering authority compared with an unloaded front axle', () => {
  const stats = getNormalizedVehicleStats();
  const front = { vx: 0, vz: 25, yaw: 0, grounded: true, longitudinalAccel: -10 };
  const rear = { vx: 0, vz: 25, yaw: 0, grounded: true, longitudinalAccel: 10 };
  stepVehicleHandling(front, 1 / 60, { stats, profile, steer: 0.15 });
  stepVehicleHandling(rear, 1 / 60, { stats, profile, steer: 0.15 });
  assert.ok(front.yaw > rear.yaw);
});

test('18 native profiles have distinct suspension responses and retain their source attributes', () => {
  const { vehicles } = JSON.parse(readFileSync(new URL('../public/assets/vehicles/manifest.json', import.meta.url)));
  const original = JSON.stringify(vehicles.map(v => v.raw_stats));
  const signatures = new Set();
  for (const v of vehicles) {
    const p = getHandlingProfile(getNormalizedVehicleStats(v.raw_stats), v.variants.stock.ps1.dimensions);
    signatures.add(JSON.stringify([p.wheelbase, p.centerHeight, p.springRate, p.antiRoll]));
    assert.ok(p.reboundDamping > p.compressionDamping);
    assert.ok(p.brakeBias > 0.5 && p.brakeBias < 0.75);
    assert.ok(p.droopTravel > p.bumpTravel);
  }
  assert.equal(signatures.size, 18);
  assert.equal(JSON.stringify(vehicles.map(v => v.raw_stats)), original);
});

test('combined load transfer, suspension and cornering stay bounded for all 18 vehicles', () => {
  const { vehicles } = JSON.parse(readFileSync(new URL('../public/assets/vehicles/manifest.json', import.meta.url)));
  for (const v of vehicles) {
    const stats = getNormalizedVehicleStats(v.raw_stats), p = getHandlingProfile(stats, v.variants.stock.ps1.dimensions);
    const car = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, pitch: 0, roll: 0 };
    for (let i = 0; i < 1200; i++) {
      const supportBefore = car.wheelSupport ?? 1;
      stepVehicleHandling(car, 1 / 60, { stats, profile: p, throttle: i % 600 < 420 ? 1 : -1,
        steer: Math.sin(i / 80) * 0.8, handbrake: i % 600 > 540, boost: i % 600 < 120 });
      assert.ok(Math.abs(sum(car.tireState.loads) - supportBefore) < 1e-9, v.name);
      car.x += car.vx / 60; car.z += car.vz / 60;
      stepVehicleSuspension(car, 1 / 60, p, () => 0);
      assert.ok(Number.isFinite(car.yaw) && Math.abs(car.y) < 1 && Math.abs(car.vy) < 20, v.name);
    }
    resetHandling(car);
    assert.equal(car.tireState, undefined);
  }
});

test('camera rejects small high-frequency suspension movements but follows jumps and resets', () => {
  const filter = new ChaseHeightFilter();
  filter.update(0, 0);
  let peak = 0;
  for (let i = 0; i < 240; i++) {
    peak = Math.max(peak, Math.abs(filter.update(Math.sin(i / 120 * 2 * Math.PI * 12) * 0.06, 1 / 120)));
  }
  assert.ok(peak < 0.012);
  for (let i = 0; i < 60; i++) filter.update(4, 1 / 120, { grounded: false });
  assert.ok(filter.height > 3.8);
  assert.equal(filter.update(100, 1 / 60), 100);
  assert.equal(filter.update(0, 1 / 60, { reset: true }), 0);
});

test('camera height convergence is consistent at 30, 60 and 144 Hz', () => {
  const heights = [];
  for (const hz of [30, 60, 144]) {
    const filter = new ChaseHeightFilter(); filter.update(0, 0);
    for (let i = 0; i < hz; i++) filter.update(0.8, 1 / hz);
    heights.push(filter.height);
  }
  assert.ok(Math.max(...heights) - Math.min(...heights) < 1e-9);
});
