import { resolveWallContact } from "./vehicleContacts.js";
// ---------------------------------------------------------------------------
// Vigilante 8: 2nd Offense — Exact Native PS1 3D Collision Solver
// Decoded directly from LEVELS/ROUTE66.EXP -> XOBF[0] off_cols:
//   - TYPE 1: Height-aware Y-rotated 3D Oriented Bounding Boxes (OBBs)
//   - TYPE 2: Height-aware Y-rotated 3D Convex Half-Space Polyhedra
//   - Trigger OBBs for Mine Tunnel Portals, Observatory Garage Bays & Repair Bays
// ---------------------------------------------------------------------------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

const colliderCache = new WeakMap();
const deckCache = new WeakMap();
function pointCandidates(meta, field, x, z, pad) {
  const source = meta[field];
  if (!source?.length) return [];
  let cache = colliderCache.get(source);
  if (!cache || cache.length !== source.length) {
    const cells = new Map();
    source.forEach((shape, index) => {
      for (let gx = Math.floor((shape.cx - shape.br) / 32); gx <= Math.floor((shape.cx + shape.br) / 32); gx++) {
        for (let gz = Math.floor((shape.cz - shape.br) / 32); gz <= Math.floor((shape.cz + shape.br) / 32); gz++) {
          const key = `${gx},${gz}`;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push(index);
        }
      }
    });
    cache = { cells, queries: new Map(), length: source.length };
    colliderCache.set(source, cache);
  }
  const minX = Math.floor((x - pad) / 32), maxX = Math.floor((x + pad) / 32);
  const minZ = Math.floor((z - pad) / 32), maxZ = Math.floor((z + pad) / 32);
  const key = `${minX},${minZ},${maxX},${maxZ}`;
  if (!cache.queries.has(key)) {
    const found = new Set();
    for (let gx = minX; gx <= maxX; gx++) for (let gz = minZ; gz <= maxZ; gz++) {
      for (const index of cache.cells.get(`${gx},${gz}`) || []) found.add(index);
    }
    if (cache.queries.size >= 512) cache.queries.clear();
    cache.queries.set(key, [...found].sort((a, b) => a - b).map((i) => source[i]));
  }
  return cache.queries.get(key);
}

/**
 * Sample the highest active drivable elevated platform deck (e.g. Route 66 CraterPlatform
 * Observation Decks at y=+3.62m) beneath (wx, wz) when the vehicle is at or above deck slab level.
 * Returns -Infinity if no active deck supports (wx, wz).
 */
export function sampleDrivableDeckHeight(wx, wz, refY, meta, disabledNodes) {
  if (!meta || !meta.col_boxes) return -Infinity;
  let bestY = -Infinity;
  let boxes = deckCache.get(meta.col_boxes);
  if (!boxes) { boxes = meta.col_boxes.filter((b) => b.drivableDeck); deckCache.set(meta.col_boxes, boxes); }
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!b.drivableDeck) continue;
    if (b.propNode && disabledNodes && disabledNodes.has(b.propNode)) continue;
    // Only snap onto top of deck if vehicle is not driving underneath it on the crater wall!
    if (refY < b.minY - 0.35) continue;

    const dx = wx - b.cx;
    const dz = wz - b.cz;
    const maxR = b.br + 0.5;
    if (dx * dx + dz * dz > maxR * maxR) continue;

    const lx = dx * b.m00 + dz * b.m20;
    const lz = dx * b.m02 + dz * b.m22;
    if (Math.abs(lx) <= b.hx + 0.25 && Math.abs(lz) <= b.hz + 0.25) {
      if (b.maxY > bestY) bestY = b.maxY;
    }
  }
  return bestY;
}

/**
 * Resolve a moving vehicle (cylinder of radius carR, vertical span [car.y+0.25, car.y+carH])
 * against ALL native PS1 3D OBB boxes and convex half-space hulls.
 *
 * Returns an array of breakable propNode names struck this frame (e.g. Observatory garage doors).
 */
