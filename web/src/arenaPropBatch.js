import * as THREE from 'three';

// Keep the original nodes for destruction, portals and event references, but
// render repeated opaque primitives together. Never combine transparent glass.
export class ArenaPropBatch {
  constructor(source, parent) {
    this.source = source;
    this.group = new THREE.Group();
    this.group.name = 'instanced_native_props';
    parent.add(this.group);
    this.batches = [];
    this.inverse = new THREE.Matrix4();
    this.localMatrix = new THREE.Matrix4();
    const candidates = new Map();
    source.updateMatrixWorld(true);
    source.traverse((node) => {
      const m = node.material;
      if (!node.isMesh || node.isSkinnedMesh || node.isInstancedMesh || Array.isArray(m) ||
          !m || m.transparent || m.blending !== THREE.NormalBlending || node.morphTargetInfluences) return;
      const key = `${node.geometry.uuid}:${m.uuid}:${node.castShadow}:${node.receiveShadow}`;
      if (!candidates.has(key)) candidates.set(key, []);
      candidates.get(key).push(node);
    });
    for (const nodes of candidates.values()) {
      if (nodes.length < 2) continue;
      const first = nodes[0];
      const mesh = new THREE.InstancedMesh(first.geometry, first.material, nodes.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      this.group.add(mesh);
      const entries = nodes.map((node) => {
        const entry = { node, layers: node.layers.mask, visible: null, matrix: new THREE.Matrix4() };
        node.layers.set(31); // Main camera and its shadows use layer 0.
        return entry;
      });
      this.batches.push({ mesh, entries });
    }
    this.update();
  }

  update() {
    this.source.updateMatrixWorld(true);
    this.group.updateWorldMatrix(true, false);
    this.inverse.copy(this.group.matrixWorld).invert();
    for (const batch of this.batches) {
      let dirty = false;
      for (const entry of batch.entries) {
        let visible = true;
        for (let node = entry.node; node; node = node.parent) {
          if (!node.visible) { visible = false; break; }
          if (node === this.source) break;
        }
        if (visible !== entry.visible || !entry.matrix.equals(entry.node.matrixWorld)) dirty = true;
        entry.visible = visible;
        entry.matrix.copy(entry.node.matrixWorld);
      }
      if (!dirty) continue;
      let count = 0;
      for (const entry of batch.entries) {
        if (entry.visible) batch.mesh.setMatrixAt(count++, this.localMatrix.multiplyMatrices(this.inverse, entry.matrix));
      }
      batch.mesh.count = count;
      batch.mesh.instanceMatrix.needsUpdate = true;
      batch.mesh.computeBoundingSphere();
    }
  }

  dispose() {
    for (const { mesh, entries } of this.batches) {
      for (const entry of entries) entry.node.layers.mask = entry.layers;
      mesh.dispose(); // Geometry/material belong to the source asset cache.
    }
    this.group.removeFromParent();
    this.batches = [];
  }
}
