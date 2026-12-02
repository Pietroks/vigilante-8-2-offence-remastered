import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

const base = new URL('../public/', import.meta.url);
const vehicle = JSON.parse(readFileSync(new URL('assets/vehicles/manifest.json', base))).vehicles[6];
function glb(path) {
  const bytes = readFileSync(new URL(path, base)), length = bytes.readUInt32LE(12);
  return { doc: JSON.parse(bytes.subarray(20, 20 + length)), binary: bytes.subarray(28 + length) };
}
function positions(asset, primitive) {
  const a = asset.doc.accessors[primitive.attributes.POSITION], v = asset.doc.bufferViews[a.bufferView];
  const offset = (a.byteOffset || 0) + (v.byteOffset || 0);
  return Array.from({ length: a.count * 3 }, (_, i) => asset.binary.readFloatLE(offset + i * 4));
}
function chassis(asset) {
  const node = asset.doc.nodes.find(n => n.name === 'chassis'), root = new THREE.Group();
  const vertices = [], triangles = [];
  for (const p of asset.doc.meshes[node.mesh].primitives) {
    const values = positions(asset, p), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(values, 3));
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.position.fromArray(node.translation); root.add(mesh);
    for (let i = 0; i < values.length; i += 3) vertices.push(new THREE.Vector3(...values.slice(i, i + 3)).add(mesh.position));
    const start = vertices.length - values.length / 3;
    for (let i = start; i < vertices.length; i += 3) triangles.push(new THREE.Triangle(vertices[i], vertices[i + 1], vertices[i + 2]));
  }
  root.updateMatrixWorld(true);
  return { root, vertices, triangles };
}

test('Palomino keeps its original hover configuration: no wheels and four attached jet emitters', () => {
  for (const variant of ['stock', 'upgraded']) {
    const entry = vehicle.variants[variant], asset = glb(entry.hd.file);
    assert.equal(entry.ps1.shared_wheels, 0); assert.equal(entry.hd.shared_wheels, 0);
    assert.equal(entry.hd.wheel_tris, 0); assert.equal(entry.hd.thrusters, 4);
    assert.equal(asset.doc.nodes.filter(n => n.name.startsWith('wheel_')).length, 0);
    const jets = asset.doc.nodes.filter(n => n.name.startsWith('thruster_'));
    assert.equal(jets.length, 4);
    assert.equal(new Set(jets.map(n => n.name)).size, 4);
    assert.equal(jets.filter(n => n.translation[0] > 0).length, 2);
    assert.equal(jets.filter(n => n.translation[2] > 0).length, 2);
    assert.ok(jets.every(n => n.translation.every(Number.isFinite)));
  }
});

test('front nozzle necks exist in the chassis mesh and overlap the original pod surfaces', () => {
  for (const variant of ['stock', 'upgraded']) {
    const entry = vehicle.variants[variant], asset = glb(entry.hd.file);
    const body = chassis(asset), mounts = entry.hd.thruster_mounts;
    assert.deepEqual(mounts?.map(m => m.name), ['thruster_cyan_0', 'thruster_cyan_1']);
    for (const mount of mounts) {
      const jet = asset.doc.nodes.find(n => n.name === mount.name);
      assert.ok(jet);
      const lower = new THREE.Vector3(...mount.lower), upper = new THREE.Vector3(...mount.upper);
      assert.ok(lower.z > 0, 'the front collars are the ones requiring necks');
      assert.ok(lower.distanceTo(new THREE.Vector3(...jet.translation)) < .2);
      assert.ok(upper.distanceTo(lower) < .48, 'short pod support rather than a tall exposed post');
      for (const point of [lower, upper]) {
        assert.ok(body.vertices.filter(v => v.distanceTo(point) < .11).length >= 6, `${variant}: solid neck at ${mount.name}`);
      }
      const contact = new THREE.Vector3(...mount.contact), closest = new THREE.Vector3();
      const distance = Math.min(...body.triangles.map(t => t.closestPointToPoint(contact, closest).distanceTo(contact)));
      assert.ok(distance < 1e-5, `${variant}: contact lies on an exported pod face`);
      assert.ok(upper.distanceTo(contact) < .04, 'neck penetrates the surface slightly to avoid a visible gap');
    }
    body.root.traverse(n => { n.geometry?.dispose(); n.material?.dispose(); });
  }
});

test('all 31 source textures are processed, and the Hotrod retains its five dome animation frames', () => {
  assert.equal(vehicle.textures_count, 31); assert.equal(vehicle.native_hd_matched, 31);
  assert.equal(vehicle.ai_overrides_count, 12);
  for (const variant of ['stock', 'upgraded']) {
    const entry = vehicle.variants[variant], hd = glb(entry.hd.file), ps1 = glb(entry.ps1.file);
    assert.equal(entry.hd.source_textures_processed, 31);
    assert.ok(entry.hd.total_tris < 5000);
    const dome = doc => doc.nodes.filter(n => /^anim_fx_p\d+_f\d+_of_5$/.test(n.name)).map(n => n.name);
    assert.deepEqual(dome(hd.doc), dome(ps1.doc));
    assert.equal(dome(hd.doc).length, variant === 'upgraded' ? 5 : 0);
    for (const material of hd.doc.materials) {
      if (!material.pbrMetallicRoughness?.baseColorTexture || material.extras?.ps1Blend === 'additive') continue;
      assert.ok(material.normalTexture); assert.ok(material.pbrMetallicRoughness.metallicRoughnessTexture);
    }
  }
});
