import { LOD } from 'three';

// Opt-in geometry alternatives. The renderer updates LOD selection per camera.
// Both levels share the original chassis transform and independent wheel rig.
export function setupVehicleLods(root) {
  if (root.userData.vehicleLodsReady) return [];
  const groups = new Map();
  root.traverse(node => {
    const entry = node.userData?.vehicleLod;
    if (!entry || !Number.isFinite(entry.distance)) return;
    if (!groups.has(entry.group)) groups.set(entry.group, []);
    groups.get(entry.group).push({ node, distance: entry.distance });
  });
  const lods = [];
  for (const entries of groups.values()) {
    entries.sort((a,b) => a.distance-b.distance);
    if (entries.length<2) continue;
    const parent=entries[0].node.parent, lod=new LOD();
    lod.name='vehicle_body_lod';
    lod.position.copy(entries[0].node.position);
    parent.add(lod);
    for (const {node,distance} of entries) {
      node.position.sub(lod.position);
      lod.addLevel(node,distance,.12);
      node.visible=distance===0;
    }
    lods.push(lod);
  }
  root.userData.vehicleLodsReady=true;
  return lods;
}
