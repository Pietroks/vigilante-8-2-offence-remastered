import { getDriveParameters, getEngineAcceleration, getTerrainForces } from './drivingPhysics.js';
import { resetSuspension } from './vehicleSuspension.js';
import { updateTireLoads, solveTireForces } from './tireLoads.js';

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export function getHandlingDimensions(vehicle, variant = 'stock', renderMode = 'remaster') {
  const bundle = vehicle.variants[variant];
  return renderMode !== 'ps1' && ['authored', 'native_preserved', 'hd_remaster_subdivided'].includes(bundle.hd.geometry_source)
    ? { ...bundle.hd.dimensions, center_z: bundle.hd.collision_center_z || 0, fullHull: true }
    : bundle.ps1.dimensions;
}
// Geometry and native relative ratings feed a lightweight arcade model.
// The coefficients below are remaster calibration, not decoded PS1 constants.
export function getHandlingProfile(stats, dimensions = {}, wheelPositions = []) {
  const length = dimensions.length || 4.8;
  const axles = wheelPositions.map(w => w.lz).filter(Number.isFinite);
  const measured = axles.length >= 2 ? Math.max(...axles) - Math.min(...axles) : 0;
  const wheelbase = clamp(measured > 0.8 ? measured : length * 0.62, 1.6, 9);
  const mass = clamp(stats.mass ?? 1, 0.55, 2);
  const agility = clamp(stats.avdNorm ?? 0.5, 0, 1);
  const halfWidth = clamp((dimensions.width || 2.8) * 0.43, 0.4, 2.4);
  const centerHeight = clamp((dimensions.height || 2.3) * 0.28, 0.45, 1.25);
  const springRate = 105 + agility * 24 - mass * 9;
  // Slow torque build-up belongs to the heaviest long-wheelbase chassis.
  // Applying part of it to buses/loaders also underpowered their hill climbs.
  const heavy = clamp((mass - 1.95) / 0.05, 0, 1) * clamp((wheelbase - 4.5) / 1.5, 0, 1);
  return {
    wheelbase, mass, agility,
    collisionMass: stats.collisionMass ?? mass,
    collisionCenterZ: dimensions.center_z || 0,
    collisionCapsule: Boolean(dimensions.fullHull),
    frontAxleZ: measured > 0.8 ? Math.max(...axles) : wheelbase / 2,
    rearAxleZ: measured > 0.8 ? Math.min(...axles) : -wheelbase / 2,
    heavyFactor: heavy,
    engineScale: 1 - heavy * 0.73,
    brakeScale: 1 - heavy * 0.78,
    engineResponse: heavy > 0 ? 1.6 + (1 - heavy) * 10 : 0,
    coastDrag: 0.55 * (1 - heavy) + 0.04 * heavy,
    poweredDrag: 0.14 * (1 - heavy) + 0.04 * heavy,
    aeroDrag: 0.0088 * (1 - heavy) + 0.0012 * heavy,
    steeringScale: 1 - 0.3 * heavy,
    halfWidth,
    halfLength: Math.max(wheelbase * 0.55, clamp(length * (dimensions.fullHull ? 0.49 : 0.45), 1.2, 5.3)),
    collisionHeight: clamp((dimensions.height || 2.6) * (dimensions.fullHull ? 0.95 : 0.8), 1.1, dimensions.fullHull ? 4.6 : 3.2),
    centerHeight,
    springRate,
    compressionDamping: Math.sqrt(springRate) * (1.45 + mass * 0.1),
    reboundDamping: Math.sqrt(springRate) * (1.9 + mass * 0.08),
    bumpTravel: clamp(0.18 + centerHeight * 0.04 + mass * 0.02, 0.2, 0.28),
    droopTravel: clamp(0.22 + centerHeight * 0.05 + mass * 0.02, 0.25, 0.33),
    antiRoll: clamp(8 + agility * 8 + halfWidth * 3 - centerHeight * 3, 5, 20),
    brakeBias: clamp(0.57 + centerHeight / wheelbase * 0.25, 0.58, 0.69),
    lateralRecovery: (5.2 + agility * 1.4) / (0.9 + mass * 0.1),
    steerResponse: (8.2 + agility * 2.8) / Math.sqrt(mass) * (1 - 0.38 * heavy),
    yawResponse: (6 + agility * 2) / Math.sqrt(mass * wheelbase / 3) * (1 - 0.3 * heavy),
    lateralGrip: (15 + agility * 4) / (0.93 + mass * 0.07),
    longitudinalGrip: 32 / (0.94 + mass * 0.06),
  };
}