export function resolveCarAgainstArenaColliders(car, carR, carH, meta, disabledNodes, opts = {}) {
  const hull = car.handlingProfile;
  if (hull?.collisionCapsule && !opts.singleProbe) {
    const hits = new Set(), fx = Math.sin(car.yaw || 0), fz = Math.cos(car.yaw || 0);
    const radius = hull.halfWidth, reach = Math.max(0, hull.halfLength - radius);
    for (const along of [-reach, 0, reach]) {
      const offset = (hull.collisionCenterZ || 0) + along;
      const x = car.x + fx * offset, z = car.z + fz * offset;
      const probe = { ...car, x, z };
      for (const hit of resolveCarAgainstArenaColliders(probe, radius, carH, meta, disabledNodes,
        { ...opts, singleProbe: true, responseCar: car })) hits.add(hit);
      car.x += probe.x - x; car.z += probe.z - z;
    }
    return [...hits];
  }
  const hitBreakables = [];
  if (!meta) return hitBreakables;

  const boxes = meta.col_boxes || [];
  const convexes = meta.col_convex || [];
  const isAI = Boolean(opts.isAI);
  const carMinY = car.y + 0.28;
  const carMaxY = car.y + carH;

  // 1) Exact Native PS1 TYPE 1 Height-Aware 3D Rotated OBBs
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.propNode && disabledNodes && disabledNodes.has(b.propNode)) continue;
    // Allow driving smoothly onto/off top of drivable observation decks without snagging on the slab lip!
    if (b.drivableDeck && car.y >= b.maxY - 0.65) continue;
    // Vertical clearance check! Lets cars pass cleanly UNDER Billboards (minY=+5.36m) & ServiceStation Canopy (minY=+6.02m)!
    if (carMaxY <= b.minY || carMinY >= b.maxY) continue;

    // Fast 2D broad-phase reject
    const dx = car.x - b.cx;
    const dz = car.z - b.cz;
    const maxR = b.br + carR;
    if (dx * dx + dz * dz > maxR * maxR) continue;

    // Transform world offset into OBB local frame (R^T)
    const lx = dx * b.m00 + dz * b.m20;
    const lz = dx * b.m02 + dz * b.m22;

    const qx = clamp(lx, -b.hx, b.hx);
    const qz = clamp(lz, -b.hz, b.hz);
    const ex = lx - qx;
    const ez = lz - qz;
    const d2 = ex * ex + ez * ez;

    if (d2 >= carR * carR) continue;

    // Breakable garage doors (Observatory / ServiceStation): smash right through instead of stopping dead!
    if (b.breakable) {
      hitBreakables.push(b.propNode);
      continue;
    }

    let nlx = 0;
    let nlz = 0;
    let pen = 0;
    if (d2 > 1e-6) {
      const dist = Math.sqrt(d2);
      nlx = ex / dist;
      nlz = ez / dist;
      pen = carR - dist;
    } else {
      // Center penetrated inside box: push out along shallowest axis
      const penX = b.hx - Math.abs(lx) + carR;
      const penZ = b.hz - Math.abs(lz) + carR;
      if (penX < penZ) {
        nlx = lx >= 0 ? 1 : -1;
        pen = penX;
      } else {
        nlz = lz >= 0 ? 1 : -1;
        pen = penZ;
      }
    }

    // Rotate local normal back to world space (R)
    const wnx = nlx * b.m00 + nlz * b.m02;
    const wnz = nlx * b.m20 + nlz * b.m22;

    car.x += wnx * pen;
    car.z += wnz * pen;

    resolveWallContact(opts.responseCar || car, wnx, wnz, { restitution: isAI ? 0.1 : 0.15 });
  }

  // 2) Exact Native PS1 TYPE 2 Height-Aware 3D Convex Half-Space Polyhedra
  //    (Burger hex base, Theatre angled wings, BoxOffice archway walls, Rockets, etc.)
  const probeY = car.y + 0.95;
  for (let i = 0; i < convexes.length; i++) {
    const cv = convexes[i];
    if (cv.propNode && disabledNodes && disabledNodes.has(cv.propNode)) continue;
    if (carMaxY <= cv.minY || carMinY >= cv.maxY) continue;

    const bdx = car.x - cv.cx;
    const bdz = car.z - cv.cz;
    const maxR = cv.br + carR;
    if (bdx * bdx + bdz * bdz > maxR * maxR) continue;

    const dx = car.x - cv.wx;
    const dz = car.z - cv.wz;
    const lx = dx * cv.m00 + dz * cv.m20;
    const ly = probeY - cv.wy;
    const lz = dx * cv.m02 + dz * cv.m22;

    let inside = true;
    let bestEff = -Infinity;
    let bestNx = 0;
    let bestNz = 0;
    let bestHL = 1;

    const planes = cv.planes;
    for (let k = 0; k < planes.length; k++) {
      const pl = planes[k];
      const nx = pl[0];
      const ny = pl[1];
      const nz = pl[2];
      const d = pl[3];
      const hl = Math.hypot(nx, nz);
      // Expand horizontal half-spaces by carR; keep pure vertical cap planes exact
      const eff = nx * lx + ny * ly + nz * lz - d - hl * carR;
      if (eff >= 0) {
        inside = false;
        break;
      }
      if (hl > 0.25 && eff > bestEff) {
        bestEff = eff;
        bestNx = nx;
        bestNz = nz;
        bestHL = hl;
      }
    }

    if (!inside || bestEff === -Infinity) continue;

    const pen = -bestEff / bestHL;
    const nlx = bestNx / bestHL;
    const nlz = bestNz / bestHL;
    const wnx = nlx * cv.m00 + nlz * cv.m02;
    const wnz = nlx * cv.m20 + nlz * cv.m22;

    car.x += wnx * pen;
    car.z += wnz * pen;

    resolveWallContact(opts.responseCar || car, wnx, wnz, { restitution: isAI ? 0.1 : 0.15 });
  }

  return hitBreakables;
}

