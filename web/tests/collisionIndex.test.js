import test from 'node:test';
import assert from 'node:assert/strict';
import { pointHitsArenaColliders, sampleDrivableDeckHeight } from '../src/arenaCollision.js';

function box(cx, cz, name) {
  return { cx, cz, br: 3, hx: 2, hz: 2, minY: 0, maxY: 4,
    m00: 1, m02: 0, m20: 0, m22: 1, propNode: name };
}
test('spatial queries cover cell borders, negative coordinates and wide projectile padding', () => {
  const meta = { col_boxes: [box(-33, 31, 'wall')], col_convex: [] };
  assert.equal(pointHitsArenaColliders(-32, 2, 32, meta).propNode, 'wall');
  assert.equal(pointHitsArenaColliders(-27, 2, 32, meta, null, 8).propNode, 'wall');
  assert.equal(pointHitsArenaColliders(-27, 2, 32, meta).hit, false);
  assert.equal(pointHitsArenaColliders(-32, 10, 32, meta).hit, false);
});
test('cached candidates retain collision order and check current destruction state', () => {
  const meta = { col_boxes: [box(32, 32, 'first'), box(32, 32, 'second')], col_convex: [] };
  assert.equal(pointHitsArenaColliders(32, 2, 32, meta).propNode, 'first');
  assert.equal(pointHitsArenaColliders(32, 2, 32, meta, new Set(['first'])).propNode, 'second');
  assert.equal(pointHitsArenaColliders(32, 2, 32, meta, new Set(['first', 'second'])).hit, false);
  assert.equal(pointHitsArenaColliders(32, 2, 32, meta).propNode, 'first');
});
test('deck cache preserves height and disables a destroyed platform immediately', () => {
  const deck = { ...box(0, 0, 'deck'), drivableDeck: true };
  const meta = { col_boxes: [deck, box(99, 99, 'ordinary')] };
  assert.equal(sampleDrivableDeckHeight(0, 0, 4, meta), 4);
  assert.equal(sampleDrivableDeckHeight(0, 0, 4, meta, new Set(['deck'])), -Infinity);
  assert.equal(sampleDrivableDeckHeight(0, 0, -5, meta), -Infinity);
});
