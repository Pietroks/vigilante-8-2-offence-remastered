import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { applyVehicleSurface } from '../src/vehicleSurfaces.js';

test('existing vehicles without authored metadata retain their material settings', () => {
  const material = new THREE.MeshPhysicalMaterial({ color: 0xff6600, roughness: 0.6, metalness: 0.4, clearcoat: 0.9 });
  const before = material.toJSON();
  assert.equal(applyVehicleSurface(material), false);
  assert.deepEqual(material.toJSON(), before);
});

test('authored paint keeps its maps and cutouts while tuning existing physical parameters', () => {
  const material = new THREE.MeshPhysicalMaterial({ roughness: 1, metalness: 1, alphaTest: 0.45, vertexColors: true });
  material.normalMap = new THREE.Texture(); material.roughnessMap = new THREE.Texture(); material.metalnessMap = new THREE.Texture();
  const maps = [material.normalMap, material.roughnessMap, material.metalnessMap];
  material.userData.remasterSurface = { clearcoat: 0.85, clearcoatRoughness: 0.18, envMapIntensity: 0.7, normalScale: 0.55, opacity: 0 };
  applyVehicleSurface(material); applyVehicleSurface(material);
  assert.equal(material.clearcoat, 0.85); assert.equal(material.clearcoatRoughness, 0.18);
  assert.equal(material.metalness, 1); assert.equal(material.roughness, 1);
  assert.deepEqual([material.normalMap, material.roughnessMap, material.metalnessMap], maps);
  assert.deepEqual(material.normalScale.toArray(), [0.55, 0.55]);
  assert.equal(material.opacity, 1); assert.equal(material.alphaTest, 0.45); assert.equal(material.vertexColors, true);
});

test('local smoked glass reduces mirror glare without enabling a transmission pass', () => {
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.16, roughness: 0.05, clearcoat: 1 });
  glass.userData.remasterSurface = { color: '#24313b', metalness: 0, roughness: 0.16, clearcoat: 0.15,
    clearcoatRoughness: 0.22, envMapIntensity: 0.5, ior: 1.5, reflectivity: 0.5 };
  applyVehicleSurface(glass);
  assert.equal(glass.color.getHex(), 0x24313b); assert.equal(glass.metalness, 0);
  assert.equal(glass.roughness, 0.16); assert.equal(glass.envMapIntensity, 0.5);
  assert.equal(glass.transmission, 0); assert.equal(glass.transparent, false);
});
