const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angle = v => Math.atan2(Math.sin(v), Math.cos(v));

// Remaster tactical preferences, not claims about the original PS1 AI code.
const RANGES = { tantrum: 38, wheel_fortune: 32, sidecar: 20, hook: 22,
  thunder: 65, abduction: 36, laser: 85, lemming: 70, smog: 12,
  lightning: 48, riptide: 28, photon: 55, lunar: 5, scrap: 5,
  timewarp: 28, disruptor: 48, railgun: 75, tomahawk: 45 };
export function chooseAIRoster(vehicles, playerIndex, count = 4, random = Math.random) {
  const candidates = vehicles.map((v, index) => ({ v, index })).filter(c => c.index !== playerIndex);
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  const chosen = [];
  for (const predicate of [c => c.v.raw_stats?.mass >= 12000, c => c.v.raw_stats?.avoidance >= 140, () => true, () => true]) {
    if (chosen.length >= count) break;
    const candidate = candidates.find(c => !chosen.includes(c.index) && predicate(c));
    if (candidate) chosen.push(candidate.index);
  }
  for (const c of candidates) if (chosen.length < count && !chosen.includes(c.index)) chosen.push(c.index);
  return chosen;
}
export function getAIDriverProfile(stats, special = {}) {
  const range = RANGES[special.style] ?? 40;
  return {
    preferredRange: range,
    reactionSeconds: 0.7 + (1 - stats.avdNorm) * 0.25,
    cornerMargin: 0.68 + stats.avdNorm * 0.12,
    ramChance: clamp(0.15 + (stats.mass - 0.55) * 0.2 + (range < 30 ? 0.16 : -0.08), 0.06, 0.62),
    disengageSeconds: 1.6 + stats.mass * 0.55,
    specialMinRange: ['smog', 'hook', 'scrap', 'lunar', 'riptide'].includes(special.style) ? 0 : 8,
    specialMaxRange: Math.min(110, range * 1.65),
  };
}

export function planRoadWaypoint(ax, az, tx, tz, graph, { speed = 0, sampleHeight, blockedEdges } = {}) {
  const nodes = graph?.nodes, adj = graph?.adj;
  if (!nodes || nodes.length < 2 || !adj) return null;
  const nearest = (x, z) => {
    let index = -1, distance = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const d = Math.hypot(nodes[i].x - x, nodes[i].z - z);
      if (d < distance) { index = i; distance = d; }
    }
    return index;
  };
  const start = nearest(ax, az), goal = nearest(tx, tz);
  if (start < 0 || goal < 0 || start === goal) return null;
  const distance = new Float64Array(nodes.length).fill(Infinity);
  const parent = new Int32Array(nodes.length).fill(-1), visited = new Uint8Array(nodes.length);
  const heights = sampleHeight ? nodes.map(n => sampleHeight(n.x, n.z)) : nodes.map(n => n.y ?? 0);
  distance[start] = 0;
  for (let iteration = 0; iteration < nodes.length; iteration++) {
    let current = -1;
    for (let i = 0; i < nodes.length; i++) if (!visited[i] && Number.isFinite(distance[i]) && (current < 0 || distance[i] < distance[current])) current = i;
    if (current < 0) return null;
    if (current === goal) break;
    visited[current] = 1;
    for (const next of adj[current] || []) {
      if (!Number.isInteger(next) || !nodes[next] || visited[next]) continue;
      const key = `${Math.min(current, next)}:${Math.max(current, next)}`;
      if (blockedEdges?.has(key)) continue;
      const length = Math.hypot(nodes[next].x - nodes[current].x, nodes[next].z - nodes[current].z);
      const grade = Math.abs(heights[next] - heights[current]) / Math.max(length, 1);
      if (grade > 0.7) continue;
      const cost = length * (1 + grade * grade * 3);
      if (distance[current] + cost < distance[next]) { distance[next] = distance[current] + cost; parent[next] = current; }
    }
  }
  if (parent[goal] < 0) return null;
  const path = [goal];
  while (path.at(-1) !== start) path.push(parent[path.at(-1)]);
  path.reverse();
  let pick = 1;
  if (path.length > 2 && Math.hypot(nodes[path[1]].x - ax, nodes[path[1]].z - az) < Math.max(5, speed * 0.25)) pick++;
  return { ...nodes[path[pick]], next: nodes[path[pick + 1]] || { x: tx, z: tz },
    fromIndex: path[pick - 1], nodeIndex: path[pick], routeCost: distance[goal] };
}

export function assistAIDriving(car, profile, driver, desiredYaw, desiredSpeed, dt, options = {}) {
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  const forward = car.vx * fx + car.vz * fz;
  const lateral = car.vx * fz - car.vz * fx;
  const speed = Math.hypot(car.vx, car.vz);
  const slip = Math.atan2(lateral, Math.max(Math.abs(forward), 3));
  const frontSlip = car.tireState?.frontSlip || 0;
  const availableSide = profile.lateralGrip * driver.cornerMargin * Math.max(0.35, 1 - frontSlip * 0.5);
  const brakeLimit = Math.max(7, Math.min(profile.longitudinalGrip * 0.68, 46 * (profile.brakeScale ?? 1) * .85) + Math.min(0, options.forwardGrade || 0) * 26);
  let targetSpeed = desiredSpeed;
  if (desiredSpeed > 0) {
    const distance = Math.max(8, options.lookDistance ?? speed * driver.reactionSeconds);
    const curvature = 2 * Math.abs(Math.sin(angle(desiredYaw - car.yaw))) / distance;
    if (curvature > 0.001) targetSpeed = Math.min(targetSpeed, Math.sqrt(availableSide / curvature));
    const waypoint = options.waypoint;
    if (waypoint?.next) {
      const nearYaw = Math.atan2(waypoint.x - car.x, waypoint.z - car.z);
      const farYaw = Math.atan2(waypoint.next.x - waypoint.x, waypoint.next.z - waypoint.z);
      const bend = Math.abs(angle(farYaw - nearYaw));
      const cornerSpeed = Math.sqrt(availableSide / Math.max(0.001, 2 * Math.sin(bend / 2) / Math.max(profile.wheelbase * 2, 8)));
      const ahead = Math.hypot(waypoint.x - car.x, waypoint.z - car.z);
      targetSpeed = Math.min(targetSpeed, Math.sqrt(cornerSpeed * cornerSpeed + 2 * brakeLimit * Math.max(0, ahead - 6)));
    }
    if (Number.isFinite(options.obstacleDistance)) targetSpeed = Math.min(targetSpeed, Math.sqrt(2 * brakeLimit * Math.max(0, options.obstacleDistance - 4)));
  }
  if (desiredSpeed >= 0 && speed > 9 && Math.abs(slip) > 0.28) car.drivingRecovery = 0.6;
  else car.drivingRecovery = Math.max(0, (car.drivingRecovery || 0) - dt);
  if (speed < 6 || Math.abs(slip) < 0.1) car.drivingRecovery = 0;
  const recovering = desiredSpeed >= 0 && car.drivingRecovery > 0;
  if (recovering) targetSpeed = Math.min(targetSpeed, Math.max(5, Math.abs(forward) * 0.72));
  const polarity = forward < -0.5 || desiredSpeed < 0 ? -1 : 1;
  const steer = clamp(angle(desiredYaw - car.yaw) * 2.15 * polarity + (recovering ? slip * 1.6 : 0), -1, 1);
  return { speed: targetSpeed, steer, recovering, accelerationScale: recovering ? 0.35 : 1, brakeLimit };
}
