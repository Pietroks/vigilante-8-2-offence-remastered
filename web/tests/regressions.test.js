import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { ArenaQuestSystem } from '../src/arenaQuest.js';
import { ArenaCombatSystem, VEHICLE_SPECIALS } from '../src/arenaCombat.js';
import { createWheelFortuneShot } from '../src/nativeSpecialRules.js';
import { FrameTiming } from '../src/frameTiming.js';
import { cloneAssetInstance } from '../src/assetInstances.js';

const meta = JSON.parse(readFileSync(new URL('../public/assets/arenas/route66/arena.json', import.meta.url)));
function fixture(vehicle = 0) {
  const car = { x: 0, y: 0, z: 0 };
  const c = Object.create(ArenaCombatSystem.prototype);
  Object.assign(c, {
    player: { hp: 100, maxHp: 100, shield: 0, deadTimer: 0, score: 0, shake: 0 },
    enemies: Array.from({ length: 4 }, () => ({ alive: true })),
    events: { destructibles: [{ kind: 'Observatory', destroyed: false },
      { kind: 'ServiceStation', destroyed: false }, { kind: 'ServiceStation', destroyed: false }], policeUnits: [] },
    combatGroup: new THREE.Group(), questItemTemplates: {},
    getArenaMeta: () => meta, getPlayerVehicleIndex: () => vehicle,
    getPlayerCar: () => car, sampleHeight: () => 0,
    resetPlayerLoadout() { this.player.hp = 100; this.player.deadTimer = 0; },
    onPopup() {}, onKillFeed() {}, spawnExplosion() {}, spawnCarPartBurst() {},
    _updateChassisDamageVisual() {},
  });
  c.questSystem = new ArenaQuestSystem(c);
  c.setGameMode('quest');
  return c;
}
function readyToWin(c) {
  c.quest.collected = c.quest.required;
  c.quest.enemiesDefeated = c.quest.enemiesTotal;
  c.quest.items.forEach((i) => { i.collected = true; });
}

test('Wheel O Fortune preserves the native one-in-four variant and selects the current vehicle bank', () => {
  for (const variant of ['stock', 'upgraded']) {
    const shots = [0, 0.25, 0.5, 0.9999].map((value) => createWheelFortuneShot(variant, () => value));
    assert.equal(shots.filter((s) => s.rare).length, 1);
    assert.equal(shots[0].weapon.projKey, `wheel_fortune_${variant}_rare`);
    assert.equal(shots[1].weapon.projKey, `wheel_fortune_${variant}_regular`);
    assert.equal(shots[0].extra.extraKnockback / shots[1].extra.extraKnockback, 1.5);
  }
});

test('Wheel O Fortune launches one physical native projectile and deals damage only on impact', () => {
  const c = fixture(); const car = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 3, vy: 0, vz: 8 };
  const template = new THREE.Group(); template.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 2)));
  const hits = [], sounds = [];
  Object.assign(c, { getPlayerCar: () => car, getPlayerVariant: () => 'stock', specialRandom: () => 0,
    projectileTemplates: { wheel_fortune_stock_rare: template }, projectiles: [], crates: [], interactiveProps: [],
    disabledColliderNodes: new Set(), enemies: [], events: { checkProjectileHit: () => false },
    spawnFlipbook() {}, audio: { playVehicleSpecial() {}, playProjectileHit() {}, playWheelFortuneImpact: (...args) => sounds.push(args) },
    _scheduleEvent() { throw Error('the native launcher does not schedule radial pulses'); },
    applySplashDamage() { throw Error('no instant area damage'); },
    _applyDamageToEnemy: (...args) => hits.push(args),
  });
  c.executeUniqueSpecial('player', car, VEHICLE_SPECIALS[1], null);
  assert.equal(c.projectiles.length, 1); assert.equal(hits.length, 0); assert.equal(sounds.length, 0);
  const projectile = c.projectiles[0];
  assert.equal(projectile.weapon.projKey, 'wheel_fortune_stock_rare');
  assert.equal(projectile.mesh.children.length, 1);
  assert.equal(projectile.vx, 3); assert.equal(projectile.vz, 98);
  c.updateProjectiles(1 / 60, null);
  assert.equal(hits.length, 0); assert.equal(c.projectiles.length, 1);
  const victim = { x: projectile.x + projectile.vx / 60, y: 0, z: projectile.z + projectile.vz / 60, radius: 2.4, alive: true };
  c.enemies = [victim];
  c.updateProjectiles(1 / 60, null);
  assert.equal(c.projectiles.length, 0); assert.equal(hits.length, 1);
  assert.equal(hits[0][0], victim); assert.equal(hits[0][6], true);
  assert.equal(sounds.length, 1); assert.equal(sounds[0][0], true);
});

