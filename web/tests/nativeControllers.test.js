import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { NativeSpecialControllers } from '../src/nativeSpecialControllers.js';
import { stepVehicleHandling } from '../src/vehicleHandling.js';
import { ArenaCombatSystem } from '../src/arenaCombat.js';

function fixture() {
  const car = (z = 0) => ({ x: 0, y: 0, z, yaw: 0, pitch: 0, roll: 0, vx: 2, vy: 0, vz: 10,
    alive: true, visual: new THREE.Group() });
  const owner = car(), victim = car(5), distant = car(40), actors = [owner, victim, distant];
  const projectiles = [], damage = [], removed = [], models = [];
  const system = new NativeSpecialControllers({ actors: () => actors, projectiles: () => projectiles,
    alive: c => c.weapon ? c.life > 0 : c.alive, visual: c => c.visual,
    height: () => 0, blocked: () => false,
    damage: (v, amount) => damage.push({ v, amount }),
    model: key => { models.push(key); return new THREE.Group(); }, remove: m => removed.push(m),
    place: (m, x, y, z, yaw, scale) => { if (m) { m.position.set(x, y, z); m.scale.setScalar(scale); } },
  });
  const start = style => system.start(style, owner, owner, distant, 'stock', 1);
  const advance = seconds => { for (let t = 0; t < seconds - 1e-9; t += 1 / 60) system.update(1 / 60); };
  return { owner, victim, distant, actors, projectiles, damage, system, start, advance, models, removed, car };
}

test('Collector captures one front contact, leaves distant cars alone and throws on expiry', () => {
  const f = fixture(); f.start('lunar'); f.advance(0.5);
  assert.ok(f.victim.nativeControl); assert.equal(f.distant.nativeControl, undefined);
  assert.equal(f.owner.nativeControl, undefined); assert.equal(f.system.busy(f.owner), true);
  assert.equal(f.start('lunar'), false);
  f.advance(3.6);
  assert.equal(f.victim.nativeControl, undefined); assert.ok(f.victim.vy > 20);
  assert.ok(f.victim.vz > f.owner.vz); assert.equal(f.system.active.length, 0);
  assert.ok(f.damage.every(d => d.v === f.victim));
});

test('capture does not teleport a locked distant target or steal an already held vehicle', () => {
  const f = fixture(); f.victim.z = 25; f.start('lunar'); f.advance(1);
  assert.equal(f.system.active[0].victim, undefined);
  f.victim.z = 5; f.advance(0.1);
  const otherOwner = f.car(); f.actors.push(otherOwner);
  f.system.start('scrap', otherOwner, otherOwner, f.victim, 'stock', 1); f.advance(0.1);
  assert.equal(f.victim.nativeControl.state.style, 'lunar');
});

test('Compactor squeezes a contact, damages in stages and restores model scale on ejection', () => {
  const f = fixture(); f.victim.visual.scale.set(2, 3, 4); f.start('scrap'); f.advance(2);
  assert.ok(f.victim.visual.scale.x < 2); assert.equal(f.damage.length, 1);
  f.advance(0.7);
  assert.equal(f.damage.length, 2); assert.deepEqual(f.victim.visual.scale.toArray(), [2, 3, 4]);
  assert.equal(f.victim.nativeControl, undefined); assert.ok(f.victim.vy > 0); assert.equal(f.victim.roll, 0);
});

test('owner death and arena clear release captured controls and visual transforms', () => {
  for (const reason of ['death', 'clear']) {
    const f = fixture(); f.start('scrap'); f.advance(1.2);
    if (reason === 'death') { f.owner.alive = false; f.advance(0.1); } else f.system.clear();
    assert.equal(f.victim.nativeControl, undefined); assert.equal(f.system.active.length, 0);
    assert.deepEqual(f.victim.visual.scale.toArray(), [1, 1, 1]);
  }
});

test('Rift Blade carries its owner into a dash, hits contacts once and restores appearance/control', () => {
  const f = fixture(); f.start('riptide'); f.advance(0.4);
  assert.ok(f.owner.nativeControl); assert.equal(f.owner.z, 0);
  assert.ok(f.owner.visual.scale.x < 1); f.advance(0.5);
  assert.ok(f.owner.z > 10); assert.equal(f.damage.filter(d => d.v === f.victim).length, 1);
  f.advance(2); assert.equal(f.owner.nativeControl, undefined);
  assert.deepEqual(f.owner.visual.scale.toArray(), [1, 1, 1]);
  assert.deepEqual(f.models, ['rift_blade_stock']);
});

test('Hard Time launches before freezing, excludes owner and restores projectile motion/lifetime', () => {
  const f = fixture(); f.victim.z = 18;
  const p = { x: 0, y: 1, z: 16, vx: 8, vy: -1, vz: 15, life: 2, weapon: {}, owner: f.victim };
  f.projectiles.push(p); f.start('timewarp'); f.advance(0.4);
  assert.equal(f.victim.nativeControl, undefined); assert.equal(f.system.active[0].phase, 'opening');
  f.advance(0.5); assert.ok(f.victim.nativeControl); assert.ok(p.nativeControl);
  assert.equal(f.owner.nativeControl, undefined); assert.equal(f.damage.length, 0);
  assert.equal(p.vx, 0); assert.equal(p.life, 2);
  f.advance(9);
  assert.equal(p.nativeControl, undefined); assert.equal(f.victim.nativeControl, undefined);
  assert.equal(p.vx, 8); assert.equal(p.vz, 15); assert.equal(p.life, 2);
  assert.equal(f.victim.vz, 10); assert.equal(f.system.active.length, 0);
});

test('native control stops handling and freezes the projectile lifetime in the combat loop', () => {
  const f = fixture(); f.owner.nativeControl = {};
  stepVehicleHandling(f.owner, 1 / 60, {});
  assert.equal(f.owner.yaw, 0); assert.equal(f.owner.vz, 10);
  const p = { life: 2, nativeControl: {} };
  const combat = Object.create(ArenaCombatSystem.prototype);
  combat.projectiles = [p]; combat.getPlayerCar = () => f.owner;
  combat.updateProjectiles(1, {}); assert.equal(p.life, 2);
});

test('native controller model exports exist for both variants and rendering qualities', () => {
  const manifest = JSON.parse(readFileSync(new URL('../public/assets/combat/combat_manifest.json', import.meta.url)));
  for (const key of ['rift_blade', 'hard_time', 'hard_time_burst']) for (const variant of ['stock', 'upgraded']) {
    for (const quality of ['ps1', 'hd']) assert.ok(manifest.projectiles[`${key}_${variant}`]?.[quality]);
  }
});

test('arena cleanup keeps cached native GLB geometry and materials reusable', () => {
  const combat = Object.create(ArenaCombatSystem.prototype), mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  mesh.geometry.dispose = mesh.material.dispose = () => { throw new Error('Shared resource disposed'); };
  Object.assign(combat, { activeSpecialFX: [{ mesh, sharedAsset: true }], combatGroup: new THREE.Group(),
    projectiles: [], mines: [], beams: [], flipbooks: [], particles: [], debris: [], shockwaves: [], mortarMarker: {}, clearQuestItems() {} });
  combat.clearDynamicEntities();
  assert.equal(combat.activeSpecialFX.length, 0);
});
