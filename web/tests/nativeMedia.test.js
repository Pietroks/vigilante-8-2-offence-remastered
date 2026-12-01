import test from 'node:test';
import assert from 'node:assert/strict';
import { NativeMediaPlayer } from '../src/nativeMedia.js';
import { ArenaAudioEngine } from '../src/arenaAudio.js';
import { readFileSync } from 'node:fs';
import { VEHICLE_SPECIALS } from '../src/arenaCombat.js';

const manifest = {
  voices: [{ vehicle_index: 0, clips: Array.from({ length: 6 }, (_, channel) => ({
    channel, outcome: channel % 2 ? 'loss' : 'win', file: `assets/voice_${channel}.mp3`,
  })) }], videos: [],
};
function fixture(fetcher = async () => ({ ok: true, json: async () => manifest })) {
  const audio = [];
  const engine = { muted: false, sfxVolume: 0.8, mixes: [], setMediaMix(kind) { this.mixes.push(kind); } };
  const p = new NativeMediaPlayer({ audioEngine: engine, fetcher, random: () => 0.9, createAudio: () => {
    const a = { paused: true, src: '', play() { this.paused = false; return Promise.resolve(); },
      pause() { this.paused = true; }, removeAttribute() { this.src = ''; }, load() {} };
    audio.push(a); return a;
  } });
  return { p, engine, audio };
}

test('media is not fetched until requested and Quest victory/defeat use native channel parity', async () => {
  let requests = 0;
  const { p, audio } = fixture(async () => { requests++; return { ok: true, json: async () => manifest }; });
  assert.equal(requests, 0);
  assert.equal(await p.playOutcomeVoice(0, true), true);
  assert.equal(audio[0].src, '/assets/voice_4.mp3');
  assert.equal(await p.playOutcomeVoice(0, false), true);
  assert.equal(audio[0].paused, true);
  assert.equal(audio[1].src, '/assets/voice_5.mp3');
  assert.equal(requests, 1);
});

test('restarting or switching vehicle while the catalog loads cancels a stale voice', async () => {
  let respond;
  const { p, audio } = fixture(() => new Promise((resolve) => { respond = resolve; }));
  const playback = p.playOutcomeVoice(0, true);
  p.stopVoice();
  respond({ ok: true, json: async () => manifest });
  assert.equal(await playback, false);
  assert.equal(audio.length, 0);
});

test('mute, cinema and unavailable pilots do not start dialogue', async () => {
  const { p, engine, audio } = fixture();
  engine.muted = true;
  assert.equal(await p.playOutcomeVoice(0, true), false);
  engine.muted = false; p.isOpen = true;
  assert.equal(await p.playOutcomeVoice(0, true), false);
  p.isOpen = false;
  assert.equal(await p.playOutcomeVoice(17, true), false);
  assert.equal(audio.length, 0);
});

test('ending or failed playback restores the music mix and mute updates live playback', async () => {
  const { p, engine, audio } = fixture();
  await p.playOutcomeVoice(0, true);
  assert.equal(engine.mixes.at(-1), 'voice');
  engine.muted = true; engine.onMuteChanged();
  assert.equal(audio[0].muted, true);
  audio[0].onended();
  assert.equal(engine.mixes.at(-1), null);
  assert.equal(p.voice, null);
  engine.muted = false;
  p.createAudio = () => ({ play: () => Promise.reject(Error('autoplay blocked')), pause() {}, removeAttribute() {}, load() {} });
  assert.equal(await p.playOutcomeVoice(0, true), false);
  assert.equal(engine.mixes.at(-1), null);
});

test('a failed catalog request can be retried and never escapes as an unhandled rejection', async () => {
  let attempts = 0;
  const { p } = fixture(async () => { if (++attempts === 1) throw Error('offline'); return { ok: true, json: async () => manifest }; });
  assert.equal(await p.playOutcomeVoice(0, true), false);
  assert.equal(await p.playOutcomeVoice(0, true), true);
});

test('cinema mixing preserves the user mute/music preferences and restores the selected track level', () => {
  const e = Object.create(ArenaAudioEngine.prototype);
  Object.assign(e, { musicVolume: 0.4, muted: false, musicEnabled: true, currentTrackId: 'a',
    manifest: { music: [{ id: 'a', level: 0.22 }] }, musicEl: {} });
  e.setMediaMix('voice'); assert.equal(e.musicEl.volume, 0.036);
  e.setMediaMix('video'); assert.equal(e.musicEl.muted, true); assert.equal(e.muted, false);
  e.musicEnabled = false; e.setMediaMix(null);
  assert.equal(e.musicEl.muted, true); assert.equal(e.musicEl.volume, 0.2);
});

