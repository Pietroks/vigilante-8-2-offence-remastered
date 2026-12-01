const fields = ['x', 'y', 'z', 'yaw', 'pitch', 'roll'];
export class PoseInterpolation {
  constructor() { this.previous = {}; this.current = {}; this.output = {}; this.ready = false; }
  begin(car) {
    for (const key of fields) this.previous[key] = car[key];
  }
  end(car) {
    for (const key of fields) this.current[key] = car[key];
    this.ready = true;
  }
  sample(car, alpha) {
    const p = this.previous, c = this.current, out = this.output;
    const movedOutsideStep = Math.hypot(car.x - c.x, car.y - c.y, car.z - c.z) > 0.001;
    const teleported = Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z) > 8;
    const t = Math.max(0, Math.min(1, alpha));
    for (const key of fields) {
      if (!this.ready || movedOutsideStep || teleported) out[key] = car[key];
      else {
        const delta = key === 'yaw' ? Math.atan2(Math.sin(c[key] - p[key]), Math.cos(c[key] - p[key])) : c[key] - p[key];
        out[key] = p[key] + delta * t;
      }
    }
    return out;
  }
}
