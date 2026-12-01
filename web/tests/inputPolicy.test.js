import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeVehicleIndex, readGameKey } from '../src/inputPolicy.js';

test('malformed vehicle URLs cannot produce fractional, infinite or missing roster entries', () => {
  for (const input of ['Infinity', '-Infinity', 'NaN', '', 'abc', undefined, NaN]) assert.equal(normalizeVehicleIndex(input, 18), 0);
  assert.equal(normalizeVehicleIndex('2.8', 18), 2);
  assert.equal(normalizeVehicleIndex(-1, 18), 17);
  assert.equal(normalizeVehicleIndex(18, 18), 0);
});

const key = (code, extra = {}) => ({ code, ...extra });
const field = { closest: (selector) => selector.includes('input') ? {} : null };
const button = { closest: (selector) => selector.includes('button') ? {} : null };

test('rear view remains a held C key while camera mode toggles only on I', () => {
  assert.deepEqual(readGameKey(key('KeyC')), { code: 'keyc', singlePress: true, toggleCamera: false });
  assert.equal(readGameKey(key('KeyI')).toggleCamera, true);
  const held = readGameKey(key('KeyC', { repeat: true }));
  assert.equal(held.code, 'keyc'); assert.equal(held.singlePress, false);
  assert.equal(readGameKey(key('KeyI', { repeat: true })).toggleCamera, false);
});

test('menu typing, browser shortcuts, composition and an open cinema do not control the car', () => {
  assert.equal(readGameKey(key('KeyW', { target: field })), null);
  assert.equal(readGameKey(key('KeyR', { ctrlKey: true })), null);
  assert.equal(readGameKey(key('KeyR', { metaKey: true })), null);
  assert.equal(readGameKey(key('KeyR', { altKey: true })), null);
  assert.equal(readGameKey(key('KeyR', { isComposing: true })), null);
  assert.equal(readGameKey(key('KeyR'), true), null);
});

test('Enter activates a focused button without firing, but driving works after clicking Enter Arena', () => {
  assert.equal(readGameKey(key('Enter', { target: button })), null);
  assert.equal(readGameKey(key('Space', { target: button })), null);
  assert.equal(readGameKey(key('Tab', { target: button })), null);
  assert.equal(readGameKey(key('KeyW', { target: button })).code, 'keyw');
  assert.equal(readGameKey(key('KeyF', { target: button })).code, 'keyf');
});
