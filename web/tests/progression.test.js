import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { ArenaCombatSystem } from '../src/arenaCombat.js';
import { ArenaQuestSystem } from '../src/arenaQuest.js';
import { Route66EventsSystem } from '../src/arenaEvents.js';
import { getVehicleMaxHp, getNormalizedVehicleStats, HOTROD_HP_BONUS } from '../src/vehicleStats.js';
import { VehicleProgressStore } from '../src/vehicleProgress.js';

const manifest = JSON.parse(readFileSync(new URL('../public/assets/vehicles/manifest.json', import.meta.url)));
const meta = JSON.parse(readFileSync(new URL('../public/assets/arenas/route66/arena.json', import.meta.url)));

test('modern driving preserves native rating order and keeps weight separate from armor', () => {
  const stats = manifest.vehicles.map((v) => getNormalizedVehicleStats(v.raw_stats));
  assert.equal(stats[10].spdNorm, 1); // Tsunami: maximum native speed/acceleration.
  assert.equal(stats[10].accNorm, 1);
  assert.ok(stats[1].accNorm > stats[11].accNorm); // The previous u16 reading reversed this.
  assert.equal(stats[11].avdNorm, 1); // Marathon: maximum native avoidance.
  assert.equal(stats[4].armNorm, 1); // Livingston: maximum native armor.
  for (let i = 0; i < stats.length; i++) {
    for (let j = 0; j < stats.length; j++) {
      for (const [raw, normalized] of [['top_speed', 'spdNorm'], ['acceleration', 'accNorm'], ['armor', 'armNorm'], ['avoidance', 'avdNorm']]) {
        assert.equal(Math.sign(stats[i][normalized] - stats[j][normalized]),
          Math.sign(manifest.vehicles[i].raw_stats[raw] - manifest.vehicles[j].raw_stats[raw]));
      }
    }
  }
  const raw = manifest.vehicles[0].raw_stats;
  assert.equal(getNormalizedVehicleStats({ ...raw, armor: 200 }).mass, stats[0].mass);
});
function storage() {
  const data = new Map();
  return { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
}
function player(store = new VehicleProgressStore(null)) {
  const c = Object.create(ArenaCombatSystem.prototype);
  Object.assign(c, {
    progressStore: store, getManifest: () => manifest, getVehicleHardpoints: () => ({}),
    player: { hp: 100, maxHp: 100, deadTimer: 0, slots: [], salvageBonuses: { speed: 0, accel: 0, armor: 0, avoid: 0 } },
  });
  c.attachPlayerVehicle(null, 0, 'stock', 'remaster');
  return c;
}
test('Hotrod HP bonus survives model replacement, render-mode reload and respawn', () => {
  const c = player(); const stockHp = c.player.maxHp;
  c.applyHotrodEvolution();
  assert.equal(c.player.maxHp, stockHp + HOTROD_HP_BONUS);
  for (const mode of ['remaster', 'ps1', 'remaster']) {
    c.attachPlayerVehicle(null, 0, 'upgraded', mode);
    assert.equal(c.player.maxHp, stockHp + HOTROD_HP_BONUS);
  }
  c.player.hp = 0; c.player.deadTimer = 1;
  c.attachPlayerVehicle(null, 0, 'upgraded', 'remaster');
  assert.equal(c.player.hp, 0); // Loading a model cannot resurrect a destroyed player.
  c.resetPlayerLoadout();
  assert.equal(c.player.hp, stockHp + HOTROD_HP_BONUS);
});
test('armor salvage uses the native relative durability range and cannot exceed its cap', () => {
  const c = player(); const raw = manifest.vehicles[0].raw_stats;
  for (let i = 0; i < 5; i++) c.applySalvageUpgrade('armor');
  assert.equal(c.player.maxHp, getVehicleMaxHp(raw, 'stock', 5));
  const maximum = c.player.maxHp;
  for (let i = 0; i < 30; i++) c.applySalvageUpgrade('armor');
  assert.equal(c.player.maxHp, maximum); assert.equal(c.player.salvageBonuses.armor, 5);
  c.resetPlayerLoadout(); assert.equal(c.player.maxHp, maximum);
});
test('all eighteen vehicles have monotonic armor progress and exactly one Hotrod bonus', () => {
  for (const v of manifest.vehicles) {
    let previous = 0;
    for (let armor = 0; armor <= 5; armor++) {
      const hp = getVehicleMaxHp(v.raw_stats, 'stock', armor);
      assert.ok(hp >= previous); previous = hp;
      assert.equal(getVehicleMaxHp(v.raw_stats, 'upgraded', armor), hp + HOTROD_HP_BONUS);
    }
  }
});
test('vehicle switching isolates salvage, armor and evolution progress', () => {
  const c = player(); c.applySalvageUpgrade('armor'); c.applySalvageUpgrade('speed'); c.applyHotrodEvolution();
  const expected = c.player.maxHp;
  c.attachPlayerVehicle(null, 1, 'stock', 'remaster');
  assert.equal(c.player.salvage, 0); assert.equal(c.player.salvageBonuses.armor, 0);
  c.applySalvageUpgrade('avoid');
  c.attachPlayerVehicle(null, 0, 'upgraded', 'remaster');
  assert.equal(c.player.salvage, 2); assert.equal(c.player.salvageBonuses.armor, 1);
  assert.equal(c.player.salvageBonuses.avoid, 0); assert.equal(c.player.maxHp, expected);
});
test('progress survives a fresh session including Quest completion and best time', () => {
  const disk = storage(); const store = new VehicleProgressStore(disk); const c = player(store);
  c.applySalvageUpgrade('armor'); c.applyHotrodEvolution();
  store.completeQuest(0, 80); store.completeQuest(0, 100); store.completeQuest(0, 60);
  store.completeQuest(0, NaN); store.completeQuest(0, -1);
  const fresh = player(new VehicleProgressStore(disk));
  assert.equal(fresh.player.salvageBonuses.armor, 1); assert.equal(fresh.player.hotrodUnlocked, true);
  assert.equal(fresh.progressStore.load(0).bestQuestSeconds, 60);
  assert.equal(fresh.progressStore.load(0).questCompleted, true);
});
test('invalid/corrupt/unavailable storage does not break play or allow invalid upgrade levels', () => {
  const corrupt = new VehicleProgressStore({ getItem: () => '{oops', setItem() { throw Error('full'); } });
  corrupt.save(0, { bonuses: { armor: 999, speed: -5 }, salvage: -2 });
  assert.equal(corrupt.load(0).bonuses.armor, 5); assert.equal(corrupt.load(0).bonuses.speed, 0);
  assert.equal(corrupt.load(0).salvage, 0);
  const blocked = new VehicleProgressStore({ getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } });
  assert.doesNotThrow(() => blocked.completeQuest(0, 10));
});
test('Coyotes objective remains complete after a previously destroyed station is rebuilt', () => {
  const c = Object.create(ArenaCombatSystem.prototype);
  Object.assign(c, {
    player: { hp: 100, deadTimer: 0, score: 0 }, enemies: Array.from({ length: 4 }, () => ({})),
    getPlayerVehicleIndex: () => 6, getArenaMeta: () => meta, getPlayerCar: () => ({ x: 0, y: 0, z: 0 }),
    sampleHeight: () => 0, resetPlayerLoadout() {}, combatGroup: new THREE.Group(), questItemTemplates: {},
    onPopup() {}, onKillFeed() {}, events: { destructibles: [
      { kind: 'ServiceStation', node_name: 'one', destroyed: true },
      { kind: 'ServiceStation', node_name: 'two', destroyed: false },
    ], policeUnits: [] },
  });
  c.questSystem = new ArenaQuestSystem(c); c.setGameMode('quest');
  c.quest.collected = c.quest.required; c.quest.items.forEach((i) => { i.collected = true; });
  c.updateQuest(0.01, 0, meta);
  c.events.destructibles[0].destroyed = false;
  c.events.destructibles[1].destroyed = true;
  c.updateQuest(0.01, 0, meta);
  assert.equal(c.quest.stationsDestroyed, 2); assert.equal(c.quest.completed, false);
  c.quest.enemiesDefeated = 4; c.updateQuest(0.01, 0, meta);
  assert.equal(c.quest.completed, true);
  c.setGameMode('quest'); assert.equal(c.quest.stationsDestroyed, 0);
});
test('mission landmarks do not respawn during Quest but FFA retains rebuilding', () => {
  const combat = { arenaGroup: new THREE.Group(), quest: { active: true }, getPlayerCar: () => ({x: 0,z: 0}), player: {}, enemies: [] };
  const events = new Route66EventsSystem(combat);
  events._updateGiantAnt = () => {}; events._updateRollingDonuts = () => {}; events._updatePoliceAndSpeedTraps = () => {};
  const landmark = { kind: 'ServiceStation', destroyed: true, respawnTimer: 0.1, hp: 220, node: new THREE.Group() };
  landmark.node.visible = false; events.destructibles = [landmark];
  events.update(100, 100, meta, 'remaster'); assert.equal(landmark.destroyed, true);
  combat.quest.active = false;
  events.update(1, 101, meta, 'remaster'); assert.equal(landmark.destroyed, false);
  assert.equal(landmark.node.visible, true);
});
