export class BenchmarkRecorder {
  constructor({ warmup = 5, duration = 25 } = {}) {
    this.warmup = warmup; this.duration = duration;
    this.elapsed = 0; this.seconds = 0; this.frames = []; this.errors = [];
    this.sampleCount = 0; this.movingFrames = 0;
  }
  record(dt, snapshot) {
    if (!(dt > 0) || !Number.isFinite(dt)) return false;
    this.elapsed += dt;
    if (this.elapsed <= this.warmup + 1e-9) return false;
    this.seconds += dt;
    this.sampleCount++;
    if (snapshot.speedKmh > 5) this.movingFrames++;
    if (this.frames.length < 20000) this.frames.push({ ms: dt * 1000, ...snapshot });
    return this.seconds >= this.duration;
  }
  report() {
    const frames = this.frames, sorted = frames.map(f => f.ms).sort((a, b) => a - b);
    const mean = key => frames.length ? frames.reduce((s, f) => s + (f[key] || 0), 0) / frames.length : null;
    return {
      schema: 1, test: 'local-browser-scripted-driving', measuredSeconds: this.seconds,
      samples: this.sampleCount, storedSamples: frames.length,
      fps: this.sampleCount && this.seconds ? +(this.sampleCount / this.seconds).toFixed(1) : null,
      p95Ms: sorted.length ? +sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(2) : null,
      maxFrameMs: sorted.length ? sorted[sorted.length - 1] : null,
      averageSpeedKmh: mean('speedKmh'), drawCalls: mean('drawCalls'), triangles: mean('triangles'),
      movingFrames: this.movingFrames,
      first: frames[0] || null, last: frames.at(-1) || null, errors: this.errors,
      limitation: 'Scripted driving and runtime checks; not a subjective handling or visual-quality evaluation.',
    };
  }
}

export function createBrowserBenchmark() {
  if (!['127.0.0.1', 'localhost'].includes(location.hostname) || new URLSearchParams(location.search).get('benchmark') !== '1') return null;
  const specialStress = new URLSearchParams(location.search).get('benchmark_specials') === '1';
  const recorder = new BenchmarkRecorder({ duration: specialStress ? 40 : 25 });
  let ready = false, done = false, keys = null, environment = {}, screenshot = null;
  let banner = null, api = null, nextSpecial = 0;
  const status = message => {
    if (!banner) {
      banner = document.createElement('div');
      banner.style.cssText = 'position:fixed;z-index:9999;top:88px;right:20px;padding:12px;background:#101820ee;color:#fff;font:14px monospace;max-width:420px;pointer-events:none';
      banner.setAttribute('role', 'status');
      document.body.appendChild(banner);
    }
    banner.textContent = message;
  };
  const clearKeys = () => {
    if (keys) for (const code of ['keyw', 'keys', 'keya', 'keyd', 'space', 'shiftleft']) keys[code] = false;
  };
  const originalError = console.error;
  const errorListener = event => {
    recorder.errors.push(String(event.message || event.reason?.message || event.reason || 'Erro de execução').slice(0, 2000));
    finish('runtime-error');
  };
  const escapeListener = event => { if (event.code === 'Escape') finish('cancelled'); };
  async function finish(outcome = 'completed') {
    if (done) return;
    done = true; clearKeys();
    window.removeEventListener('error', errorListener);
    window.removeEventListener('unhandledrejection', errorListener);
    window.removeEventListener('keydown', escapeListener);
    console.error = originalError;
    const report = { ...recorder.report(), outcome, environment, screenshot, exercisedSpecials: nextSpecial,
      page: location.pathname + location.search, createdAt: new Date().toISOString() };
    window.__V8_BENCHMARK_REPORT = report;
    status(`Teste ${outcome}: ${report.fps ?? '—'} FPS médios; ${report.errors.length} erros. Enviando relatório local…`);
    try {
      const response = await fetch('http://127.0.0.1:5174/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      status(`Teste ${outcome}: ${report.fps ?? '—'} FPS médios; p95 ${report.p95Ms ?? '—'} ms; ${report.errors.length} erros. Relatório salvo localmente.`);
    } catch {
      status(`Teste ${outcome}: ${report.fps ?? '—'} FPS médios. Relatório disponível em window.__V8_BENCHMARK_REPORT; coletor local indisponível.`);
    }
  }
  window.addEventListener('error', errorListener);
  window.addEventListener('unhandledrejection', errorListener);
  window.addEventListener('keydown', escapeListener);
  console.error = (...args) => {
    originalError.apply(console, args);
    recorder.errors.push(args.map(a => String(a)).join(' ').slice(0, 2000));
    finish('console-error');
  };
  return {
    get finished() { return done; },
    start(gameApi, context = {}) {
      api = gameApi;
      if (done) return;
      environment = context;
      keys = api.arenaState.keys;
      // This opt-in test tab must never persist pickups, kills or upgrades
      // collected by scripted input, even after finishing or cancellation.
      api.combatSystem.savePlayerProgress = () => {};
      ready = true;
      status(`Teste automático local: 5 s de aquecimento + ${recorder.duration} s de condução${specialStress ? ' e especiais' : ''}. Mantenha a aba visível. ESC cancela.`);
    },
    input() {
      if (!ready || done) return;
      clearKeys();
      if (recorder.elapsed < recorder.warmup) return;
      const time = Math.max(0, recorder.elapsed - recorder.warmup);
      if (specialStress && nextSpecial < 18 && time >= nextSpecial * 2) {
        const index = nextSpecial++;
        api.exerciseSpecial(index);
      }
      if (time < 8) keys.keyw = true;
      else if (time < 12) keys.keys = true;
      else if (time < 18) { keys.keyw = true; keys.keya = true; }
      else if (time < 22) { keys.space = true; keys.keyd = true; }
    },
    fail(message) {
      recorder.errors.push(String(message));
      finish('runtime-error');
    },
    frame(dt, snapshot, capture) {
      if (!ready || done) return;
      if (!screenshot && recorder.seconds >= 10 && capture) {
        try { screenshot = capture(); } catch { /* Capture failure does not invalidate frame timings. */ }
      }
      if (recorder.record(dt, snapshot)) finish();
    },
  };
}
