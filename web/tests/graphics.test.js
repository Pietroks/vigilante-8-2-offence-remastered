import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ArenaPropBatch } from '../src/arenaPropBatch.js';
import { AdaptiveResolution, getRenderPixelRatio, getQualitySettings } from '../src/graphicsQuality.js';
import { PerformanceMonitor } from '../src/performanceMonitor.js';
import { NextGenVfxSystem } from '../src/arenaVfxNextGen.js';

test('balanced resolution respects the pixel budget on high-DPI 4K screens', () => {
  const ratio = getRenderPixelRatio('balanced', 3840, 2160, 2);
  assert.ok(3840 * 2160 * ratio * ratio <= 2073600 + 1);
  assert.equal(getQualitySettings('invalid'), getQualitySettings('balanced'));
  assert.ok(getQualitySettings('balanced').shadows);
  assert.ok(getQualitySettings('balanced').bloom);
});
test('adaptive resolution ignores warmup/stalls, lowers gradually and has a bounded floor', () => {
  const a = new AdaptiveResolution();
  for (let i = 0; i < 60; i++) a.sample(1 / 30);
  assert.equal(a.scale, 1);
  for (let i = 0; i < 900; i++) a.sample(1 / 20);
  assert.equal(a.scale, 0.9);
  a.sample(60); assert.equal(a.scale, 0.9);
  for (let i = 0; i < 2000; i++) a.sample(1 / 60);
  assert.ok(a.scale > 0.9 && a.scale <= 1);
  a.reset(); assert.equal(a.scale, 1);
});
test('balanced quality preserves clarity at 30 FPS instead of chasing 60 FPS', () => {
  const a = new AdaptiveResolution();
  for (let i = 0; i < 1200; i++) a.sample(1 / 30);
  assert.equal(a.scale, 1);
  assert.equal(getRenderPixelRatio('balanced', 1280, 720, 2, 1), 1);
  assert.equal(getRenderPixelRatio('balanced', 1280, 720, 1, 0.1), 0.9);
});
test('fixed quality presets ignore adaptive scale', () => {
  for (const q of ['ultra', 'high', 'medium', 'low']) {
    assert.equal(getRenderPixelRatio(q, 1280, 720, 1, 0.72), getRenderPixelRatio(q, 1280, 720, 1, 1));
  }
});
test('performance report retains long frame stalls in averages and percentiles', () => {
  const m = new PerformanceMonitor(4);
  m.record(0.016, 4, 100, 1000); m.record(0.016, 4, 100, 1000); m.record(0.5, 40, 100, 1000);
  assert.equal(m.summary().p95Ms, 500);
  assert.equal(m.summary().fps, 6);
});
test('prop instancing follows parent destruction, respawn and motion without changing source state', () => {
  const parent = new THREE.Group(), source = new THREE.Group(); parent.add(source);
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  const nodes = [], buildings = [];
  for (let i = 0; i < 3; i++) {
    const building = new THREE.Group(); building.position.x = i * 10; source.add(building);
    const mesh = new THREE.Mesh(geometry, material); mesh.castShadow = true; building.add(mesh);
    nodes.push(mesh); buildings.push(building);
  }
  const batch = new ArenaPropBatch(source, parent);
  assert.equal(batch.batches.length, 1); assert.equal(batch.batches[0].mesh.count, 3);
  buildings[1].visible = false; batch.update(); assert.equal(batch.batches[0].mesh.count, 2);
  buildings[1].visible = true; buildings[2].position.x = 25; batch.update();
  assert.equal(batch.batches[0].mesh.count, 3);
  const transform = new THREE.Matrix4(); batch.batches[0].mesh.getMatrixAt(2, transform);
  assert.equal(transform.elements[12], 25);
  assert.ok(nodes.every((mesh) => mesh.visible));
  batch.dispose(); assert.ok(nodes.every((mesh) => mesh.layers.mask === 1));
  assert.equal(parent.children.length, 1);
});
test('transparent props remain individual for correct sorting', () => {
  const parent = new THREE.Group(), source = new THREE.Group(); parent.add(source);
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5 });
  for (let i = 0; i < 4; i++) source.add(new THREE.Mesh(geometry, material));
  const batch = new ArenaPropBatch(source, parent);
  assert.equal(batch.batches.length, 0); batch.dispose();
});
test('budgeted VFX lights stay registered at zero intensity between explosions', () => {
  const vfx = Object.create(NextGenVfxSystem.prototype);
  Object.assign(vfx, { group: new THREE.Group(), lightPool: Array.from({ length: 3 }, () => ({light: new THREE.PointLight(), baseIntensity: 0})), lightCursor: 0 });
  vfx.setQuality(getQualitySettings('balanced'));
  assert.deepEqual(vfx.lightPool.map((s) => s.light.visible), [true, false, false]);
  vfx.flashLight(0, 1, 0); assert.equal(vfx.lightPool[0].light.visible, true);
  assert.equal(vfx.lightBudget, 1);
  vfx.setQuality(getQualitySettings('low'));
  vfx.flashLight(0, 1, 0); assert.ok(vfx.lightPool.every((s) => !s.light.visible));
});
