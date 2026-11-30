// Fixed simulation steps keep driving/combat stable without hiding slow frames.
// A bounded catch-up prevents tab suspension from simulating minutes of combat.
export class FrameTiming {
  constructor({ step = 1 / 60, maxCatchUp = 0.25 } = {}) {
    this.step = step;
    this.maxCatchUp = maxCatchUp;
    this.accumulator = 0;
    this.elapsed = 0;
    this.fpsSeconds = 0;
    this.fpsFrames = 0;
    this.fps = null;
  }

  reset() {
    this.accumulator = 0;
    this.fpsSeconds = 0;
    this.fpsFrames = 0;
  }

  advance(realDelta, timeScale, simulate) {
    const seconds = Number.isFinite(realDelta) ? Math.max(0, realDelta) : 0;
    this.fpsSeconds += seconds;
    this.fpsFrames++;
    if (this.fpsSeconds >= 0.45) {
      this.fps = Math.round(this.fpsFrames / this.fpsSeconds);
      this.fpsSeconds = 0;
      this.fpsFrames = 0;
    }
    const delta = Math.min(seconds, this.maxCatchUp) * timeScale;
    this.accumulator += delta;
    while (this.accumulator + 1e-9 >= this.step) {
      this.elapsed += this.step;
      simulate(this.step, this.elapsed);
      this.accumulator = Math.max(0, this.accumulator - this.step);
    }
    return delta;
  }
}
