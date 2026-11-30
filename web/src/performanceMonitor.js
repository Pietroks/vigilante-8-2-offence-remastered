export class PerformanceMonitor {
  constructor(capacity = 180) {
    this.capacity = capacity;
    this.frames = [];
    this.cursor = 0;
  }

  record(seconds, cpuMs, calls, triangles) {
    if (!(seconds > 0) || !Number.isFinite(seconds)) return;
    this.frames[this.cursor] = { ms: seconds * 1000, cpuMs, calls, triangles };
    this.cursor = (this.cursor + 1) % this.capacity;
  }

  reset() { this.frames = []; this.cursor = 0; }

  summary() {
    if (!this.frames.length) return null;
    const mean = (key) => this.frames.reduce((sum, f) => sum + f[key], 0) / this.frames.length;
    const sorted = this.frames.map((f) => f.ms).sort((a, b) => a - b);
    return {
      samples: this.frames.length,
      fps: Math.round(1000 / mean('ms')),
      frameMs: +mean('ms').toFixed(1),
      p95Ms: +sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(1),
      cpuMs: +mean('cpuMs').toFixed(1),
      drawCalls: Math.round(mean('calls')),
      triangles: Math.round(mean('triangles')),
    };
  }
}
