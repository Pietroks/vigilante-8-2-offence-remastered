// Remaster handling calibration; these are not decoded PS1 physics constants.
export function getDriveParameters(stats, bonuses = {}, hovering = false) {
  return {
    speedScale: (32.5 + stats.spdNorm * 16.5 + (bonuses.speed || 0) * 2) * (hovering ? 1.18 : 1),
    thrust: (23 + stats.accNorm * 22 + (bonuses.accel || 0) * 2.2) * (hovering ? 1.15 : 1),
  };
}

export function getEngineAcceleration(speed, throttle, boost, parameters) {
  if (throttle > 0) {
    return throttle * parameters.thrust * Math.max(0.18, 1 - Math.max(0, speed) / (parameters.speedScale * 1.48)) + (boost ? 28 : 0);
  }
  return throttle < 0 ? throttle * (speed > 1.5 ? 46 : 20) : 0;
}

export function getTerrainForces(forwardGrade, lateralGrade, driveAcceleration, hovering = false) {
  if (hovering) return { drive: driveAcceleration, forward: 0, lateral: 0, grip: 1 };
  const grade = Math.hypot(forwardGrade, lateralGrade);
  const normalSquared = 1 / (1 + grade * grade);
  const angle = Math.atan(grade);
  // Gradually lose powered climbing ability from 28 to 48 degrees. Momentum
  // still carries a car up a ramp, while steep banks push it back downhill.
  const fade = Math.max(0, Math.min(1, (48 - angle * 180 / Math.PI) / 20));
  const traction = 1.7 * 28 * normalSquared;
  const drive = Math.sign(driveAcceleration) * Math.min(Math.abs(driveAcceleration) * normalSquared * fade, traction);
  // Gravity projected onto the surface, expressed in horizontal coordinates.
  const forward = -28 * forwardGrade * normalSquared;
  // Static lateral grip holds ordinary roads; steep banks slide sideways.
  const lateralGravity = -28 * lateralGrade * normalSquared;
  const lateralHold = 0.85 * 28 * normalSquared;
  const excess = Math.max(0, Math.abs(lateralGravity) - lateralHold);
  const lateral = excess > 0 ? Math.sign(lateralGravity) * excess : 0;
  return { drive, forward, lateral, grip: Math.sqrt(normalSquared) };
}

export function blockTerrainStep(car, oldX, oldZ, sampleHeight, hovering = false) {
  if (hovering) return false;
  const distance = Math.hypot(car.x - oldX, car.z - oldZ);
  const ground = sampleHeight(car.x, car.z, car.y);
  // Permit ramps, suspension travel and genuine airborne clearance, not
  // unbounded upward teleportation onto a cliff or a platform edge.
  if (ground <= car.y + 0.45 + distance * Math.tan(48 * Math.PI / 180)) return false;
  car.x = oldX;
  car.z = oldZ;
  car.vx *= -0.12;
  car.vz *= -0.12;
  return true;
}
