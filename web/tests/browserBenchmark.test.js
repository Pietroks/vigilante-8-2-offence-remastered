import test from 'node:test';
import assert from 'node:assert/strict';
import { BenchmarkRecorder } from '../src/browserBenchmark.js';

test('browser recorder excludes warmup and measures 60 rendered frames per second', () => {
  const recorder = new BenchmarkRecorder({ warmup: 1, duration: 2 });
  for (let i = 0; i < 60; i++) recorder.record(1 / 60, { speedKmh: 30 });
  // Floating point may put the last warmup frame just past the boundary.
  const start = recorder.frames.length;
  for (let i = 0; i < 120; i++) recorder.record(1 / 60, { speedKmh: 30 });
  assert.equal(recorder.frames.length - start, 120);
  assert.equal(recorder.report().fps, 60);
});

test('a real long frame lowers the measured FPS and remains in the report', () => {
  const recorder = new BenchmarkRecorder({ warmup: 0 });
  for (let i = 0; i < 60; i++) recorder.record(1 / 60, { speedKmh: 0 });
  recorder.record(1, { speedKmh: 0 });
  const report = recorder.report();
  assert.equal(report.fps, 30.5);
  assert.equal(report.maxFrameMs, 1000);
  assert.equal(report.movingFrames, 0);
});

test('no rendered frames cannot be reported as measured FPS', () => {
  const recorder = new BenchmarkRecorder();
  recorder.record(NaN, {}); recorder.record(0, {});
  assert.equal(recorder.report().fps, null);
  assert.equal(recorder.report().samples, 0);
});

test('the storage cap cannot inflate or lower FPS from the full frame count', () => {
  const recorder = new BenchmarkRecorder({ warmup: 0 });
  for (let i = 0; i < 20010; i++) recorder.record(0.001, { speedKmh: 10 });
  assert.equal(recorder.report().samples, 20010);
  assert.equal(recorder.report().storedSamples, 20000);
  assert.equal(recorder.report().fps, 1000);
});