test('explosions respect elevation and direct hits have equal falloff for player and AI', () => {
  const c = fixture(); const car = { x: 0, y: 70, z: 0 };
  const rival = { alive: true, x: 0, y: 70, z: 0, radius: 2.4 };
  Object.assign(c, { crates: [], interactiveProps: [], getPlayerCar: () => car,
    enemies: [rival], events: { damageDestructibleAt() {} } });
  const hits = [];
  c.damagePlayer = (damage) => hits.push(['player', damage]);
  c._applyDamageToEnemy = (enemy, damage) => hits.push(['rival', damage]);
  c.applySplashDamage(0, 0, 0, 10, 30, null);
  assert.equal(hits.length, 0); // No blast damage seventy metres below a car.
  car.y = 0; rival.y = 0;
  c.applySplashDamage(0, 1.2, 0, 10, 30, null, 'player');
  assert.deepEqual(hits, [['player', 30], ['rival', 30]]);
  hits.length = 0;
  car.x = 4; rival.x = 4;
  c.applySplashDamage(0, 1.2, 0, 10, 30, null, 'player');
  assert.equal(hits[0][1], 30);
  assert.ok(hits[1][1] < 30);
});

test('Quest result plays the matching original outcome voice once', () => {
  const c = fixture(); const calls = [];
  c.audio = { stopAllArenaLoops() {}, playWhammy() {}, playOutcomeVoice: (...args) => calls.push(args) };
  readyToWin(c); c.updateQuest(1 / 60, 0, meta); c.updateQuest(1 / 60, 0, meta);
  assert.deepEqual(calls, [[0, true]]);
  const failed = fixture(6);
  failed.audio = c.audio; failed.questSystem.finish(false, 'VEÍCULO DESTRUÍDO');
  assert.deepEqual(calls.at(-1), [6, false]);
});

test('laser damage follows the visible beam in three dimensions, including upward aim', () => {
  const c = fixture();
  const car = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  const ground = { id: 'ground', alive: true, x: 0, y: 0, z: 30 };
  const elevated = { id: 'elevated', alive: true, x: 0, y: 29, z: 30 };
  const hits = new Set(), beams = [];
  Object.assign(c, { enemies: [ground, elevated], getPlayerCar: () => car,
    spawnBeamFX: (...args) => beams.push(args),
    _applyDamageToEnemy: (enemy) => hits.add(enemy.id) });
  const laser = { name: 'Laser', color: '#00ffff', style: 'laser' };
  c.executeUniqueSpecial('player', car, laser, null);
  for (let i = 0; i < 35; i++) c.nativeControllers.update(1 / 60);
  assert.deepEqual([...hits], ['ground']);
  hits.clear(); beams.length = 0; c.nativeControllers.clear();
  car.pitch = -Math.PI / 4;
  c.executeUniqueSpecial('player', car, laser, null);
  for (let i = 0; i < 35; i++) c.nativeControllers.update(1 / 60);
  assert.deepEqual([...hits], ['elevated']);
  assert.ok(beams.some(b => b[4] > b[1]));
});

test('WHAMMY never combines different attackers or grants their bonus to the player', () => {
  const c = fixture(); const victim = {}; const rival = {};
  assert.equal(c._checkWhammyBonus(victim, 'cannon', rival), 1);
  assert.equal(c._checkWhammyBonus(victim, 'mg', 'player'), 1);
  assert.equal(c.player.score, 0);
  assert.equal(c._checkWhammyBonus(victim, 'rockets', rival), 1.35);
  assert.equal(c.player.score, 0);
});

test('WHAMMY awards each new tier once, without repeating points for every bullet', () => {
  const c = fixture(); const victim = {};
  c._checkWhammyBonus(victim, 'rockets', 'player');
  assert.equal(c._checkWhammyBonus(victim, 'mg', 'player'), 1.35);
  assert.equal(c.player.score, 400);
  for (let i = 0; i < 100; i++) c._checkWhammyBonus(victim, 'mg', 'player');
  assert.equal(c.player.score, 400);
  assert.equal(victim.recentHits.length, 2);
  c._checkWhammyBonus(victim, 'cannon', 'player');
  assert.equal(c.player.score, 1000);
});

test('WHAMMY expires with simulation time and ignores environmental hits', () => {
  const c = fixture(); const victim = {};
  c._checkWhammyBonus(victim, 'rockets', 'player');
  c.combatTime = 2.6;
  assert.equal(c._checkWhammyBonus(victim, 'mg', 'player'), 1);
  assert.equal(c._checkWhammyBonus(victim, 'fire', null), 1);
  assert.equal(c.player.score, 0);
});

