// Optional GLB metadata: only vehicles with authored surface profiles opt in.
// Use existing PBR parameters without new texture samplers or rendering passes.
export function applyVehicleSurface(material) {
  const profile = material?.userData?.remasterSurface;
  if (!profile || !material.isMeshStandardMaterial) return false;
  for (const key of ['metalness', 'roughness', 'envMapIntensity']) {
    if (Number.isFinite(profile[key])) material[key] = profile[key];
  }
  if (material.isMeshPhysicalMaterial) {
    for (const key of ['clearcoat', 'clearcoatRoughness', 'ior', 'reflectivity']) {
      if (Number.isFinite(profile[key])) material[key] = profile[key];
    }
  }
  if (profile.color) material.color.set(profile.color);
  if (Number.isFinite(profile.normalScale) && material.normalScale) material.normalScale.setScalar(profile.normalScale);
  return true;
}
