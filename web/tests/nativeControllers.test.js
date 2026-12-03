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
  const keys = [
    'rift_blade', 'hard_time', 'hard_time_burst',
    'mega_seg', 'mega_tip', 'mega_emitter',
    'chain_bolt', 'chain_flare', 'chain_aura',
    'star_sat', 'star_reticle', 'star_lock', 'star_beam', 'star_scorch',
    'hades_ring', 'hades_orb', 'hades_portal',
    'tribal_eagle', 'tribal_glide', 'tribal_trail', 'tribal_debris_a', 'tribal_debris_b', 'tribal_tornado',
    'tow_hook', 'tow_link', 'lemming_missile',
  ];
  for (const key of keys) for (const variant of ['stock', 'upgraded']) {
    for (const quality of ['ps1', 'hd']) assert.ok(manifest.projectiles[`${key}_${variant}`]?.[quality], `missing ${key}_${variant} ${quality}`);
  }
  for (const quality of ['ps1', 'hd']) assert.ok(manifest.projectiles.smog_cloud?.[quality], `missing smog_cloud ${quality}`);
});

test('Mega Collider extends 15 segments, damps firing car, hits once per segment and cleans up', () => {
  const f = fixture();
  f.owner.vz = 20; f.victim.z = 12;
  assert.equal(f.start('laser'), true);
  assert.equal(f.system.busy(f.owner), true);
  assert.equal(f.start('laser'), false);
  f.advance(0.25);
  assert.ok(f.owner.vz < 2, 'firing car velocity should damp rapidly');
  assert.ok(f.system.active[0].revealedCount > 0 && f.system.active[0].revealedCount < 15);
  f.advance(0.4);
  assert.equal(f.system.active[0].revealedCount, 15);
  assert.equal(f.system.active[0].phase, 'holding');
  const hitsOnVictim = f.damage.filter(d => d.v === f.victim).length;
  assert.ok(hitsOnVictim >= 1, 'beam segments should hit victim in front');
  assert.ok(f.victim.vy > 0, 'segment contact should lift victim');
  // Holding stationary should not re-hit already-spent segments
  f.advance(0.5);
  assert.equal(f.damage.filter(d => d.v === f.victim).length, hitsOnVictim);
  f.advance(1.5);
  assert.equal(f.system.active.length, 0);
  assert.equal(f.system.busy(f.owner), false);
  assert.equal(f.removed.filter(Boolean).length, 17); // 15 segments + emitter + tip
});

test('Chain Lightning hops across unshielded rivals, snaps when stretched and clears flags on cleanup', () => {
  const f = fixture();
  const second = f.car(22);
  const shielded = f.car(10); shielded.shield = 25;
  f.actors.push(second, shielded);
  const system = new NativeSpecialControllers({
    actors: () => f.actors, projectiles: () => f.projectiles,
    alive: c => c.alive, visual: c => c.visual, height: () => 0, blocked: () => false,
    hasShield: c => Boolean(c.shield > 0.5),
    damage: (v, amount) => f.damage.push({ v, amount }),
    model: key => { f.models.push(key); return new THREE.Group(); }, remove: m => f.removed.push(m),
    place: () => {},
  });
  assert.equal(system.start('lightning', f.owner, f.owner, f.distant, 'stock', 1), true);
  assert.equal(system.active[0].links.length, 3); // victim(5) -> second(22) -> distant(40); shielded skipped
  assert.equal(shielded._electrocutedBy, undefined);
  assert.ok(f.victim._electrocutedBy && second._electrocutedBy && f.distant._electrocutedBy);
  // Stretch primary beyond max link range -> entire chain snaps cleanly
  f.victim.z = 90;
  for (let i = 0; i < 6; i++) system.update(1 / 60);
  assert.equal(system.active[0].links.length, 0);
  assert.equal(f.victim._electrocutedBy, undefined);
  assert.equal(second._electrocutedBy, undefined);
  assert.equal(f.distant._electrocutedBy, undefined);
  // Cleanup on clear removes remaining flare/wild meshes
  system.clear();
  assert.equal(system.active.length, 0);
});

test('Star Power approaches target, locks with reticle, burns in column and returns cleanly', () => {
  const f = fixture();
  f.distant.z = 26;
  assert.equal(f.start('disruptor'), true);
  assert.equal(f.system.active[0].phase, 'approach');
  f.advance(0.8);
  assert.ok(['lock', 'charge', 'beam'].includes(f.system.active[0].phase));
  f.advance(2.2);
  assert.equal(f.system.active[0].phase, 'beam');
  assert.ok(f.damage.some(d => d.v === f.distant), 'orbital beam should damage target in column');
  f.advance(4.0);
  assert.equal(f.system.active.length, 0);
  assert.equal(f.system.busy(f.owner), false);
});

