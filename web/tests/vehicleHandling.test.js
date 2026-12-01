import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getNormalizedVehicleStats } from '../src/vehicleStats.js';
import { getHandlingProfile, resetHandling, stepVehicleHandling } from '../src/vehicleHandling.js';
import * as THREE from 'three';
import { ArenaCombatSystem } from '../src/arenaCombat.js';

const vehicles = JSON.parse(readFileSync(new URL('../public/assets/vehicles/manifest.json', import.meta.url))).vehicles;
function fixture(index = 0, speed = 25) {
  const v = vehicles[index], stats = getNormalizedVehicleStats(v.raw_stats);
  const profile = getHandlingProfile(stats, v.variants.stock.hd.dimensions);
  return { car: { vx: 0, vz: speed, yaw: 0, grounded: true }, options: { stats, profile } };
}
function run(f, seconds, input = {}) {
  for (let i = 0; i < seconds * 60; i++) stepVehicleHandling(f.car, 1 / 60, { ...f.options, ...input });
  return f.car;
}

test('airborne steering cannot redirect world momentum or produce tire acceleration', () => {
  const f = fixture(); f.car.grounded = false; f.car.yawRate = 1;
  const initialSpeed = f.car.vz;
  run(f, 1, { steer: 1, throttle: 1, boost: true, handbrake: true });
  assert.equal(f.car.vx, 0);
  assert.ok(Math.abs(f.car.vz - initialSpeed * Math.exp(-0.18)) < 1e-10);
  assert.ok(f.car.yaw > 0);
  assert.equal(f.car.handling.gripUsage, 0);
});

test('changing heading needs finite tire force to bend the trajectory', () => {
  const f = fixture(); f.car.yaw = 0.25;
  const before = Math.atan2(f.car.vx, f.car.vz);
  stepVehicleHandling(f.car, 1 / 60, { ...f.options, steer: 1 });
  const trajectory = Math.atan2(f.car.vx, f.car.vz);
  assert.ok(trajectory > before);
  assert.ok(trajectory < f.car.yaw * 0.2);
  assert.ok(Math.abs(f.car.handling.lateralSpeed) > 1);
});

test('full throttle in a saturated corner consumes grip and reduces longitudinal acceleration', () => {
  const straight = fixture(), corner = fixture();
  corner.car.vx = 15;
  stepVehicleHandling(straight.car, 1 / 60, { ...straight.options, throttle: 1 });
  stepVehicleHandling(corner.car, 1 / 60, { ...corner.options, throttle: 1 });
  assert.ok(corner.car.vz - 25 < straight.car.vz - 25);
  assert.ok(corner.car.vx < 15);
  assert.equal(corner.car.handling.gripUsage, 1);
});

test('coasting and steering never add kinetic energy on flat ground', () => {
  for (const input of [{ steer: 1 }, { steer: -1 }, { steer: 1, handbrake: true }]) {
    const f = fixture(); let previous = Math.hypot(f.car.vx, f.car.vz);
    for (let i = 0; i < 300; i++) {
      stepVehicleHandling(f.car, 1 / 60, { ...f.options, ...input });
      const speed = Math.hypot(f.car.vx, f.car.vz);
      assert.ok(speed <= previous + 1e-8);
      previous = speed;
    }
  }
});

test('steering is symmetric and reverse gear reverses steering polarity', () => {
  const left = fixture(), right = fixture(), reverse = fixture(0, -8);
  run(left, 0.5, { steer: 1 }); run(right, 0.5, { steer: -1 }); run(reverse, 0.5, { steer: 1 });
  assert.ok(left.car.yaw > 0); assert.ok(reverse.car.yaw < 0);
  assert.ok(Math.abs(left.car.yaw + right.car.yaw) < 1e-9);
  assert.ok(Math.abs(left.car.vx + right.car.vx) < 1e-9);
});

test('handbrake permits more slip and release progressively recovers grip', () => {
  const normal = fixture(10, 35), drifting = fixture(10, 35);
  run(normal, 0.5, { steer: 1, throttle: 1 });
  run(drifting, 0.5, { steer: 1, throttle: 1, handbrake: true });
  const slip = Math.abs(drifting.car.handling.slip);
  assert.ok(slip > Math.abs(normal.car.handling.slip));
  run(drifting, 2, { steer: 0, throttle: 0.2 });
  assert.ok(Math.abs(drifting.car.handling.slip) < slip * 0.5);
});

test('brakes stop a moving car before engaging reverse and handbrake cannot reverse it', () => {
  const brake = fixture(0, 30), handbrake = fixture(0, 30);
  run(brake, 0.5, { throttle: -1 });
  assert.ok(brake.car.vz > 0 && brake.car.vz < 25);
  run(brake, 3, { throttle: -1 });
  assert.ok(brake.car.vz < 0);
  run(handbrake, 4, { handbrake: true });
  assert.ok(handbrake.car.vz >= 0 && handbrake.car.vz < 0.2);
});