for (const [vehicle, kind, count] of [[0, 'briefcase', 2], [6, 'bomb', 3], [12, 'gas', 2]]) {
  test(`vehicle ${vehicle} uses its faction's retail objectives and object IDs`, () => {
    const c = fixture(vehicle);
    assert.equal(c.quest.kind, kind);
    assert.equal(c.quest.required, count);
    assert.equal(c.quest.items.length, count);
    const ids = meta.quest_definitions.factions[vehicle / 6].object_ids;
    const records = [...meta.quest_objects.gas_cans, ...meta.quest_objects.bombs];
    assert.deepEqual(c.quest.items.map((i) => [i.x, i.z]), ids.map((id) => {
      const r = records.find((r) => r.oid === id); return [r.x, r.z];
    }));
  });
}
test('destroyed observatory defeats Vigilantes even with all other objectives complete', () => {
  const c = fixture(); readyToWin(c);
  c.events.destructibles[0].destroyed = true;
  c.updateQuest(1 / 60, 0, meta);
  assert.equal(c.quest.failed, true);
  assert.equal(c.quest.completed, false);
  assert.equal(c.player.score, 0);
});
test('missing observatory does not silently satisfy protection', () => {
  const c = fixture(); readyToWin(c); c.events.destructibles.shift();
  c.updateQuest(1 / 60, 0, meta);
  assert.equal(c.quest.failed, true);
});
test('victory awards the bonus once and freezes mission time', () => {
  const c = fixture(); readyToWin(c);
  c.updateQuest(1 / 60, 0, meta);
  assert.equal(c.quest.completed, true);
  const elapsed = c.quest.elapsed;
  c.updateQuest(10, 10, meta);
  assert.equal(c.player.score, 5000);
  assert.equal(c.quest.elapsed, elapsed);
});
test('Coyotes must destroy both gas stations and may destroy the observatory', () => {
  const c = fixture(6); readyToWin(c);
  c.events.destructibles[0].destroyed = true;
  c.events.destructibles[1].destroyed = true;
  c.updateQuest(1 / 60, 0, meta);
  assert.equal(c.quest.completed, false); assert.equal(c.quest.failed, false);
  c.events.destructibles[2].destroyed = true;
  c.updateQuest(1 / 60, 0, meta);
  assert.equal(c.quest.completed, true);
});
test('Drifters cannot win during a player police pursuit', () => {
  const c = fixture(12); readyToWin(c);
  c.events.policeUnits = [{ state: 'chasing', target: 'player' }];
  c.updateQuest(1 / 60, 0, meta); assert.equal(c.quest.completed, false);
  c.events.policeUnits[0].state = 'parked';
  c.updateQuest(1 / 60, 0, meta); assert.equal(c.quest.completed, true);
});
test('lethal player damage defeats Quest and never respawns or allows firing', () => {
  const c = fixture(); c.damagePlayer(200, 0, 0);
  assert.equal(c.quest.failed, true); assert.equal(c.player.hp, 0);
  c.update(10, 10, true, 'remaster');
  c.player.deadTimer = 0; // Even a stale timer cannot reopen a terminal match.
  c.getPlayerCar = () => { throw new Error('terminal quest must reject firing'); };
  c.firePlayerWeapon();
  assert.equal(c.player.hp, 0);
});
test('FFA retains its respawn countdown', () => {
  const c = fixture(); c.setGameMode('ffa'); c.damagePlayer(200, 0, 0);
  assert.equal(c.quest.failed, false); assert.equal(c.player.deadTimer, 3.2);
});
test('new mission clears old beacons, result, timers and counters', () => {
  const c = fixture(); readyToWin(c); c.questSystem.finish(true);
  const oldItems = [...c.quest.items]; c.setGameMode('quest');
  assert.equal(c.quest.completed, false); assert.equal(c.quest.failed, false);
  assert.equal(c.quest.collected, 0); assert.equal(c.quest.elapsed, 0);
  assert.equal(c.player.score, 0);
  assert.equal(c.combatGroup.children.length, 2);
  assert.ok(oldItems.every((i) => i.group.parent === null));
});
for (const fps of [60, 30, 10, 5]) {
  test(`${fps} FPS is measured honestly and advances one second of simulation`, () => {
    const timing = new FrameTiming(); let seconds = 0;
    for (let i = 0; i < fps; i++) timing.advance(1 / fps, 1, (dt) => { seconds += dt; });
    assert.equal(timing.fps, fps);
    assert.ok(Math.abs(seconds - 1) < 1e-8);
  });
}
test('slow motion, catch-up limit and tab resume use separate clocks', () => {
  const t = new FrameTiming(); let time = 0;
  for (let i = 0; i < 60; i++) t.advance(1 / 60, 0.28, (dt) => { time += dt; });
  assert.equal(t.fps, 60); assert.ok(Math.abs(time + t.accumulator - 0.28) < 1e-8);
  t.reset(); time = 0; t.advance(60, 1, (dt) => { time += dt; });
  assert.ok(time <= 0.25 + 1e-8);
});
test('instance damage and repair cannot alter another instance or its cached template', () => {
  const template = new THREE.Group();
  template.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ color: 0xffffff })));
  const a = cloneAssetInstance(template), b = cloneAssetInstance(template);
  a.children[0].material.color.set(0x000000);
  assert.equal(b.children[0].material.color.getHex(), 0xffffff);
  assert.equal(template.children[0].material.color.getHex(), 0xffffff);
  assert.equal(a.children[0].geometry, template.children[0].geometry);
});
