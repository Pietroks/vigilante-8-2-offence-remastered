import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const base = new URL('../public/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('assets/vehicles/manifest.json', base)));
function glb(path) {
  const bytes = readFileSync(new URL(path, base));
  const length = bytes.readUInt32LE(12), doc = JSON.parse(bytes.subarray(20, 20 + length));
  return { doc, binary: bytes.subarray(28 + length) };
}
function accessor(asset, index) {
  const a = asset.doc.accessors[index], v = asset.doc.bufferViews[a.bufferView];
  const offset = (v.byteOffset || 0) + (a.byteOffset || 0);
  const count = a.count * ({ SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type]);
  const read = a.componentType === 5126 ? 'readFloatLE' : a.componentType === 5123 ? 'readUInt16LE' : 'readUInt32LE';
  const size = a.componentType === 5123 ? 2 : 4;
  return Array.from({ length: count }, (_, i) => asset.binary[read](offset + i * size));
}

test('Livingston has genuinely new indexed geometry within its browser budget', () => {
  for (const variant of ['stock', 'upgraded']) {
    const info = manifest.vehicles[4].variants[variant].hd, asset = glb(info.file);
    assert.equal(info.geometry_source, 'authored');
    assert.ok(info.total_tris > 20000 && info.total_tris <= 70000);
    assert.ok(info.primitive_count <= 48);
    let triangles = 0;
    for (const mesh of asset.doc.meshes) for (const primitive of mesh.primitives) {
      assert.notEqual(primitive.indices, undefined);
      const indices = accessor(asset, primitive.indices), positions = accessor(asset, primitive.attributes.POSITION);
      const normals = accessor(asset, primitive.attributes.NORMAL);
      assert.ok(positions.every(Number.isFinite)); assert.ok(normals.every(Number.isFinite));
      assert.ok(indices.every(i => i >= 0 && i < positions.length / 3));
      triangles += indices.length / 3;
    }
    assert.equal(triangles, info.total_tris);
  }
});

test('longer chassis keeps the front axle and moves the complete rear tandem back', () => {
  for (const variant of ['stock', 'upgraded']) {
    const entry = manifest.vehicles[4].variants[variant];
    const current = glb(entry.hd.file).doc.nodes.filter(n => n.name?.startsWith('wheel_'));
    const original = glb(entry.ps1.file).doc.nodes.filter(n => n.name?.startsWith('wheel_'));
    assert.equal(current.length, 6);
    for (let i = 0; i < current.length; i++) {
      assert.equal(current[i].name, original[i].name);
      const expected = [...original[i].translation];
      if (!current[i].name.startsWith('wheel_f')) expected[2] -= entry.hd.rear_extension;
      assert.deepEqual(current[i].translation, expected);
    }
    assert.ok(entry.hd.rear_extension >= 1.3);
    assert.equal(current.filter(n => n.name.startsWith('wheel_f')).length, 2);
  }
});

test('authored hood normals face upward, so the curved shell remains visible', () => {
  const entry = manifest.vehicles[4].variants.stock.hd, asset = glb(entry.file);
  let count = 0, positive = 0;
  const chassis = asset.doc.nodes.find(n => n.name === 'chassis');
  for (const p of asset.doc.meshes[chassis.mesh].primitives) {
    if (asset.doc.materials[p.material].name !== 'Livingston_gold') continue;
    const pos = accessor(asset, p.attributes.POSITION), normals = accessor(asset, p.attributes.NORMAL);
    for (let i = 0; i < pos.length; i += 3) {
      if (Math.abs(pos[i]) < 0.3 && pos[i + 1] > 2.44 && pos[i + 2] > 2 && pos[i + 2] < 2.8) {
        count++; if (normals[i + 1] > 0.8) positive++;
      }
    }
  }
  assert.ok(count > 10); assert.equal(positive, count);
});

test('HD weapon anchors match exported markers on the new roof, hood and frame', () => {
  for (const variant of ['stock', 'upgraded']) {
    const vehicle = manifest.vehicles[4], asset = glb(vehicle.variants[variant].hd.file);
    for (const [name, xyz] of Object.entries(vehicle.hardpoints[variant].hd)) {
      const marker = asset.doc.nodes.find(n => n.name === `hardpoint_${name}`);
      assert.deepEqual(marker.translation, xyz); assert.ok(xyz.every(Number.isFinite));
      assert.ok(xyz[1] > 0 && xyz[1] < 5);
    }
  }
});

test('contact shading is baked into bounded vertex colors and leaves glass neutral', () => {
  const asset = glb(manifest.vehicles[4].variants.stock.hd.file);
  let darkest = 1;
  for (const mesh of asset.doc.meshes) for (const p of mesh.primitives) {
    const colors = accessor(asset, p.attributes.COLOR_0);
    assert.ok(colors.every(v => v >= 0.53 && v <= 1));
    if (asset.doc.materials[p.material].name === 'Livingston_glass') assert.ok(colors.every(v => v === 1));
    for (const value of colors) darkest = Math.min(darkest, value);
  }
  assert.ok(darkest < 0.9);
});