export function resetHandling(car) {
  car.yawRate = 0;
  car.impactYawRate = 0;
  resetSuspension(car);
  delete car.tireState;
  car.longitudinalAccel = 0;
  car.lateralAccel = 0;
  car.steer = 0;
  car.engineDrive = 0;
  if (car.handling) {
    car.handling.slip = 0;
    car.handling.gripUsage = 0;
    car.handling.forwardSpeed = 0;
    car.handling.lateralSpeed = 0;
    car.handling.steeringAngle = 0;
  }
}

// Updates velocity and heading only. Position, terrain contact and collisions
// remain in their existing fixed-step systems. Crucially, changing yaw never
// rotates the velocity vector: only a finite tire force can bend its path.
export function stepVehicleHandling(car, dt, options) {
  if (car.nativeControl) return { forwardSpeed: 0, lateralSpeed: 0, steeringAngle: 0 };
  const { stats, profile, bonuses = {}, throttle = 0, steer = 0,
    handbrake = false, boost = false, hovering = false,
    forwardGrade = 0, lateralGrade = 0 } = options;
  const supported = car.grounded || hovering;
  car.handlingProfile = profile;
  const tires = updateTireLoads(car, profile);
  let fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  let rx = fz, rz = -fx;
  const initialForward = car.vx * fx + car.vz * fz;
  const initialLateral = car.vx * rx + car.vz * rz;
  const speed = Math.hypot(car.vx, car.vz);
  const avoidBonus = clamp(bonuses.avoid || 0, 0, 5);
  car.steer = (car.steer || 0) + (clamp(steer, -1, 1) - (car.steer || 0)) * (1 - Math.exp(-profile.steerResponse * dt));

  const frontSupport = clamp(tires.front * 2, 0, 1.25);
  const lateralCapacity = profile.lateralGrip * (1 + avoidBonus * 0.018) * (handbrake ? 0.48 : 1);
  const steeringAngle = car.steer * (0.52 + profile.agility * 0.06) * (profile.steeringScale ?? 1) / (1 + speed * 0.026);
  let desiredYaw = initialForward / profile.wheelbase * Math.tan(steeringAngle) * frontSupport;
  desiredYaw *= clamp(1 + (tires.rearSlip - tires.frontSlip) * 0.35, 0.65, 1.35);
  const maxYaw = lateralCapacity / Math.max(speed, 5) * (handbrake ? 2.3 : 1.22);
  desiredYaw = clamp(desiredYaw, -maxYaw, maxYaw);
  // Mild passive alignment makes releasing/countersteering recover a slide.
  const slipAngle = Math.atan2(initialLateral, Math.max(Math.abs(initialForward), 3));
  desiredYaw += slipAngle * (initialForward < -0.2 ? -1 : 1) * (handbrake ? 0.15 : 0.9) * Math.min(speed / 8, 1);
  if (hovering) desiredYaw = car.steer * 1.8 * (initialForward < -0.2 ? -1 : 1);
  if (!supported) desiredYaw = 0;
  car.yawRate = (car.yawRate || 0) + (desiredYaw - (car.yawRate || 0)) * (1 - Math.exp(-(supported ? profile.yawResponse : 1.6) * dt));
  car.yaw += (car.yawRate + (car.impactYawRate || 0)) * dt;
  car.impactYawRate = (car.impactYawRate || 0) * Math.exp(-(supported ? 2.2 : 0.6) * dt);

  fx = Math.sin(car.yaw); fz = Math.cos(car.yaw); rx = fz; rz = -fx;
  const forward = car.vx * fx + car.vz * fz;
  const lateral = car.vx * rx + car.vz * rz;
  let appliedDrive = 0, appliedLateral = 0, usage = 0;
  let drag = 0, gravityForward = 0, gravityLateral = 0;
  if (supported) {
    const parameters = getDriveParameters(stats, bonuses, hovering);
    let requestedDrive = options.driveAcceleration ?? getEngineAcceleration(forward, throttle, boost, parameters);
    if (!hovering && profile.heavyFactor > 0) {
      const braking = requestedDrive * forward < -0.1;
      if (braking) { requestedDrive *= options.driveAcceleration === undefined ? profile.brakeScale : 1; car.engineDrive = 0; }
      else {
        requestedDrive *= profile.engineScale;
        if (throttle > 0) requestedDrive *= 1 - profile.heavyFactor * clamp(Math.pow(Math.max(0, forward) / (parameters.speedScale * (boost ? 1.12 : 1)), 12), 0, 1);
        if (throttle < 0 && forward <= 0) requestedDrive *=
          1 - profile.heavyFactor * clamp(Math.pow(-forward / (parameters.speedScale * .22), 4), 0, 1);
        car.engineDrive = (car.engineDrive || 0) + (requestedDrive - (car.engineDrive || 0)) * (1 - Math.exp(-profile.engineResponse * dt));
        requestedDrive = Math.abs(throttle) > 0.01 ? car.engineDrive : 0;
      }
      // Low gear can overcome gravity immediately on an ordinary hill start,
      // including recovery from rollback. Terrain traction/fade still limits it.
      if (throttle > 0 && forwardGrade > 0 && requestedDrive >= 0) requestedDrive +=
        Math.min(14, forwardGrade * 28 * 1.2) * (1 - clamp(Math.max(0, forward) / 15, 0, 1)) * throttle * profile.heavyFactor;
    }
    if (handbrake && !hovering) requestedDrive = Math.abs(forward) > 0.25 ? -Math.sign(forward) * 24 * (1 - (profile.heavyFactor || 0) * 0.65) : 0;
    const terrain = getTerrainForces(forwardGrade, lateralGrade, requestedDrive, hovering);
    gravityForward = terrain.forward; gravityLateral = terrain.lateral;
    // Drag and gravity are external forces, not part of the tire budget.
    drag = (options.aeroDrag ?? (hovering ? 0.0068 : profile.aeroDrag ?? 0.0088)) * forward * Math.abs(forward)
      + (options.rollingDrag ?? (hovering ? 0.24 : Math.abs(throttle) < 0.05 ? profile.coastDrag ?? 0.55 : profile.poweredDrag ?? 0.14)) * forward;
    const lateralDemand = -lateral * (hovering ? 3.1 : profile.lateralRecovery) * terrain.grip;
    if (hovering) {
      appliedDrive = terrain.drive; appliedLateral = lateralDemand;
    } else {
      solveTireForces(tires, profile, terrain.drive, lateralDemand, terrain.grip, handbrake, terrain.drive * forward < -0.1, avoidBonus);
      appliedDrive = tires.drive;
      appliedLateral = tires.lateral;
      usage = tires.gripUsage;
    }
    car.vx += (fx * (appliedDrive - drag + gravityForward) + rx * (appliedLateral + gravityLateral)) * dt;
    car.vz += (fz * (appliedDrive - drag + gravityForward) + rz * (appliedLateral + gravityLateral)) * dt;
    if (handbrake && !hovering && forward * (car.vx * fx + car.vz * fz) < 0) {
      const overshoot = car.vx * fx + car.vz * fz;
      car.vx -= fx * overshoot; car.vz -= fz * overshoot;
    }
    if (Math.abs(throttle) < 0.05 && Math.hypot(car.vx, car.vz) < 0.12 && Math.hypot(forwardGrade, lateralGrade) < 0.04) {
      car.vx = 0; car.vz = 0;
    }
  } else {
    // No tire force in the air and no steering-induced rotation of momentum.
    const decay = Math.exp(-0.18 * dt);
    car.vx *= decay; car.vz *= decay;
  }
  const smoothing = 1 - Math.exp(-8 * dt);
  car.longitudinalAccel = (car.longitudinalAccel || 0) + (appliedDrive - drag - (car.longitudinalAccel || 0)) * smoothing;
  car.lateralAccel = (car.lateralAccel || 0) + (appliedLateral - (car.lateralAccel || 0)) * smoothing;
  const result = car.handling || (car.handling = {});
  result.forwardSpeed = car.vx * fx + car.vz * fz;
  result.lateralSpeed = car.vx * rx + car.vz * rz;
  result.slip = Math.atan2(result.lateralSpeed, Math.max(Math.abs(result.forwardSpeed), 1));
  result.gripUsage = usage;
  result.steeringAngle = steeringAngle;
  result.tires = tires;
  car.speed = Math.hypot(car.vx, car.vz) * (result.forwardSpeed >= -0.2 ? 1 : -1);
  return result;
}
