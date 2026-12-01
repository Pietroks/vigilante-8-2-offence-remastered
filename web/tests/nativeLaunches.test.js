import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { ArenaCombatSystem, VEHICLE_SPECIALS } from '../src/arenaCombat.js';
import { createNativeLaunchPlan, NATIVE_DISCO_TOPOLOGY } from '../src/nativeSpecialRules.js';

function fixture(index) {
  const car = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 3, vy: 0, vz: 10, alive: true, vehIdx: index, variant: 'stock' };
  const system = Object.create(ArenaCombatSystem.prototype), shots = [], pending = [];
  Object.assign(system, { player: { deadTimer: 0, shake: 0 }, projectileTemplates: {}, activeSpecialFX: [],
    combatGroup: new THREE.Group(), matTracer: new THREE.MeshBasicMaterial(), specialRandom: () => 0,
    getPlayerCar: () => car, getPlayerVehicleIndex: () => index, getPlayerVariant: () => 'stock', onPopup() {},
    spawnProjectile: (...args) => shots.push(args), _scheduleEvent: (t, fn) => pending.push({ t, fn }) });
  return { system, car, shots, pending };
}

test('native launch structures replace the invented burst counts without adding a self boost', () => {
  for (const [index, count] of [[0, 1], [2, 3], [4, 2], [5, 4], [7, 1], [8, 1]]) {
    const f = fixture(index);
    f.system.executeUniqueSpecial('player', f.car, VEHICLE_SPECIALS[index], null);
    f.pending.forEach(event => event.fn());
    assert.equal(f.shots.length, count, VEHICLE_SPECIALS[index].name);
    assert.equal(f.car.vz, 10); assert.equal(f.car.vx, 3);
  }
});

test('Smog Check launches backwards, inherits vehicle motion and does not instantly damage a circle', () => {
  const f = fixture(8);
  f.system.applySplashDamage = () => { throw new Error('No radial launch damage'); };
  f.system.executeUniqueSpecial('player', f.car, VEHICLE_SPECIALS[8], null);
  const shot = f.shots[0];
  assert.ok(shot[4] < 0); assert.ok(shot[11] < 0);
  assert.equal(shot[1].isGas, true);
  assert.equal(shot[1].homing, false);
});

test('stock and Hotrod native models are available for every implemented native launch plan', () => {
  const manifest = JSON.parse(readFileSync(new URL('../public/assets/combat/combat_manifest.json', import.meta.url)));
  for (const style of ['tantrum', 'sidecar', 'thunder', 'abduction', 'lemming', 'smog']) {
    for (const variant of ['stock', 'upgraded']) {
      for (const shot of createNativeLaunchPlan(style, variant)) {
        if (!shot.weapon.projKey) continue;
        assert.ok(manifest.projectiles[shot.weapon.projKey]?.hd, shot.weapon.projKey);
        assert.ok(manifest.projectiles[shot.weapon.projKey]?.ps1, shot.weapon.projKey);
      }
    }
  }
});

test('Disco Inferno creates one rising ball and emits children over time rather than six instant missiles', () => {
  const f = fixture(11);
  f.system.executeUniqueSpecial('player', f.car, VEHICLE_SPECIALS[11], null);
  assert.equal(f.shots.length, 0); assert.equal(f.system.activeSpecialFX.length, 1);
  const ball = f.system.activeSpecialFX[0];
  assert.equal(ball.kind, 'native_disco_ball');
  Object.assign(f.system, { beams: [], scheduledEvents: [], flipbooks: [], particles: [], debris: [], shockwaves: [] });
  const initialHeight = ball.y;
  for (let i = 0; i < 30; i++) f.system.updateVFX(1 / 60, i / 60);
  assert.ok(ball.y > initialHeight);
  assert.ok(f.shots.length >= 1 && f.shots.length <= 2);
  assert.ok(f.shots.every(s => s[1].projKey === 'disco_ray_0_stock'));
  assert.deepEqual(NATIVE_DISCO_TOPOLOGY.childParts, [3, 1, 2]);
  for (let i = 30; i < 250; i++) f.system.updateVFX(1 / 60, i / 60);
  assert.equal(f.shots.length, 15); // The native emission at tick 240 precedes removal.
  assert.equal(f.system.activeSpecialFX.length, 0);
});

test('Tow Twister without a target cannot consume ammo or fire a generic cannon', () => {
  const f = fixture(3);
  Object.assign(f.system.player, { fireCd: 0, specialAmmo: 2, slots: [] });
  f.system.questSystem = { state: { active: false } };
  f.system.lockedEnemy = null;
  f.system.firePlayerWeapon(true);
  assert.equal(f.system.player.specialAmmo, 2);
  assert.equal(f.shots.length, 0);
});
