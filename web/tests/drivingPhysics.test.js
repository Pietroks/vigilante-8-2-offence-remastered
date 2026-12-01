import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getNormalizedVehicleStats } from '../src/vehicleStats.js';
import { getDriveParameters, getTerrainForces, blockTerrainStep } from '../src/drivingPhysics.js';
import { getHandlingProfile, stepVehicleHandling } from '../src/vehicleHandling.js';
import { PoseInterpolation } from '../src/poseInterpolation.js';
import { FrameTiming } from '../src/frameTiming.js';

const vehicles = JSON.parse(readFileSync(new URL('../public/assets/vehicles/manifest.json', import.meta.url))).vehicles;
function speedAfter(vehicle, degrees, seconds = 60, initialSpeed = 0, boost = false) {
  const stats = getNormalizedVehicleStats(vehicle.raw_stats);
  const profile = getHandlingProfile(stats, vehicle.variants.stock.ps1.dimensions);
  const car = { vx: 0, vz: initialSpeed, yaw: 0, grounded: true };
  for (let i = 0; i < seconds * 60; i++) {
    stepVehicleHandling(car, 1 / 60, { stats, profile, throttle: 1, boost,
      forwardGrade: Math.tan(degrees * Math.PI / 180) });
  }
  return car.vz;
}

test('all 18 cars can climb ordinary ramps but lose speed uphill and stall on extreme banks', () => {
  for (const vehicle of vehicles) {
    const flat = speedAfter(vehicle, 0);
    const ramp = speedAfter(vehicle, 15);
    assert.ok(flat > 20 && flat < 65, vehicle.name);
    assert.ok(ramp > 0 && ramp < flat, vehicle.name);
    assert.ok(speedAfter(vehicle, 45) < 0, `${vehicle.name} must roll back`);
    assert.ok(speedAfter(vehicle, 55, 60, 0, true) < 0, `${vehicle.name} boost cannot climb a wall`);
  }
});

test('momentum is preserved on a steep ramp, and downhill gravity adds speed', () => {
  const vehicle = vehicles[0];
  assert.ok(speedAfter(vehicle, 40, 0.5, 35) > 20);
  assert.ok(speedAfter(vehicle, -15) > speedAfter(vehicle, 0));
});

test('cross slopes slide downhill with symmetric signs; hover has no tire restrictions', () => {
  assert.equal(getTerrainForces(0, 0.3, 20).lateral, 0);
  assert.ok(getTerrainForces(0, 2, 20).lateral < 0);
  assert.equal(getTerrainForces(0, 2, 20).lateral, -getTerrainForces(0, -2, 20).lateral);
  assert.deepEqual(getTerrainForces(10, 10, 42, true), { drive: 42, forward: 0, lateral: 0, grip: 1 });
});

test('cliff edges cannot teleport a car upward, while ramps and airborne clearance pass', () => {
  const car = { x: 1, z: 0, y: 0, vx: 30, vz: 0 };
  assert.equal(blockTerrainStep(car, 0, 0, () => 8), true);
  assert.equal(car.x, 0); assert.ok(car.vx < 0);
  car.x = 1;
  assert.equal(blockTerrainStep(car, 0, 0, () => 0.7), false);
  car.y = 9;
  assert.equal(blockTerrainStep(car, 0, 0, () => 8), false);
  car.y = 0;
  assert.equal(blockTerrainStep(car, 0, 0, () => 8, true), false);
});

test('native relative ratings and salvage upgrades retain distinct flat-road performance', () => {
  const speeds = vehicles.map(v => speedAfter(v, 0));
  assert.ok(Math.max(...speeds) - Math.min(...speeds) > 5);
  const stats = getNormalizedVehicleStats(vehicles[0].raw_stats);
  const stock = getDriveParameters(stats), upgraded = getDriveParameters(stats, { speed: 5, accel: 5 });
  assert.ok(upgraded.speedScale > stock.speedScale);
  assert.ok(upgraded.thrust > stock.thrust);
});

test('presentation advances smoothly at 144 Hz while physics remains fixed at 60 Hz', () => {
  const timing = new FrameTiming(), poses = new PoseInterpolation();
  const car = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  poses.begin(car); poses.end(car);
  let previous = 0;
  for (let frame = 0; frame < 144; frame++) {
    timing.advance(1 / 144, 1, dt => { poses.begin(car); car.x += 30 * dt; poses.end(car); });
    const visual = poses.sample(car, timing.accumulator / timing.step).x;
    assert.ok(visual >= previous - 1e-9);
    if (frame > 4) assert.ok(Math.abs(visual - previous - 30 / 144) < 1e-8);
    previous = visual;
  }
  assert.ok(Math.abs(car.x - 30) < 1e-8);
});

test('interpolation takes the shortest yaw path and snaps across teleports', () => {
  const poses = new PoseInterpolation();
  const car = { x: 0, y: 0, z: 0, yaw: Math.PI - 0.1, pitch: 0, roll: 0 };
  poses.begin(car); car.x = 1; car.yaw = -Math.PI + 0.1; poses.end(car);
  assert.ok(Math.abs(poses.sample(car, 0.5).yaw - Math.PI) < 1e-9);
  car.x = 100;
  assert.equal(poses.sample(car, 0.5).x, 100);
  poses.begin(car); car.x = 200; poses.end(car);
  assert.equal(poses.sample(car, 0.5).x, 200);
});
