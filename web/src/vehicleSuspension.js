const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export function resetSuspension(car) {
  delete car.suspension;
  car.wheelSupport = undefined;
  car.suspY = 0; car.suspVel = 0;
}

// Four spring/damper contact patches. Motorbikes and hover-bodied vehicles use
// a virtual footprint: this is a stable arcade chassis, not a two-wheel balance
// simulator. Wheel meshes follow the resulting independent spring travel.
export function stepVehicleSuspension(car, dt, profile, sampleHeight) {
  let state = car.suspension;
  if (!state) {
    state = car.suspension = { points: [
      { x: -profile.halfWidth * 0.8, z: profile.frontAxleZ ?? profile.wheelbase * 0.5 },
      { x: profile.halfWidth * 0.8, z: profile.frontAxleZ ?? profile.wheelbase * 0.5 },
      { x: -profile.halfWidth * 0.8, z: profile.rearAxleZ ?? -profile.wheelbase * 0.5 },
      { x: profile.halfWidth * 0.8, z: profile.rearAxleZ ?? -profile.wheelbase * 0.5 },
    ], contacts: 0, pitch: car.pitch || 0, roll: car.roll || 0, pitchVelocity: 0, rollVelocity: 0 };
    if (car.grounded) {
      const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
      const heights = state.points.map(p => sampleHeight(car.x + fz * p.x + fx * p.z, car.z - fx * p.x + fz * p.z, car.y));
      if (Math.max(...heights) - Math.min(...heights) < Math.hypot(profile.wheelbase, profile.halfWidth * 1.6) * Math.tan(48 * Math.PI / 180)) {
        car.pitch = state.pitch = -Math.atan2((heights[0] + heights[1] - heights[2] - heights[3]) / 2, profile.wheelbase);
        car.roll = state.roll = Math.atan2((heights[1] + heights[3] - heights[0] - heights[2]) / 2, profile.halfWidth * 1.6);
      }
    }
  }
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw), rx = fz, rz = -fx;
  const spring = profile.springRate;
  let support = 0, contacts = 0, floor = -Infinity;
  const oldVy = car.vy || 0;
  let front = 0, rear = 0, left = 0, right = 0;
  const groundedBefore = car.grounded;
  for (let i = 0; i < 4; i++) {
    const p = state.points[i];
    const pitch = car.pitch || 0, roll = car.roll || 0;
    const horizontalX = p.x * Math.cos(roll);
    const horizontalZ = p.z * Math.cos(pitch) + p.x * Math.sin(roll) * Math.sin(pitch);
    p.height = sampleHeight(car.x + rx * horizontalX + fx * horizontalZ, car.z + rz * horizontalX + fz * horizontalZ, car.y);
    const terrainVelocity = p.previousHeight === undefined ? 0 : (p.height - p.previousHeight) / dt;
    p.previousHeight = p.height;
    const plane = -p.z * Math.sin(pitch) + p.x * Math.sin(roll) * Math.cos(pitch);
    const clearance = car.y + plane - p.height;
    // High ledges outside spring travel cannot lift the whole chassis.
    p.contact = clearance >= -0.65 && Math.min(clearance, clearance + (oldVy - terrainVelocity) * dt) <= profile.droopTravel;
    p.travel = clamp(-clearance, -profile.droopTravel, profile.bumpTravel);
    p.load = 0;
    if (p.contact) {
      const pointVelocity = oldVy - p.z * state.pitchVelocity + p.x * state.rollVelocity - terrainVelocity;
      const damping = pointVelocity < 0 ? profile.compressionDamping : profile.reboundDamping;
      p.load = clamp(26 - spring * clearance - damping * pointVelocity, 0, 130);
      floor = Math.max(floor, p.height - plane - profile.bumpTravel);
    }
    // Limit outlying samples to avoid aiming the chassis up a cliff face.
    const h = clamp(p.height, car.y + plane - 0.65, car.y + plane + 0.65);
    if (i < 2) front += h / 2; else rear += h / 2;
    if (i % 2 === 0) left += h / 2; else right += h / 2;
  }
  for (const axle of [[0, 1], [2, 3]]) {
    const leftPoint = state.points[axle[0]], rightPoint = state.points[axle[1]];
    if (leftPoint.contact && rightPoint.contact) {
      const bar = (rightPoint.travel - leftPoint.travel) * profile.antiRoll;
      leftPoint.load = clamp(leftPoint.load - bar, 0, 130);
      rightPoint.load = clamp(rightPoint.load + bar, 0, 130);
    }
  }
  for (const p of state.points) {
    support += p.load / 4;
    if (p.load > 0) contacts++;
  }
  car.vy = oldVy + (support - 26) * dt;
  car.y += car.vy * dt;
  let landingSpeed = 0;
  if (contacts > 0 && !groundedBefore && oldVy < -3) landingSpeed = -oldVy;
  // Compression stop prevents high-energy landings from tunneling below the
  // terrain while the dampers absorb their velocity. It cannot raise a ledge
  // excluded by the travel test above.
  if (car.y < floor) { car.y = floor; car.vy = Math.max(0, car.vy); }
  car.grounded = contacts > 0;
  car.wheelSupport = contacts / 4;
  state.contacts = contacts;
  const targetPitch = contacts > 0 ? -Math.atan2(front - rear, profile.wheelbase * Math.max(0.3, Math.cos(car.pitch || 0))) : clamp(-car.vy * 0.025, -0.4, 0.4);
  const targetRoll = contacts > 0 ? Math.atan2(right - left, profile.halfWidth * 1.6 * Math.max(0.3, Math.cos(car.roll || 0))) : 0;
  const squat = -clamp((car.longitudinalAccel || 0) / 26 * profile.centerHeight / profile.wheelbase, -0.35, 0.35) * 0.22;
  const lean = clamp((car.lateralAccel || 0) / 26 * profile.centerHeight / (profile.halfWidth * 1.6), -0.5, 0.5) * 0.35 / (1 + profile.antiRoll * 0.02);
  const angularSpring = contacts > 0 ? (65 + profile.antiRoll) / Math.sqrt(profile.mass) : 18;
  const angularDamping = Math.sqrt(angularSpring) * 1.9;
  state.pitchVelocity += ((targetPitch + squat - state.pitch) * angularSpring - state.pitchVelocity * angularDamping) * dt;
  state.rollVelocity += ((targetRoll + lean - state.roll) * angularSpring - state.rollVelocity * angularDamping) * dt;
  state.pitch += state.pitchVelocity * dt; state.roll += state.rollVelocity * dt;
  car.pitch = state.pitch; car.roll = state.roll;
  return { landingSpeed, contacts };
}
