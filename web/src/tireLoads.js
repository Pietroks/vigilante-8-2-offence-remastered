const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Loads are fractions of static vehicle weight. Keep the actual spring load
// distribution, then add the inertial redistribution. Missing contacts never
// receive load; normalization cannot manufacture additional total grip.
export function updateTireLoads(car, profile) {
  const state = car.tireState || (car.tireState = {
    loads: new Float64Array(4), usage: new Float64Array(4),
    driveForces: new Float64Array(4), sideForces: new Float64Array(4), front: 0.5, rear: 0.5,
    frontSlip: 0, rearSlip: 0,
  });
  const points = car.suspension?.points;
  const support = clamp(car.wheelSupport ?? 1, 0, 1);
  let springTotal = 0;
  if (points) for (const p of points) springTotal += Math.max(0, p.load);
  const longitudinal = clamp((car.longitudinalAccel || 0) * profile.centerHeight / (26 * profile.wheelbase), -0.22, 0.22);
  const lateral = clamp((car.lateralAccel || 0) * profile.centerHeight / (26 * profile.halfWidth * 1.6), -0.35, 0.35);
  let total = 0;
  for (let i = 0; i < 4; i++) {
    const base = points ? (springTotal > 0 ? Math.max(0, points[i].load) / springTotal * support : 0) : support / 4;
    const contact = points ? points[i].load > 0 : support > 0;
    const transfer = (i < 2 ? -longitudinal : longitudinal) / 2 + (i % 2 === 0 ? lateral : -lateral) / 2;
    state.loads[i] = contact ? Math.max(0, base + transfer * support) : 0;
    total += state.loads[i];
  }
  for (let i = 0; i < 4; i++) state.loads[i] *= total > 0 ? support / total : 0;
  state.front = state.loads[0] + state.loads[1];
  state.rear = state.loads[2] + state.loads[3];
  return state;
}

// Each tire gets its own ellipse. Concentrating weight on fewer tires reduces
// total cornering capacity (load sensitivity); braking favors the front axle,
// while the handbrake acts on the rear axle and reduces rear lateral grip.
export function solveTireForces(state, profile, drive, lateral, terrainGrip, handbrake, braking, avoidBonus = 0) {
  let forceDrive = 0, forceLateral = 0, usage = 0, frontSide = 0, rearSide = 0;
  const frontBias = handbrake ? 0 : braking ? profile.brakeBias : 0.5;
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    const capacity = Math.pow(state.loads[i] * 4, 0.88) / 4 * terrainGrip;
    const wantedDrive = drive * (front ? frontBias : 1 - frontBias) / 2;
    const wantedSide = lateral / 4;
    if (capacity <= 1e-9) {
      state.usage[i] = 0; state.driveForces[i] = 0; state.sideForces[i] = 0;
      continue;
    }
    const longLimit = profile.longitudinalGrip * capacity;
    const sideLimit = profile.lateralGrip * (1 + avoidBonus * 0.018) * capacity * (handbrake && !front ? 0.22 : 1);
    const demand = Math.hypot(wantedDrive / longLimit, wantedSide / sideLimit);
    const scale = 1 / Math.max(1, demand);
    state.driveForces[i] = wantedDrive * scale;
    state.sideForces[i] = wantedSide * scale;
    forceDrive += wantedDrive * scale;
    forceLateral += wantedSide * scale;
    if (front) frontSide += Math.abs(wantedSide * scale); else rearSide += Math.abs(wantedSide * scale);
    state.usage[i] = Math.min(1, demand);
    usage = Math.max(usage, state.usage[i]);
  }
  const sideDemand = Math.abs(lateral) / 2;
  state.frontSlip = sideDemand > 0.01 ? clamp(1 - frontSide / sideDemand, 0, 1) : 0;
  state.rearSlip = sideDemand > 0.01 ? clamp(1 - rearSide / sideDemand, 0, 1) : 0;
  state.drive = forceDrive; state.lateral = forceLateral; state.gripUsage = usage;
  return state;
}
