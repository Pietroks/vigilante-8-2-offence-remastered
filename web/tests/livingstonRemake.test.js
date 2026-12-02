import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const base = new URL('../public/', import.meta.url);
const vehicle = JSON.parse(readFileSync(new URL('assets/vehicles/manifest.json', base))).vehicles[4];
function glb(path) {
  const bytes = readFileSync(new URL(path, base));
  const length = bytes.readUInt32LE(12), doc = JSON.parse(bytes.subarray(20, 20 + length));
  return { doc, binary: bytes.subarray(28 + length) };
}
function accessorBytes(asset, index) {
  const a = asset.doc.accessors[index], v = asset.doc.bufferViews[a.bufferView];
  const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
  const size = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[a.componentType];
  const offset = (v.byteOffset || 0) + (a.byteOffset || 0);
  return asset.binary.subarray(offset, offset + a.count * width * size);
}

test('both HD Livingston variants apply Wonderwagon-grade subdivision, 3-axle undercarriage and rounded 6-wheel geometry', () => {
  for (const variant of ['stock', 'upgraded']) {
    const entry = vehicle.variants[variant], native = glb(entry.ps1.file), hd = glb(entry.hd.file);
    assert.equal(entry.hd.geometry_source, 'hd_remaster_subdivided');
    assert.ok(entry.hd.total_tris > entry.ps1.total_tris * 4, `${variant} HD should subdivide body, undercarriage and 6 wheels`);
    assert.ok(entry.hd.wheel_tris > entry.ps1.wheel_tris * 4, `${variant} HD wheels should be smoothly subdivided`);
    assert.ok(Math.abs(entry.hd.dimensions.width - entry.ps1.dimensions.width) < 0.25);
    assert.ok(Math.abs(entry.hd.dimensions.height - entry.ps1.dimensions.height) < 0.25);
    assert.ok(Math.abs(entry.hd.dimensions.length - entry.ps1.dimensions.length) < 0.25);
    assert.equal(hd.doc.nodes.length, native.doc.nodes.length);
    for (let i = 0; i < native.doc.nodes.length; i++) {
      assert.equal(hd.doc.nodes[i].name, native.doc.nodes[i].name);
    }
  }
});

test('normal and Hotrod retain their own native cabins and all six wheel pivots', () => {
  const shapes = [];
  for (const variant of ['stock', 'upgraded']) {
    const entry = vehicle.variants[variant], hd = glb(entry.hd.file);
    const wheels = hd.doc.nodes.filter(n => n.name.startsWith('wheel_'));
    assert.equal(wheels.length, 6);
    assert.deepEqual(entry.hd.wheel_anchors, wheels.map(n => ({ name: n.name, position: n.translation })));
    const body = hd.doc.nodes.find(n => n.name === 'chassis');
    shapes.push(accessorBytes(hd, hd.doc.meshes[body.mesh].primitives[0].attributes.POSITION));
    assert.equal(entry.hd.rear_extension, undefined);
    assert.equal(entry.hd.cab_design, undefined);
  }
  assert.notDeepEqual(shapes[0], shapes[1]);
});

test('restoration processes all 35 source textures and exports PBR for each original surface', () => {
  assert.equal(vehicle.textures_count, 35);
  assert.equal(vehicle.native_hd_matched, 29);
  assert.equal(vehicle.ai_overrides_count, 8);
  for (const variant of ['stock', 'upgraded']) {
    const hd = glb(vehicle.variants[variant].hd.file);
    assert.equal(vehicle.variants[variant].hd.source_textures_processed, 35);
    for (const material of hd.doc.materials) {
      if (!material.pbrMetallicRoughness?.baseColorTexture) continue;
      assert.ok(material.normalTexture);
      assert.ok(material.pbrMetallicRoughness.metallicRoughnessTexture);
    }
  }
});

test('native restoration keeps the original weapon attachments and cannot regenerate the rejected body', () => {
  for (const variant of ['stock', 'upgraded']) {
    assert.deepEqual(vehicle.hardpoints[variant].hd, vehicle.hardpoints[variant].ps1);
  }
  const pipeline = readFileSync(new URL('../../tools/remaster_vehicles.py', import.meta.url), 'utf8');
  assert.equal(pipeline.includes('rebuild_livingston'), false);
  assert.equal(vehicle.visual_rebuild, undefined);
});
