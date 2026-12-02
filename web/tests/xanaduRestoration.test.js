import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const base = new URL('../public/', import.meta.url);
const vehicle = JSON.parse(readFileSync(new URL('assets/vehicles/manifest.json', base))).vehicles[5];
function glb(path) {
  const bytes = readFileSync(new URL(path, base));
  const length = bytes.readUInt32LE(12);
  return { doc: JSON.parse(bytes.subarray(20, 20 + length)), binary: bytes.subarray(28 + length) };
}
function attribute(asset, index) {
  const a = asset.doc.accessors[index], view = asset.doc.bufferViews[a.bufferView];
  const size = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[a.componentType];
  const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
  const offset = (view.byteOffset || 0) + (a.byteOffset || 0);
  return asset.binary.subarray(offset, offset + a.count * width * size);
}

test('Xanadu restoration preserves all native geometry, normals, UVs and vertex colors in both variants', () => {
  for (const variant of ['stock', 'upgraded']) {
    const entry = vehicle.variants[variant], native = glb(entry.ps1.file), hd = glb(entry.hd.file);
    assert.equal(entry.hd.geometry_source, 'native_preserved');
    assert.equal(entry.hd.total_tris, entry.ps1.total_tris);
    assert.deepEqual(entry.hd.dimensions, entry.ps1.dimensions);
    assert.deepEqual(hd.doc.nodes, native.doc.nodes);
    assert.equal(hd.doc.meshes.length, native.doc.meshes.length);
    for (let i = 0; i < native.doc.meshes.length; i++) {
      const original = native.doc.meshes[i].primitives, current = hd.doc.meshes[i].primitives;
      assert.equal(current.length, original.length);
      for (let j = 0; j < original.length; j++) for (const key of Object.keys(original[j].attributes)) {
        assert.deepEqual(attribute(hd, current[j].attributes[key]), attribute(native, original[j].attributes[key]), `${variant}: mesh ${i} ${key}`);
      }
    }
  }
});

test('Xanadu normal and Hotrod keep different bodies and their original four wheel pivots and weapon mounts', () => {
  const chassis = [];
  for (const variant of ['stock', 'upgraded']) {
    const entry = vehicle.variants[variant], hd = glb(entry.hd.file);
    const wheels = hd.doc.nodes.filter(n => n.name.startsWith('wheel_'));
    assert.equal(wheels.length, 4);
    assert.deepEqual(entry.hd.wheel_anchors, wheels.map(n => ({ name: n.name, position: n.translation })));
    assert.deepEqual(vehicle.hardpoints[variant].hd, vehicle.hardpoints[variant].ps1);
    const node = hd.doc.nodes.find(n => n.name === 'chassis');
    chassis.push(attribute(hd, hd.doc.meshes[node.mesh].primitives[0].attributes.POSITION));
  }
  assert.notDeepEqual(chassis[0], chassis[1]);
});

test('Xanadu processes all 37 textures, uses 27 native higher resolution matches and eight refined maps', () => {
  assert.equal(vehicle.textures_count, 37);
  assert.equal(vehicle.native_hd_matched, 27);
  assert.equal(vehicle.ai_overrides_count, 8);
  for (const variant of ['stock', 'upgraded']) {
    const entry = vehicle.variants[variant];
    assert.equal(entry.hd.source_textures_processed, 37);
    for (const material of glb(entry.hd.file).doc.materials) {
      if (!material.pbrMetallicRoughness?.baseColorTexture || material.extras?.ps1Blend === 'additive') continue;
      assert.ok(material.normalTexture);
      assert.ok(material.pbrMetallicRoughness.metallicRoughnessTexture);
    }
  }
});