test('Hades Gate rejects airborne cast, teleports underground, erupts hazard and restores visibility on clear', () => {
  const f = fixture();
  f.owner.grounded = false;
  const sysAir = new NativeSpecialControllers({
    actors: () => f.actors, projectiles: () => [], alive: c => c.alive, visual: c => c.visual,
    height: () => 0, blocked: () => false, isGrounded: c => c.grounded !== false,
    arenaBounds: () => ({ minX: -100, maxX: 100, minZ: -100, maxZ: 100 }),
    damage: (v, amount) => f.damage.push({ v, amount }),
    model: () => new THREE.Group(), remove: m => f.removed.push(m), place: () => {},
  });
  assert.equal(sysAir.start('railgun', f.owner, f.owner, f.distant, 'stock', 1), false);

  f.owner.grounded = true;
  assert.equal(sysAir.start('railgun', f.owner, f.owner, f.distant, 'stock', 1), true);
  assert.ok(f.owner.nativeControl);
  // Opening (2.22s) + dive (0.5s) -> underground hides visual and teleports to distant (z=40)
  for (let i = 0; i < 190; i++) sysAir.update(1 / 60);
  assert.equal(sysAir.active[0].phase, 'underground');
  assert.equal(f.owner.visual.visible, false);
  assert.equal(f.owner.z, 40);

  // Interrupting while underground MUST restore visibility and release lock
  sysAir.clear();
  assert.equal(f.owner.visual.visible, true);
  assert.equal(f.owner.nativeControl, undefined);

  // Full sequence: erupts, blasts distant rival, releases Goliath while hazard continues, then finishes
  assert.equal(sysAir.start('railgun', f.owner, f.owner, f.distant, 'stock', 1), true);
  for (let i = 0; i < 360; i++) sysAir.update(1 / 60);
  assert.equal(f.owner.visual.visible, true);
  assert.equal(f.owner.nativeControl, undefined);
  assert.equal(sysAir.busy(f.owner), false);
  assert.equal(sysAir.active[0].phase, 'hazard');
  assert.ok(f.damage.some(d => d.v === f.distant), 'eruption hazard should damage target');
  assert.ok(f.distant.vy > 10, 'eruption hazard should launch target skyward');
  for (let i = 0; i < 320; i++) sysAir.update(1 / 60);
  assert.equal(sysAir.active.length, 0);
});

test('Tribal Magic eagle dives to summon a chasing tornado that lifts, spins and dissipates cleanly', () => {
  const f = fixture();
  f.distant.z = 24;
  assert.equal(f.start('tomahawk'), true);
  assert.equal(f.system.active[0].phase, 'hunt');
  assert.equal(f.system.busy(f.owner), true);
  // Advance through hunt + dive -> tornado spawns and releases owner busy gate
  f.advance(1.6);
  assert.equal(f.system.active[0].phase, 'tornado');
  assert.equal(f.system.busy(f.owner), false);
  f.advance(1.0);
  assert.ok(f.damage.some(d => d.v === f.distant), 'tornado should damage target on contact');
  assert.ok(f.distant.vy >= 17, 'tornado should launch victim upward');
  assert.ok(Math.abs(f.distant.impactYawRate) > 0, 'tornado should spin victim');
  // Advance past 330-tick lifetime + 30-tick shrink -> clean removal
  f.advance(5.5);
  assert.equal(f.system.active.length, 0);
});

test('Hades Gate underground phase ignores incoming damage and airborne cast shows ground popup', () => {
  const combat = Object.create(ArenaCombatSystem.prototype);
  const popups = [];
  const pc = { x: 0, y: 0, z: 0, yaw: 0, grounded: false, nativeControl: { state: { phase: 'underground' } } };
  const enemy = { alive: true, hp: 100, shield: 0, nativeControl: { state: { phase: 'underground' } } };
  Object.assign(combat, {
    questSystem: { state: { active: false } },
    player: { deadTimer: 0, fireCd: 0, specialAmmo: 2, activeSlot: 3, hp: 100, maxHp: 100, shield: 0, shake: 0, doubleTimer: 0, slots: [] },
    getPlayerCar: () => pc,
    getPlayerSpecialInfo: () => ({ name: 'Hades Gate', style: 'railgun', color: '#ff3838' }),
    onPopup: (msg) => popups.push(msg),
  });
  combat.damagePlayer(40, 10, 10);
  combat._applyDamageToEnemy(enemy, 40, 10, 10, 'player', 'cannon');
  assert.equal(combat.player.hp, 100);
  assert.equal(enemy.hp, 100);

  delete pc.nativeControl;
  combat.firePlayerWeapon(true);
  assert.equal(combat.player.specialAmmo, 2);
  assert.equal(popups[0], 'HADES GATE EXIGE ESTAR NO CHÃO!');
});