test('native mass, agility and measured axle spacing affect handling without changing ratings', () => {
  const light = fixture(2), heavy = fixture(4);
  assert.ok(light.options.profile.yawResponse > heavy.options.profile.yawResponse);
  assert.ok(light.options.profile.steerResponse > heavy.options.profile.steerResponse);
  const before = JSON.stringify(vehicles[0].raw_stats);
  const stats = getNormalizedVehicleStats(vehicles[0].raw_stats);
  const profile = getHandlingProfile(stats, {}, [{ lz: -2 }, { lz: 2 }]);
  assert.equal(profile.wheelbase, 4);
  assert.equal(JSON.stringify(vehicles[0].raw_stats), before);
});

test('all 18 vehicles stay finite through throttle, boost, braking and countersteering', () => {
  for (let index = 0; index < vehicles.length; index++) {
    const f = fixture(index, 0);
    for (const input of [
      { throttle: 1 }, { throttle: 1, boost: true }, { throttle: 1, steer: 1 },
      { steer: -1, handbrake: true }, { throttle: -1, steer: -1 }, { throttle: 1 },
    ]) {
      run(f, 2, input);
      for (const key of ['vx', 'vz', 'yaw', 'yawRate', 'longitudinalAccel', 'lateralAccel']) {
        assert.ok(Number.isFinite(f.car[key]), `${vehicles[index].name}: ${key}`);
      }
      assert.ok(Math.hypot(f.car.vx, f.car.vz) < 100);
    }
    resetHandling(f.car);
    assert.equal(f.car.yawRate, 0);
    assert.equal(f.car.longitudinalAccel, 0);
  }
});

test('hover keeps its separate propulsion and steering behavior', () => {
  const f = fixture(); f.car.grounded = false;
  run(f, 1, { throttle: 1, steer: 1, hovering: true, forwardGrade: 3, lateralGrade: 3 });
  assert.ok(f.car.yaw > 0);
  assert.ok(Math.hypot(f.car.vx, f.car.vz) > 20);
});

test('the actual rival update integrates handling, terrain, wheel steering and skid effects', () => {
  for (const mode of ['ps1', 'remaster']) {
    const f = fixture(10, 15);
    const enemy = Object.assign(f.car, {
      x: 0, y: 0, z: 0, vy: 0, speed: 15, pitch: 0, roll: 0, flipRoll: 0,
      root: new THREE.Group(), shadow: { visible: true }, pivot: new THREE.Group(),
      wheelNodes: [], frontWheelNodes: [new THREE.Group()], slots: [], shieldFrames: [],
      vehStats: f.options.stats, handlingProfile: f.options.profile,
      target: 'player', aiState: 'pursue', aiArchetype: 'skirmisher',
      stuckCheckX: 0, stuckCheckZ: 0,
      aiStateTimer: 100, aiTimer: 100, fireCd: 100, hp: 100, maxHp: 100,
      alive: true, radius: 2.35, strafeSign: 1, specialAmmo: 0,
      avoidSteer: 0, avoidBlocked: false,
    });
    for (const key of ['portalCd', 'aggroTimer', 'doubleTimer', 'jammerTimer', 'hoverTimer',
      'slowTimer', 'mineCd', 'shield', 'burnTimer', 'wreckedTimer', 'avoidCd',
      'stuckTimer', 'wallHitTime', 'dustCd', 'smokeCd', 'flameCd']) enemy[key] = 0;
    const system = Object.create(ArenaCombatSystem.prototype);
    let skids = 0;
    Object.assign(system, {
      enemies: [enemy], player: { deadTimer: 0, jammerTimer: 0 },
      getPlayerCar: () => ({ x: 160, y: 0, z: 300, vx: 0, vz: 0 }),
      sampleHeight: () => 0, crates: [], serviceStations: [], disabledColliderNodes: new Set(),
      _probeAIObstacles() {}, _updateMountRecoil() {}, _checkPortalWarp() {}, spawnTireDust() {},
      decals: { updateCarSkids() { skids++; } },
    });
    const meta = { world: { min_x: -1000, max_x: 1000, min_z: -1000, max_z: 1000 } };
    for (let frame = 0; frame < 120; frame++) system.updateEnemiesFFA(1 / 60, frame / 60, meta, mode);
    assert.ok(enemy.x > 0 && enemy.z > 10, JSON.stringify({ x: enemy.x, z: enemy.z, yaw: enemy.yaw, state: enemy.aiState, speed: enemy.speed, recovery: enemy.drivingRecovery }));
    assert.ok(Number.isFinite(enemy.frontWheelNodes[0].rotation.y));
    assert.ok(Number.isFinite(enemy.root.position.x));
    assert.equal(skids, 120);
  }
});
