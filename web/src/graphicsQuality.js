export const QUALITY_PRESETS = Object.freeze({
  balanced: { label: 'Equilibrado', dpr: 1, minDpr: 0.9, maxPixels: 2073600, shadows: true, bloom: true, gtao: false, lights: 1, particles: 0.6, anisotropy: 8 },
  ultra: { label: 'Ultra', dpr: 1.75, minDpr: 1.75, maxPixels: 8294400, shadows: true, bloom: true, gtao: true, lights: 3, particles: 1, anisotropy: 16 },
  high: { label: 'Alto', dpr: 1.25, minDpr: 1.25, maxPixels: 3686400, shadows: true, bloom: true, gtao: false, lights: 2, particles: 0.85, anisotropy: 8 },
  medium: { label: 'Médio', dpr: 1, minDpr: 1, maxPixels: 2073600, shadows: true, bloom: true, gtao: false, lights: 1, particles: 0.45, anisotropy: 4 },
  low: { label: 'Leve', dpr: 0.85, minDpr: 0.85, maxPixels: 1048576, shadows: false, bloom: false, gtao: false, lights: 0, particles: 0.25, anisotropy: 2 },
});

export function getQualitySettings(preset) { return QUALITY_PRESETS[preset] || QUALITY_PRESETS.balanced; }

export function getRenderPixelRatio(preset, width, height, deviceDpr = 1, adaptiveScale = 1) {
  const q = getQualitySettings(preset);
  const cap = Math.min(deviceDpr, q.dpr, Math.sqrt(q.maxPixels / Math.max(1, width * height)));
  return cap * (preset === 'balanced' ? Math.max(q.minDpr, Math.min(1, adaptiveScale)) : 1);
}

// Favor image clarity around a 30 FPS budget on integrated graphics.
// Slow recovery and a dead band prevent visible resolution pumping.
export class AdaptiveResolution {
  constructor() { this.reset(); }
  reset() { this.scale = 1; this.seconds = 0; this.frames = 0; this.warmup = 4; this.goodWindows = 0; }
  sample(seconds) {
    if (!(seconds > 0) || seconds > 0.25) return false;
    if (this.warmup > 0) { this.warmup -= seconds; return false; }
    this.seconds += seconds; this.frames++;
    if (this.seconds < 2) return false;
    const ms = this.seconds * 1000 / this.frames;
    this.seconds = 0; this.frames = 0;
    const previous = this.scale;
    if (ms > 36) {
      this.scale = Math.max(QUALITY_PRESETS.balanced.minDpr, +(this.scale - 0.04).toFixed(2));
      this.goodWindows = 0;
    } else if (ms < 30) {
      if (++this.goodWindows >= 3) {
        this.scale = Math.min(1, +(this.scale + 0.04).toFixed(2));
        this.goodWindows = 0;
      }
    } else this.goodWindows = 0;
    return previous !== this.scale;
  }
}
