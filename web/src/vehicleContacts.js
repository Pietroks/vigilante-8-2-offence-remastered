const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function shape(car, massOverride) {
  const p = car.handlingProfile || {};
  const mass = Math.max(0.1, massOverride ?? p.mass ?? car.mass ?? 1);
  const halfWidth = p.halfWidth ?? 1.25;
  const halfLength = p.halfLength ?? 2.2;
  return { mass, halfWidth, halfLength, height: p.collisionHeight ?? 2.1, inverseMass: 1 / mass,
    offsetX: Math.sin(car.yaw || 0) * (p.collisionCenterZ || 0),
    offsetZ: Math.cos(car.yaw || 0) * (p.collisionCenterZ || 0),
    inverseInertia: 3 / (mass * (halfWidth * halfWidth + halfLength * halfLength)),
    fx: Math.sin(car.yaw || 0), fz: Math.cos(car.yaw || 0),
    rx: Math.cos(car.yaw || 0), rz: -Math.sin(car.yaw || 0) };
}
const radiusOn = (s, x, z) => Math.abs(x * s.fx + z * s.fz) * s.halfLength + Math.abs(x * s.rx + z * s.rz) * s.halfWidth;
const lever = (x, z, nx, nz) => z * nx - x * nz;
function velocityAt(car, x, z) {
  const angular = (car.yawRate || 0) + (car.impactYawRate || 0);
  return { x: (car.vx || 0) + angular * z, z: (car.vz || 0) - angular * x };
}
function impulse(car, s, x, z, ix, iz) {
  car.vx = (car.vx || 0) + ix * s.inverseMass;
  car.vz = (car.vz || 0) + iz * s.inverseMass;
  car.impactYawRate = clamp((car.impactYawRate || 0) + lever(x, z, ix, iz) * s.inverseInertia, -8, 8);
}

// Oriented rectangles in the horizontal plane, with independent vertical
// clearance. SAT chooses the separating face; the midpoint of overlapping
// face intervals supplies a stable contact lever instead of a random corner.
export function resolveVehicleContact(a, b, { massA, massB, restitution = 0.12, friction = 0.3 } = {}) {
  const sa = shape(a, massA), sb = shape(b, massB);
  if ((a.y || 0) + sa.height <= (b.y || 0) || (b.y || 0) + sb.height <= (a.y || 0)) return null;
  const dx = b.x + sb.offsetX - a.x - sa.offsetX, dz = b.z + sb.offsetZ - a.z - sa.offsetZ;
  if (Math.hypot(dx, dz) > Math.hypot(sa.halfWidth, sa.halfLength) + Math.hypot(sb.halfWidth, sb.halfLength)) return null;
  let penetration = Infinity, nx = 0, nz = 1;
  for (const [ax, az] of [[sa.fx, sa.fz], [sa.rx, sa.rz], [sb.fx, sb.fz], [sb.rx, sb.rz]]) {
    const distance = dx * ax + dz * az;
    const overlap = radiusOn(sa, ax, az) + radiusOn(sb, ax, az) - Math.abs(distance);
    if (overlap <= 0) return null;
    if (overlap < penetration) {
      penetration = overlap;
      const sign = distance < 0 ? -1 : 1;
      nx = ax * sign; nz = az * sign;
    }
  }
  const tx = nz, tz = -nx;
  // Use A's center as origin to retain precision on distant arenas.
  const centerN = dx * nx + dz * nz, centerT = dx * tx + dz * tz;
  const raN = radiusOn(sa, nx, nz), rbN = radiusOn(sb, nx, nz);
  const raT = radiusOn(sa, tx, tz), rbT = radiusOn(sb, tx, tz);
  const pointN = (raN + centerN - rbN) * 0.5;
  const pointT = (Math.max(-raT, centerT - rbT) + Math.min(raT, centerT + rbT)) * 0.5;
  const ax = sa.offsetX + nx * pointN + tx * pointT, az = sa.offsetZ + nz * pointN + tz * pointT;
  const bx = ax - (b.x - a.x), bz = az - (b.z - a.z);
  const va = velocityAt(a, ax, az), vb = velocityAt(b, bx, bz);
  const closingA = va.x * nx + va.z * nz;
  const closingB = -(vb.x * nx + vb.z * nz);
  const impact = Math.max(0, closingA + closingB);
  const la = lever(ax, az, nx, nz), lb = lever(bx, bz, nx, nz);
  let normalImpulse = 0;
  if (impact > 0) {
    normalImpulse = (1 + restitution) * impact / (sa.inverseMass + sb.inverseMass + la * la * sa.inverseInertia + lb * lb * sb.inverseInertia);
    impulse(a, sa, ax, az, -nx * normalImpulse, -nz * normalImpulse);
    impulse(b, sb, bx, bz, nx * normalImpulse, nz * normalImpulse);
    const afterA = velocityAt(a, ax, az), afterB = velocityAt(b, bx, bz);
    const tangential = (afterB.x - afterA.x) * tx + (afterB.z - afterA.z) * tz;
    const ta = lever(ax, az, tx, tz), tb = lever(bx, bz, tx, tz);
    const tangentImpulse = clamp(-tangential / (sa.inverseMass + sb.inverseMass + ta * ta * sa.inverseInertia + tb * tb * sb.inverseInertia), -friction * normalImpulse, friction * normalImpulse);
    impulse(a, sa, ax, az, -tx * tangentImpulse, -tz * tangentImpulse);
    impulse(b, sb, bx, bz, tx * tangentImpulse, tz * tangentImpulse);
  }
  const correction = Math.max(0, penetration - 0.005) / (sa.inverseMass + sb.inverseMass);
  a.x -= nx * correction * sa.inverseMass; a.z -= nz * correction * sa.inverseMass;
  b.x += nx * correction * sb.inverseMass; b.z += nz * correction * sb.inverseMass;
  return { nx, nz, impact, closingA, closingB, normalImpulse,
    x: a.x + ax, z: a.z + az };
}

// The arena keeps its native collision shapes and clearance rules. Apply the
// response at the hull support point toward that wall, adding an off-center
// angular impulse while retaining tangential sliding.
export function resolveWallContact(car, nx, nz, { restitution = 0.15 } = {}) {
  const s = shape(car);
  const along = nx * s.fx + nz * s.fz, across = nx * s.rx + nz * s.rz;
  const forward = Math.abs(along) < 1e-6 ? 0 : -Math.sign(along) * s.halfLength;
  const side = Math.abs(across) < 1e-6 ? 0 : -Math.sign(across) * s.halfWidth;
  const x = s.offsetX + s.fx * forward + s.rx * side, z = s.offsetZ + s.fz * forward + s.rz * side;
  const v = velocityAt(car, x, z);
  const vn = v.x * nx + v.z * nz;
  if (vn >= 0) return 0;
  const arm = lever(x, z, nx, nz);
  const magnitude = -(1 + restitution) * vn / (s.inverseMass + arm * arm * s.inverseInertia);
  impulse(car, s, x, z, nx * magnitude, nz * magnitude);
  return -vn;
}