test('cinema waits for explicit play, pauses the game and releases the video on close', async () => {
  const catalog = { ...manifest, videos: [{ id: 'intro', label: 'Introdução', file: 'assets/intro.mp4' }] };
  const { p, engine } = fixture(async () => ({ ok: true, json: async () => catalog }));
  const handlers = {};
  const video = { src: '', play: async () => {}, pause() {}, load() {},
    removeAttribute() { this.src = ''; }, addEventListener() {} };
  const selector = { value: '', ownerDocument: { createElement: () => ({}) }, replaceChildren() {}, appendChild() {}, addEventListener() {} };
  const status = { textContent: '' };
  const button = { addEventListener() {} };
  const dialog = { showModal() {}, querySelector: (q) => q === 'video' ? video : q === 'select' ? selector : q === '[role="status"]' ? status : button,
    addEventListener: (event, fn) => { handlers[event] = fn; } };
  const pauses = []; p.onPauseChange = (paused) => pauses.push(paused);
  p.bindDialog(dialog);
  await p.openCinema();
  assert.equal(p.isOpen, true); assert.equal(video.src, '');
  assert.deepEqual(pauses, [true]); assert.equal(engine.mixes.at(-1), 'video');
  await p.playSelectedVideo(); assert.equal(video.src, '/assets/intro.mp4');
  handlers.close();
  assert.equal(p.isOpen, false); assert.equal(video.src, '');
  assert.deepEqual(pauses, [true, false]); assert.equal(engine.mixes.at(-1), null);
});

test('special trigger plays native launch samples without mixing later impacts or scheduling stray sounds', () => {
  const manifest = JSON.parse(readFileSync(new URL('../public/assets/audio/audio_manifest.json', import.meta.url)));
  const e = Object.create(ArenaAudioEngine.prototype);
  const sounds = [], shared = [];
  Object.assign(e, { manifest, _playUrl: (url, options) => sounds.push([url, options]), playShared: (key) => shared.push(key) });
  for (const [index, expected] of [[0, [3]], [5, [4]], [13, [4]], [8, []]]) {
    sounds.length = 0; shared.length = 0;
    e.playVehicleSpecial(index, 1, 2, 3, true);
    const vehicle = manifest.vehicles[index];
    assert.deepEqual(sounds.map(([url]) => url), [vehicle.taunt.file, ...expected.map((id) => vehicle.samples[id].file)].map((url) => `/${url}`));
    assert.deepEqual(shared, []);
  }
});

test('all eighteen special names match the original pilot profiles displayed by the garage', () => {
  const presentation = JSON.parse(readFileSync(new URL('../public/assets/presentation/manifest.json', import.meta.url)));
  assert.equal(VEHICLE_SPECIALS.length, 18);
  assert.deepEqual(VEHICLE_SPECIALS.map((s) => s.name), presentation.pilots.map((p) => p.special_name));
  assert.equal(VEHICLE_SPECIALS[1].name, "Wheel O' Fortune");
  assert.equal(VEHICLE_SPECIALS[14].name, 'Hard Time');
});

test('Wheel O Fortune uses its native variant-dependent impact sound', () => {
  const manifest = JSON.parse(readFileSync(new URL('../public/assets/audio/audio_manifest.json', import.meta.url)));
  const e = Object.create(ArenaAudioEngine.prototype); const sounds = [], shared = [];
  Object.assign(e, { manifest, _playUrl: (url) => sounds.push(url), playShared: (key) => shared.push(key) });
  e.playWheelFortuneImpact(false, 1, 2, 3);
  assert.deepEqual(shared, ['missile_whoosh']); assert.deepEqual(sounds, []);
  e.playWheelFortuneImpact(true, 1, 2, 3);
  assert.deepEqual(sounds, [`/${manifest.vehicles[1].samples['4'].file}`]);
});

test('an aborted old movie play cannot overwrite the newly selected scene status', async () => {
  const { p } = fixture();
  let rejectOld;
  p.isOpen = true;
  p.manifest = { voices: [], videos: [{ id: 'old', label: 'Cena anterior', file: 'assets/old.mp4' }, { id: 'new', label: 'Nova cena', file: 'assets/new.mp4' }] };
  p.selector = { value: 'old' }; p.status = { textContent: '' };
  let plays = 0;
  p.video = { pause() {}, removeAttribute() {}, load() {}, play() { return ++plays === 1 ? new Promise((resolve, reject) => { rejectOld = reject; }) : Promise.resolve(); } };
  const pending = p.playSelectedVideo();
  p.selector.value = 'new';
  await p.playSelectedVideo();
  rejectOld(Error('interrupted by new source'));
  await pending;
  assert.equal(p.status.textContent, 'Nova cena');
  assert.equal(p.video.src, '/assets/new.mp4');
});
