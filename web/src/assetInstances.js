// Object3D.clone shares materials. Give each instance its own material state so
// damage, repair and dynamic landmark changes cannot mutate cached templates.
export function cloneAssetInstance(template) {
  const instance = template.clone(true);
  const materials = new Map();
  instance.traverse((node) => {
    if (!node.material) return;
    const copy = (material) => {
      if (!materials.has(material)) materials.set(material, material.clone());
      return materials.get(material);
    };
    node.material = Array.isArray(node.material) ? node.material.map(copy) : copy(node.material);
  });
  return instance;
}
