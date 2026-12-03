import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseAIRoster, planRoadWaypoint, assistAIDriving, getAIDriverProfile } from '../src/aiDriving.js';
import { ArenaCombatSystem, DEFAULT_RIVAL_COUNT, MIN_RIVAL_COUNT, MAX_RIVAL_COUNT } from '../src/arenaCombat.js';
import { readFileSync } from 'node:fs';
import { getNormalizedVehicleStats } from '../src/vehicleStats.js';
import { getHandlingProfile } from '../src/vehicleHandling.js';
const stats = getNormalizedVehicleStats(), profile = getHandlingProfile(stats), driver = getAIDriverProfile(stats);
const car = { x: 0, z: 0, yaw: 0, vx: 0, vz: 30 };

test('weighted road search chooses distance instead of the fewest junctions', () => {
  const graph = { nodes: [{ x: 0, z: 0 }, { x: 15, z: 100 }, { x: 10, z: 0 }, { x: 20, z: 0 }, { x: 30, z: 0 }],
    adj: [[1, 2], [0, 4], [0, 3], [2, 4], [1, 3]] };
  const route = planRoadWaypoint(0, 0, 30, 0, graph);
  assert.equal(route.nodeIndex, 2); assert.equal(route.routeCost, 30);
  const blocked = planRoadWaypoint(0, 0, 30, 0, graph, { blockedEdges: new Set(['0:2']) });
  assert.equal(blocked.nodeIndex, 1);
});

test('road search avoids unscalable grades and reports disconnected graphs', () => {
  const graph = { nodes: [{ x: 0, z: 0, y: 0 }, { x: 10, z: 0, y: 20 }, { x: 20, z: 0, y: 0 }], adj: [[1], [0, 2], [1]] };
  assert.equal(planRoadWaypoint(0, 0, 20, 0, graph), null);
  assert.equal(planRoadWaypoint(0, 0, 20, 0, { nodes: graph.nodes, adj: [[], [], []] }), null);
});

test('a nearby upcoming corner causes earlier braking than a distant one', () => {
  const near = assistAIDriving({ ...car }, profile, driver, 0, 35, 1 / 60,
    { waypoint: { x: 0, z: 10, next: { x: 30, z: 10 } } });
  const far = assistAIDriving({ ...car }, profile, driver, 0, 35, 1 / 60,
    { waypoint: { x: 0, z: 100, next: { x: 30, z: 100 } } });
  assert.ok(near.speed < far.speed && near.speed < 20);
});

test('an approaching obstacle limits speed by braking distance, not a fixed speed cap', () => {
  const near = assistAIDriving({ ...car }, profile, driver, 0, 35, 1 / 60, { obstacleDistance: 5 });
  const far = assistAIDriving({ ...car }, profile, driver, 0, 35, 1 / 60, { obstacleDistance: 30 });
  assert.ok(near.speed < far.speed);
  const downhill = assistAIDriving({ ...car }, profile, driver, 0, 35, 1 / 60, { obstacleDistance: 20, forwardGrade: -0.3 });
  assert.ok(downhill.brakeLimit < near.brakeLimit);
});

test('slide recovery reduces power and countersteers in mirrored directions', () => {
  const left = assistAIDriving({ ...car, vx: 15 }, profile, driver, 0, 35, 1 / 60);
  const right = assistAIDriving({ ...car, vx: -15 }, profile, driver, 0, 35, 1 / 60);
  assert.ok(left.recovering && right.recovering);
  assert.ok(left.accelerationScale < 1 && left.speed < 30);
  assert.ok(left.steer > 0 && right.steer < 0);
  assert.equal(left.steer, -right.steer);
  const reverse = assistAIDriving({ ...car, vz: -8 }, profile, driver, 0.4, -10, 1 / 60);
  assert.ok(reverse.speed < 0 && !reverse.recovering && reverse.steer < 0);
});

test('tactical preferences distinguish close grappling and ranged weapons without modifying native stats', () => {
  const tow = getAIDriverProfile(stats, { style: 'hook' }), laser = getAIDriverProfile(stats, { style: 'laser' });
  assert.ok(tow.preferredRange < laser.preferredRange);
  assert.ok(tow.ramChance > laser.ramChance);
});

test('FFA rotates through all opponents without duplicates or selecting the player', () => {
  const { vehicles } = JSON.parse(readFileSync(new URL('../public/assets/vehicles/manifest.json', import.meta.url)));
  const seen = new Set(); let seed = 42;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 200; i++) {
    const roster = chooseAIRoster(vehicles, 0, 4, random);
    assert.equal(new Set(roster).size, 4); assert.ok(!roster.includes(0));
    assert.ok(roster.some(index => vehicles[index].raw_stats.mass >= 12000));
    roster.forEach(index => seen.add(index));
  }
  assert.equal(seen.size, 17);
});

test('authentic PS1 rival count defaults to 5, clamps to 1..5 and fills 5 distinct rivals', () => {
  assert.equal(DEFAULT_RIVAL_COUNT, 5);
  assert.equal(MIN_RIVAL_COUNT, 1);
  assert.equal(MAX_RIVAL_COUNT, 5);
  const combat = Object.create(ArenaCombatSystem.prototype);
  combat.rivalCount = DEFAULT_RIVAL_COUNT;
  assert.equal(combat.setRivalCount(0), 1);
  assert.equal(combat.setRivalCount(99), 5);
  assert.equal(combat.setRivalCount(3), 3);
  const vehicles = Array.from({ length: 18 }, (_, i) => ({ raw_stats: { mass: 8000 + i * 500, avoidance: 100 + i * 5 } }));
  const roster = chooseAIRoster(vehicles, 4, DEFAULT_RIVAL_COUNT, () => 0.4);
  assert.equal(roster.length, 5);
  assert.equal(new Set(roster).size, 5);
  assert.ok(!roster.includes(4));
});