/**
 * Exact 3D point test for projectiles (MG tracers, rockets, homing missiles, cannon, mortar, flamer).
 * Passes cleanly UNDER Billboards, UNDER ServiceStation canopies, and THROUGH narrow alleys!
 *
 * Returns { hit: boolean, propNode: string | null, breakable: boolean }.
 */
export function pointHitsArenaColliders(x, y, z, meta, disabledNodes, pad = 0.22) {
  if (!meta) return { hit: false, propNode: null, breakable: false };

  const boxes = pointCandidates(meta, 'col_boxes', x, z, pad);
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.propNode && disabledNodes && disabledNodes.has(b.propNode)) continue;
    if (y + pad < b.minY || y - pad > b.maxY) continue;

    const dx = x - b.cx;
    const dz = z - b.cz;
    const maxR = b.br + pad;
    if (dx * dx + dz * dz > maxR * maxR) continue;

    const lx = dx * b.m00 + dz * b.m20;
    const lz = dx * b.m02 + dz * b.m22;
    if (Math.abs(lx) <= b.hx + pad && Math.abs(lz) <= b.hz + pad) {
      return { hit: true, propNode: b.propNode || null, breakable: Boolean(b.breakable) };
    }
  }

  const convexes = pointCandidates(meta, 'col_convex', x, z, pad);
  for (let i = 0; i < convexes.length; i++) {
    const cv = convexes[i];
    if (cv.propNode && disabledNodes && disabledNodes.has(cv.propNode)) continue;
    if (y + pad < cv.minY || y - pad > cv.maxY) continue;

    const bdx = x - cv.cx;
    const bdz = z - cv.cz;
    const maxR = cv.br + pad;
    if (bdx * bdx + bdz * bdz > maxR * maxR) continue;

    const dx = x - cv.wx;
    const dz = z - cv.wz;
    const lx = dx * cv.m00 + dz * cv.m20;
    const ly = y - cv.wy;
    const lz = dx * cv.m02 + dz * cv.m22;

    let inside = true;
    const planes = cv.planes;
    for (let k = 0; k < planes.length; k++) {
      const pl = planes[k];
      if (pl[0] * lx + pl[1] * ly + pl[2] * lz > pl[3] + pad) {
        inside = false;
        break;
      }
    }
    if (inside) {
      return { hit: true, propNode: cv.propNode || null, breakable: false };
    }
  }

  return { hit: false, propNode: null, breakable: false };
}

/**
 * Exact 3D Oriented Trigger Box test (for MineEntry portals, Observatory garage bays & ServiceStation repair bays).
 */
export function pointInTriggerOBB(x, y, z, trig, extraPad = 0.0) {
  if (!trig) return false;
  if (y < trig.minY - 1.0 || y > trig.maxY + 1.5) return false;
  const dx = x - trig.cx;
  const dz = z - trig.cz;
  const lx = dx * trig.m00 + dz * trig.m20;
  const lz = dx * trig.m02 + dz * trig.m22;
  return Math.abs(lx) <= trig.hx + extraPad && Math.abs(lz) <= trig.hz + extraPad;
}