test('Tow Twister controller requires in-range target, yanks, flings with damage and cleans up', () => {
  const f = fixture();
  assert.equal(f.system.start('hook', f.owner, f.owner, null, 'stock', 1), false);
  f.distant.z = 90;
  assert.equal(f.system.start('hook', f.owner, f.owner, f.distant, 'stock', 1), false);
  f.distant.z = 30;
  assert.equal(f.system.start('hook', f.owner, f.owner, f.distant, 'stock', 1), true);
  f.advance(0.3);
  assert.ok(f.distant.vz < 10, 'hook should pull target toward tow truck');
  f.advance(0.6);
  assert.equal(f.system.active.length, 0);
  assert.ok(f.damage.some(d => d.v === f.distant), 'hook fling should damage target');
  assert.ok(f.distant.vy >= 18, 'hook fling should launch target skyward');
});

test('passive orbiting companions build for #15/#16/#17 and hide while special is active', () => {
  const combat = Object.create(ArenaCombatSystem.prototype);
  combat.projectileTemplates = {
    star_sat_stock: new THREE.Group(),
    hades_orb_stock: new THREE.Group(),
    tribal_eagle_stock: new THREE.Group(),
  };
  const car = { x: 0, y: 0, z: 0 };
  const sat = combat._buildCompanionRig(15, 'stock');
  const orbs = combat._buildCompanionRig(16, 'stock');
  const eagle = combat._buildCompanionRig(17, 'stock');
  assert.equal(sat.kind, 'star_sat');
  assert.equal(orbs.items.length, 3);
  assert.equal(eagle.kind, 'tribal_eagle');
  combat.nativeControllers = { busy: () => false };
  combat._updateCompanionRig(orbs, car, 2, 1.0);
  assert.deepEqual(orbs.items.map(i => i.visible), [true, true, false]);
  combat.nativeControllers = { busy: () => true };
  combat._updateCompanionRig(sat, car, 1, 1.0);
  combat._updateCompanionRig(eagle, car, 1, 1.0);
  assert.equal(sat.group.visible, false);
  assert.equal(eagle.group.visible, false);
});

test('getHudStatus reports active player special progress and incoming rival special threats', () => {
  const f = fixture();
  assert.deepEqual(f.system.getHudStatus(f.owner), { playerActive: null, incomingThreat: null });

  // Player activates Mega Collider -> playerActive reported, no incomingThreat from own special
  f.start('laser');
  f.advance(0.3);
  const st1 = f.system.getHudStatus(f.owner);
  assert.ok(st1.playerActive);
  assert.equal(st1.playerActive.style, 'laser');
  assert.ok(st1.playerActive.progress > 0 && st1.playerActive.progress < 1);
  assert.equal(st1.incomingThreat, null);

  // Rival targets player with Star Power -> incomingThreat alert triggers
  f.system.start('disruptor', f.distant, f.distant, f.owner, 'stock', 1);
  const st2 = f.system.getHudStatus(f.owner);
  assert.equal(st2.incomingThreat?.kind, 'star_power');
  assert.equal(st2.incomingThreat?.urgent, false);

  // Rival activates Hades Gate targeting player -> escalates to urgent underground threat
  f.system.clear();
  f.distant.grounded = true;
  f.system.start('railgun', f.distant, f.distant, f.owner, 'stock', 1);
  f.advance(2.9);
  const st3 = f.system.getHudStatus(f.owner);
  assert.equal(st3.incomingThreat?.kind, 'hades_gate');
  assert.equal(st3.incomingThreat?.urgent, true);
});

test('arena cleanup keeps cached native GLB geometry and materials reusable', () => {
  const combat = Object.create(ArenaCombatSystem.prototype), mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  mesh.geometry.dispose = mesh.material.dispose = () => { throw new Error('Shared resource disposed'); };
  Object.assign(combat, { activeSpecialFX: [{ mesh, sharedAsset: true }], combatGroup: new THREE.Group(),
    projectiles: [], mines: [], beams: [], flipbooks: [], particles: [], debris: [], shockwaves: [], mortarMarker: {}, clearQuestItems() {} });
  combat.clearDynamicEntities();
  assert.equal(combat.activeSpecialFX.length, 0);
});
