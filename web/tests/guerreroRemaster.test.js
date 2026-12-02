import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const base = new URL('../public/', import.meta.url);
const vehicle = JSON.parse(readFileSync(new URL('assets/vehicles/manifest.json', base))).vehicles[7];
function glb(path) {
  const b = readFileSync(new URL(path, base)), n = b.readUInt32LE(12);
  return { doc: JSON.parse(b.subarray(20, 20+n)), binary: b.subarray(28+n) };
}
function vertices(asset, node) {
  return asset.doc.meshes[node.mesh].primitives.flatMap(p => {
    const a = asset.doc.accessors[p.attributes.POSITION], view = asset.doc.bufferViews[a.bufferView];
    const start = (view.byteOffset || 0) + (a.byteOffset || 0);
    return Array.from({length:a.count}, (_,i) => [0,1,2].map(k => asset.binary.readFloatLE(start+i*12+k*4) + node.translation[k]));
  });
}
const distance = (a,b) => Math.hypot(...a.map((v,i) => v-b[i]));
const rotate = (v,p) => [v[0], v[1]*Math.cos(p)-v[2]*Math.sin(p), v[1]*Math.sin(p)+v[2]*Math.cos(p)];
test('El Guerrero rests all four tires on the floor with connected hubs and rigid original axle spacing', () => {
  for (const variant of ['stock','upgraded']) {
    const entry=vehicle.variants[variant], hd=glb(entry.hd.file), ps1=glb(entry.ps1.file);
    const chassis=hd.doc.nodes.find(n=>n.name==='chassis'), native=ps1.doc.nodes.find(n=>n.name==='chassis');
    const body=vertices(hd,chassis), wheels=hd.doc.nodes.filter(n=>n.name.startsWith('wheel_'));
    assert.equal(wheels.length,4);
    assert.ok(entry.hd.neutral_pose.pitch_radians>0 && entry.hd.neutral_pose.pitch_radians<.06);
    for (const wheel of wheels) {
      assert.ok(Math.abs(Math.min(...vertices(hd,wheel).map(v=>v[1])))<2e-4, variant+' '+wheel.name+' tire contact within 0.2 mm mesh tolerance');
      assert.ok(Math.min(...body.map(v=>distance(v,wheel.translation)))<.1, 'hub meets original axle');
      const original=ps1.doc.nodes.find(n=>n.name===wheel.name);
      const expected=rotate(original.translation.map((v,i)=>v-native.translation[i]),entry.hd.neutral_pose.pitch_radians);
      assert.ok(distance(expected,wheel.translation.map((v,i)=>v-chassis.translation[i]))<1e-6);
    }
    for (const [name,point] of Object.entries(vehicle.hardpoints[variant].ps1)) {
      const expected=rotate(point.map((v,i)=>v-native.translation[i]),entry.hd.neutral_pose.pitch_radians).map((v,i)=>v+chassis.translation[i]);
      assert.ok(distance(expected,vehicle.hardpoints[variant].hd[name])<1e-5,'weapon mount follows body');
    }
  }
});
test('El Guerrero remasters all 30 native maps, retaining distinct stock and Hotrod bodies within browser budget', () => {
  assert.equal(vehicle.textures_count,30); assert.equal(vehicle.native_hd_matched,30); assert.equal(vehicle.ai_overrides_count,10);
  const bodyCounts=[];
  for (const variant of ['stock','upgraded']) {
    const e=vehicle.variants[variant], hd=glb(e.hd.file);
    assert.equal(e.hd.source_textures_processed,30); assert.ok(e.hd.total_tris<18000);
    assert.equal(e.hd.geometry_features.windows.length,4);
    assert.equal(e.hd.geometry_features.lamp_panels,2);
    assert.ok(e.hd.lod_far_body_tris<e.hd.body_tris*.6);
    const alternatives=hd.doc.nodes.filter(n=>n.extras?.vehicleLod);
    assert.deepEqual(alternatives.map(n=>n.extras.vehicleLod.distance).sort((a,b)=>a-b),[0,24]);
    bodyCounts.push(e.hd.body_tris);
    for (const m of hd.doc.materials) {
      if (!m.pbrMetallicRoughness?.baseColorTexture || m.extras?.ps1Blend==='additive') continue;
      assert.ok(m.normalTexture); assert.ok(m.pbrMetallicRoughness.metallicRoughnessTexture);
    }
  }
  assert.notEqual(...bodyCounts);
  const wheelDir=new URL('../../assets_remastered/ai_overrides/07_el_guerrero/_wheels/',import.meta.url);
  for(const id of ['01','06']) assert.ok(readFileSync(new URL('wheel_'+id+'.png',wheelDir)).length>1000);
});
