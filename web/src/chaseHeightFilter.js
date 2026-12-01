// Filter small suspension movement without delaying jumps or large climbs.
export class ChaseHeightFilter {
  constructor() { this.height = null; }
  update(height, dt, { grounded = true, reset = false } = {}) {
    if (reset || this.height === null || Math.abs(height - this.height) > 8) {
      this.height = height;
    } else {
      const error = height - this.height;
      if (Math.abs(error) > 0.025) {
        const rate = !grounded || Math.abs(error) > 1 ? 8 : 3.2;
        this.height += (error - Math.sign(error) * (grounded ? 0.025 : 0)) * (1 - Math.exp(-rate * Math.max(0, dt)));
      }
    }
    return this.height;
  }
}
