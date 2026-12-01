import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { cloneAssetInstance, disposeAssetInstance, disposeTransientVehicleEffects } from '../src/assetInstances.js';

test('repeated vehicle replacement releases cloned materials without disposing cached geometry, textures or mounted weapons', () => {
  const texture = new THREE.Texture(), geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial({ map: texture });
  const template = new THREE.Group(); template.add(new THREE.Mesh(geometry, material));
  let sharedDisposals = 0;
  for (const resource of [texture, geometry, material]) resource.addEventListener('dispose', () => sharedDisposals++);
  for (let i = 0; i < 30; i++) {
    const instance = cloneAssetInstance(template);
    let ownDisposals = 0;
    instance.children[0].material.addEventListener('dispose', () => ownDisposals++);
    const mounted = new THREE.Mesh(geometry, material); instance.add(mounted);
    disposeAssetInstance(instance); disposeAssetInstance(instance);
    assert.equal(ownDisposals, 1);
    assert.equal(sharedDisposals, 0);
  }
  assert.equal(template.children[0].material, material);
});

test('resource cleanup follows replacement PBR materials and nested scene instances', () => {
  const template = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const instance = cloneAssetInstance(template);
  instance.material.dispose();
  instance.material = new THREE.MeshPhysicalMaterial();
  let disposals = 0; instance.material.addEventListener('dispose', () => disposals++);
  const parent = new THREE.Group(); parent.add(instance);
  disposeAssetInstance(parent);
  assert.equal(disposals, 1);
});

test('thruster cleanup releases generated geometry/material once while preserving original meshes and shared textures', () => {
  const parent = new THREE.Group(), imported = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  parent.add(imported);
  const fx = new THREE.Group(); fx.userData.transientVehicleFX = true;
  const geometry = new THREE.SphereGeometry(), texture = new THREE.Texture(), material = new THREE.MeshBasicMaterial({ map: texture });
  fx.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, material)); parent.add(fx);
  const counts = { geometry: 0, material: 0, texture: 0, original: 0 };
  geometry.addEventListener('dispose', () => counts.geometry++);
  material.addEventListener('dispose', () => counts.material++);
  texture.addEventListener('dispose', () => counts.texture++);
  imported.geometry.addEventListener('dispose', () => counts.original++);
  disposeTransientVehicleEffects(parent); disposeTransientVehicleEffects(parent);
  assert.deepEqual(counts, { geometry: 1, material: 1, texture: 0, original: 0 });
  assert.deepEqual(parent.children, [imported]);
});
