import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicPlaylist } from '../src/musicPlaylist.js';
import { ArenaAudioEngine } from '../src/arenaAudio.js';

const tracks = ['a', 'b', 'c'].map((id) => ({ id, file: `assets/${id}.mp3`, role: 'arena', level: 0.44 }));
test('shuffle plays all tracks once before repeating and avoids a repeated cycle boundary', () => {
  const p = new MusicPlaylist(tracks, { previousId: 'b', random: () => 0 });
  const first = p.next().id;
  assert.notEqual(first, 'b');
  const cycle = [first, p.next().id, p.next().id];
  assert.equal(new Set(cycle).size, 3);
  assert.notEqual(p.next().id, cycle[2]);
});
test('manual selection removes that track from the pending shuffle', () => {
  const p = new MusicPlaylist(tracks, { random: () => 0 });
  p.next(); p.select('a');
  assert.equal(p.next().id, 'c');
});
test('empty and single-track playlists are safe', () => {
  assert.equal(new MusicPlaylist([]).next(), null);
  const p = new MusicPlaylist([tracks[0]]);
  assert.equal(p.next(), tracks[0]); assert.equal(p.next(), tracks[0]);
});

function engine(t) {
  const previousAudio = globalThis.Audio, previousWindow = globalThis.window;
  globalThis.Audio = class {
    constructor() { this.src = ''; this.paused = true; }
    play() { this.paused = false; return Promise.resolve(); }
  };
  globalThis.window = { localStorage: { getItem: () => 'b', setItem() {} } };
  t.after(() => { globalThis.Audio = previousAudio; globalThis.window = previousWindow; });
  const e = Object.create(ArenaAudioEngine.prototype);
  Object.assign(e, { manifest: { music: [...tracks, { id: 'garage', role: 'garage', file: 'assets/garage.mp3', level: 0.38 }] },
    unlocked: true, muted: false, musicEnabled: true, musicVolume: 0.42,
    arenaPlaylist: new MusicPlaylist(tracks, { random: () => 0 }), unlock() {}, currentSceneMode: 'garage' });
  return e;
}
test('arena music advances on ended and notifies the selector', (t) => {
  const e = engine(t); let changed;
  e.onTrackChanged = (track) => { changed = track.id; };
  e.syncMusicForMode('arena');
  const first = e.currentTrackId;
  assert.equal(e.musicEl.loop, false);
  e.musicEl.onended();
  assert.notEqual(e.currentTrackId, first);
  assert.equal(changed, e.currentTrackId);
});
test('mode synchronization preserves manually selected arena music', (t) => {
  const e = engine(t); e.syncMusicForMode('arena');
  e.selectTrackById('c'); e.syncMusicForMode('arena');
  assert.equal(e.currentTrackId, 'c');
  e.syncMusicForMode('garage'); assert.equal(e.musicEl.loop, true);
  e.syncMusicForMode('arena'); assert.equal(e.musicEl.loop, false); assert.equal(e.currentTrackId, 'c');
});
test('choosing the garage theme in arena still advances to another track at its end', (t) => {
  const e = engine(t); e.syncMusicForMode('arena'); e.selectTrackById('garage');
  e.syncMusicForMode('garage'); assert.equal(e.musicEl.loop, true);
  e.syncMusicForMode('arena'); assert.equal(e.musicEl.loop, false);
  e.musicEl.onended(); assert.notEqual(e.currentTrackId, 'garage');
});
