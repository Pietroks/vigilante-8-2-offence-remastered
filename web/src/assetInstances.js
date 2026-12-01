// Object3D.clone shares materials. Give each instance its own material state so
// damage, repair and dynamic landmark changes cannot mutate cached templates.
const ownedNodes = new WeakMap();

export function cloneAssetInstance(template) {
  const instance = template.clone(true);
  const materials = new Map();
  const nodes = new Set();
  instance.traverse((node) => {
    if (!node.material) return;
    nodes.add(node);
    const copy = (material) => {
      if (!materials.has(material)) materials.set(material, material.clone());
      return materials.get(material);
    };
    node.material = Array.isArray(node.material) ? node.material.map(copy) : copy(node.material);
  });
  ownedNodes.set(instance, nodes);
  return instance;
}

// Dispose only materials belonging to cloned asset nodes. Geometry/textures
// remain in the shared cache; weapons/effects attached later own their resources.
export function disposeAssetInstance(root) {
  const materials = new Set();
  root?.traverse((node) => {
    const nodes = ownedNodes.get(node);
    if (!nodes) return;
    for (const owned of nodes) {
      for (const material of Array.isArray(owned.material) ? owned.material : [owned.material]) {
        if (material) materials.add(material);
      }
    }
    ownedNodes.delete(node);
  });
  for (const material of materials) material.dispose();
}

export function disposeTransientVehicleEffects(root) {
  const effects = [], geometries = new Set(), materials = new Set();
  root?.traverse((node) => { if (node.userData?.transientVehicleFX) effects.push(node); });
  for (const effect of effects) {
    effect.traverse((node) => {
      if (node.geometry) geometries.add(node.geometry);
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (material) materials.add(material);
      }
    });
    effect.removeFromParent();
  }
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}
