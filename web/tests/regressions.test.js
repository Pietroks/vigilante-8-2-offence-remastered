import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { ArenaQuestSystem } from '../src/arenaQuest.js';
import { ArenaCombatSystem } from '../src/arenaCombat.js';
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
