import * as THREE from "three";
import { MusicPlaylist } from "./musicPlaylist.js";

// ---------------------------------------------------------------------------
// Vigilante 8: 2nd Offense — Authentic PS1 3D Spatial Web Audio Engine
//   Forensically mirrors SLUS_008.68 (0x8001DC0C..0x8001E8A0, 0x8003A8F0..0x8004A528)
//   and LEVELS/ROUTE66.DLL (0x00250..0x05308) exact volume levels, 4-gear RPM curves,
//   ±11% SPU pitch jitter, 3D distance rolloff & stereo panning, plus Redbook CD-DA OST!
// ---------------------------------------------------------------------------

const _tmpForward = new THREE.Vector3();
const _tmpRight = new THREE.Vector3();

export class ArenaAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.compressor = null;
    this.manifest = null;
    this.ready = false;
    this.unlocked = false;

    this.muted = false;
    this.sfxVolume = 0.86;
    this.musicVolume = 0.42;
    this.musicEnabled = true;

    this.bufferCache = new Map();     // url -> AudioBuffer
    this.loadingBuffers = new Map();  // url -> Promise<AudioBuffer|null>
    this.lastPlayTime = new Map();    // key -> performance.now()
    this.activeOneShots = 0;
    this.maxOneShots = 28;

    // Camera / Listener spatial state
    this.listenerPos = new THREE.Vector3();
    this.listenerRight = new THREE.Vector3(1, 0, 0);
    this.listenerForward = new THREE.Vector3(0, 0, -1);

    // Persistent looping voices (Player Engine, Nitro/Hover, Fire, Shield, Ambient Stage Loops, AI Engines)
    this.currentVehIdx = 0;
    this.playerEngine = { vehIdx: -1, src: null, gain: null, pitch: 0.78, gear: 0, volQ: 0.5, running: false };
    this.mgVoices = new Map(); // shooterKey -> { src, gain } (exact SLUS 0x80042C08 mono MG re-trigger!)
    this.loops = new Map(); // id -> { url, src, gain, panner, active, baseLevel }
    this.aiEngines = [];    // 2 closest spatial AI rival engines

    // Streamed Redbook CD-DA Music Player
    this.musicEl = null;
    this.currentTrackId = null;
    this.currentSceneMode = "garage";
    this.arenaTrackCursor = 0;
    this.arenaPlaylist = null;
    this.selectedArenaTrackId = null;
    this.onTrackChanged = null;
    this.skidCd = 0;
    this.prevLockState = "none";
    this.prevLockedRef = null;

    this._onGesture = this._onGesture.bind(this);
    this._bindUnlockListeners();
    this._loadManifest();
  }

  _bindUnlockListeners() {
    for (const ev of ["pointerdown", "keydown", "touchstart"]) {
      window.addEventListener(ev, this._onGesture, { passive: true });
    }
  }

  async _loadManifest() {
    try {
      const res = await fetch("/assets/audio/audio_manifest.json");
      if (!res.ok) return;
      this.manifest = await res.json();
      this.ready = true;
      // Pre-warm essential combat & UI sounds once AudioContext exists
      if (this.unlocked) {
        this._preloadCoreBuffers();
        this.syncMusicForMode(this.currentSceneMode);
      }
    } catch (err) {
      console.warn("[ArenaAudio] Failed to load audio_manifest.json:", err);
    }
  }

  _onGesture() {
    this.unlock();
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted || this.mediaMix === 'video' ? 0 : 1.0;

      // Subtle PS3-era broadcast dynamics compressor so intense 4-car battles + explosions stay punchy and never clip!
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -10;
      this.compressor.knee.value = 14;
      this.compressor.ratio.value = 3.5;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.14;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume;

      this.sfxGain.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }

    if (!this.unlocked) {
      this.unlocked = true;
      if (this.manifest) {
        this._preloadCoreBuffers();
        this.syncMusicForMode(this.currentSceneMode);
      }
      if (this.onUnlockCallback) this.onUnlockCallback();
    }
    return true;
  }

  _preloadCoreBuffers() {
    if (!this.manifest || !this.ctx) return;
    const coreKeys = [
      "mg_fire", "mg_hit_dirt", "mg_hit_metal", "mg_hit_wood",
      "rocket_fire", "homing_fire", "cannon_fire", "mortar_fire", "mine_drop", "flamer_loop",
      "exp_small", "exp_medium", "exp_large", "exp_totaled", "crate_smash", "impact_2", "impact_5",
      "tire_skid_0", "land_thud_0", "portal_warp", "weapon_pickup", "weapon_equip", "pickup_chime",
      "special_pickup", "powerup_pickup", "lock_beep", "lock_acquired", "weapon_switch",
      "building_collapse", "hover_boost_loop", "car_fire_loop", "shield_loop", "nitro_boost",
      "laser_zap", "special_beam", "missile_whoosh", "artillery_blast", "flame_burst",
    ];
    for (const k of coreKeys) {
      const m = this.manifest.shared?.[k];
      if (m) this.ensureBuffer(`/${m.file}`);
    }
    for (const m of Object.values(this.manifest.route66 || {})) {
      this.ensureBuffer(`/${m.file}`);
    }
    for (const m of Object.values(this.manifest.ui || {})) {
      this.ensureBuffer(`/${m.file}`);
    }
    // Always preload the currently selected vehicle's engine, voice taunts & special weapon SFX!
    this.preloadVehicleAudio(this.currentVehIdx);
  }

  async ensureBuffer(url) {
    if (!this.ctx || !url) return null;
    if (this.bufferCache.has(url)) return this.bufferCache.get(url);
    if (this.loadingBuffers.has(url)) return this.loadingBuffers.get(url);

    const p = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((ab) => (ab && this.ctx ? this.ctx.decodeAudioData(ab) : null))
      .then((buf) => {
        if (buf) this.bufferCache.set(url, buf);
        this.loadingBuffers.delete(url);
        return buf;
      })
      .catch(() => {
        this.loadingBuffers.delete(url);
        return null;
      });
    this.loadingBuffers.set(url, p);
    return p;
  }

  // -------------------------------------------------------------------------
  // Controls: Mute, SFX Volume, Music Toggle & Track Switch (PS1 Audio Menu!)
  // -------------------------------------------------------------------------
  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted || this.mediaMix === 'video' ? 0 : 1.0, this.ctx.currentTime, 0.03);
    }
    if (this.musicEl) {
      this.musicEl.muted = this.muted || !this.musicEnabled || this.mediaMix === 'video';
      if (!this.muted && this.musicEnabled && this.unlocked && this.musicEl.paused) {
        this.musicEl.play().catch(() => {});
      }
    }
    this.onMuteChanged?.();
  }

  setMediaMix(kind) {
    this.mediaMix = kind;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted || kind === 'video' ? 0 : 1, this.ctx.currentTime, 0.03);
    }
    if (this.musicEl) {
      const track = this.manifest?.music.find((t) => t.id === this.currentTrackId);
      this.musicEl.volume = Math.max(0, Math.min(1, this.musicVolume * ((track?.level ?? 0.44) / 0.44) * (kind === 'voice' ? 0.18 : 1)));
      this.musicEl.muted = this.muted || !this.musicEnabled || kind === 'video';
    }
  }

  toggleMute() {
    this.unlock();
    this.setMuted(!this.muted);
    return this.muted;
  }

  setMusicEnabled(enabled) {
    this.unlock();
    this.musicEnabled = Boolean(enabled);
    if (this.musicEl) {
      this.musicEl.muted = this.muted || !this.musicEnabled || this.mediaMix === 'video';
      if (this.musicEnabled && this.musicEl.paused && this.unlocked) {
        this.musicEl.play().catch(() => {});
      }
    } else if (this.musicEnabled && this.manifest) {
      this.syncMusicForMode(this.currentSceneMode);
    }
    return this.musicEnabled;
  }

  cycleArenaTrack() {
    this.unlock();
    if (!this.manifest?.music?.length) return null;
    const tr = this._getArenaPlaylist().next();
    if (!tr) return null;
    this.selectedArenaTrackId = tr.id;
    this._playMusicTrack(tr);
    return tr;
  }

  getMusicTracks() {
    return this.manifest?.music || [];
  }

  selectTrackById(trackId) {
    const list = this.manifest?.music || [];
    const tr = list.find((t) => t.id === trackId);
    if (!tr) return null;
    const arenaTracks = list.filter((t) => t.role === "arena");
    const aIdx = arenaTracks.findIndex((t) => t.id === trackId);
    if (aIdx >= 0) this.arenaTrackCursor = aIdx;
    this.musicEnabled = true;
    if (this.currentSceneMode === "arena") this.selectedArenaTrackId = tr.id;
    this._playMusicTrack(tr);
    return tr;
  }

  getActiveTrackTitle() {
    if (!this.manifest?.music?.length || !this.currentTrackId) return "";
    const tr = this.manifest.music.find((t) => t.id === this.currentTrackId);
    return tr ? tr.title : "";
  }

  _getArenaPlaylist() {
    if (!this.arenaPlaylist) {
      let previousId = null;
      try { previousId = window.localStorage.getItem('v8.lastArenaTrack'); } catch {}
      this.arenaPlaylist = new MusicPlaylist(this.manifest.music.filter((t) => t.role === 'arena'), { previousId });
    }
    return this.arenaPlaylist;
  }

  syncMusicForMode(sceneMode) {
    this.currentSceneMode = sceneMode;
    if (this.musicEl) this.musicEl.loop = sceneMode !== 'arena';
    if (!this.manifest?.music?.length || !this.unlocked) return;
    if (sceneMode === "arena") {
      const tr = this.manifest.music.find((t) => t.id === this.selectedArenaTrackId)
        || this._getArenaPlaylist().next() || this.manifest.music[0];
      this.selectedArenaTrackId = tr.id;
      if (tr && this.currentTrackId !== tr.id) this._playMusicTrack(tr);
    } else {
      const tr = this.manifest.music.find((t) => t.role === "garage") || this.manifest.music[0];
      if (tr && this.currentTrackId !== tr.id) this._playMusicTrack(tr);
    }
  }

  _playMusicTrack(tr) {
    if (!tr) return;
    this.currentTrackId = tr.id;
    if (!this.musicEl) {
      this.musicEl = new Audio();
      this.musicEl.preload = "auto";
      this.musicEl.onended = () => {
        if (this.currentSceneMode === 'arena') this.cycleArenaTrack();
      };
    }
    this.musicEl.loop = this.currentSceneMode !== 'arena';
    if (tr.role === 'arena') {
      this._getArenaPlaylist().select(tr.id);
      try { window.localStorage.setItem('v8.lastArenaTrack', tr.id); } catch {}
    }
    const targetSrc = `/${tr.file}`;
    if (!this.musicEl.src.endsWith(targetSrc)) {
      this.musicEl.src = targetSrc;
    }
    this.musicEl.volume = Math.max(0, Math.min(1, this.musicVolume * (tr.level / 0.44) * (this.mediaMix === 'voice' ? 0.18 : 1)));
    this.musicEl.muted = this.muted || !this.musicEnabled || this.mediaMix === 'video';
    this.onTrackChanged?.(tr);
    if (this.musicEnabled && !this.muted) {
      this.musicEl.play().catch(() => {});
    }
  }

  // -------------------------------------------------------------------------
  // Exact PS1 Spatial Attenuation & Stereo Pan (SLUS_008.68 0x8001E354..E8A0)
  // -------------------------------------------------------------------------
  updateListener(camera) {
    if (!camera) return;
    camera.getWorldPosition(this.listenerPos);
    camera.getWorldDirection(_tmpForward);
    this.listenerForward.copy(_tmpForward);
    _tmpRight.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
    this.listenerRight.copy(_tmpRight);
  }

  _computePS1Spatial(x, y, z, mode = "3d") {
    if (mode === "2d") return { atten: 1.0, pan: 0.0 };
    const dx = x - this.listenerPos.x;
    const dy = y - this.listenerPos.y;
    const dz = z - this.listenerPos.z;
    const dist = Math.hypot(dx, dy, dz);

    let atten = 0;
    if (mode === "3d_loud") {
      // Exact SLUS_008.68 0x8001E67C..0x8001E7A8 linear wide-range rolloff!
      const maxD = 190.0;
      if (dist >= maxD) return { atten: 0, pan: 0 };
      atten = 1.0 - dist / maxD;
    } else if (mode === "3d_2x") {
      // Exact SLUS_008.68 0x8001E5D4 (2x volume boost + extended inverse rolloff!)
      const maxD = 290.0;
      if (dist >= maxD) return { atten: 0, pan: 0 };
      atten = Math.min(1.5, 1.35 / (1.0 + dist / 52.0)) * Math.min(1.0, (maxD - dist) / 40.0);
    } else {
      // Exact SLUS_008.68 0x8001E354..0x8001E478 inverse distance rolloff!
      const maxD = 225.0;
      if (dist >= maxD) return { atten: 0, pan: 0 };
      atten = (1.0 / (1.0 + dist / 42.0)) * Math.min(1.0, (maxD - dist) / 35.0);
    }

    const side = dx * this.listenerRight.x + dy * this.listenerRight.y + dz * this.listenerRight.z;
    const pan = Math.max(-0.92, Math.min(0.92, side / Math.max(dist, 5.5)));
    return { atten, pan };
  }

  // -------------------------------------------------------------------------
  // Core One-Shot Playback (with PS1 Level, Pitch, ±11% Jitter & Throttling)
  // -------------------------------------------------------------------------
  _playUrl(url, {
    level = 0.85,
    mode = "2d",
    x = 0,
    y = 0,
    z = 0,
    pitch = 1.0,
    jitter = false,
    important = false,
    throttleKey = null,
    minGapMs = 35,
  } = {}) {
    if (!this.ctx || !this.unlocked || this.muted || !url) return;
    if (this.activeOneShots >= this.maxOneShots && !important) return;

    const now = performance.now();
    if (throttleKey) {
      const prev = this.lastPlayTime.get(throttleKey) || 0;
      if (now - prev < minGapMs) return;
      this.lastPlayTime.set(throttleKey, now);
    }

    const { atten, pan } = this._computePS1Spatial(x, y, z, mode);
    const finalGain = level * atten;
    if (finalGain < 0.015) return;

    const buf = this.bufferCache.get(url);
    if (!buf) {
      // Kick off background decode; for 2D/UI/special/driver voices, play as soon as ready!
      this.ensureBuffer(url).then((loaded) => {
        if (loaded && (mode === "2d" || important) && performance.now() - now < 1200) {
          this._spawnBufferSource(loaded, finalGain, pan, pitch, jitter);
        }
      });
      return;
    }

    this._spawnBufferSource(buf, finalGain, pan, pitch, jitter);
  }

  _spawnBufferSource(buf, gainVal, panVal, pitch, jitter) {
    if (!this.ctx || this.ctx.state !== "running" || this.muted) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      // Exact SLUS_008.68 0x8001E1B0 ±11% SPU pitch jitter
      const rate = pitch * (jitter ? 0.89 + Math.random() * 0.22 : 1.0);
      src.playbackRate.value = Math.max(0.25, Math.min(3.0, rate));

      const g = this.ctx.createGain();
      g.gain.value = Math.min(1.6, gainVal);

      if (Math.abs(panVal) > 0.02 && this.ctx.createStereoPanner) {
        const panner = this.ctx.createStereoPanner();
        panner.pan.value = panVal;
        src.connect(g);
        g.connect(panner);
        panner.connect(this.sfxGain);
      } else {
        src.connect(g);
        g.connect(this.sfxGain);
      }

      this.activeOneShots++;
      src.onended = () => {
        this.activeOneShots = Math.max(0, this.activeOneShots - 1);
      };
      src.start();
    } catch {
      // Ignore transient Web Audio errors during suspend/resume
    }
  }

  playShared(key, opts = {}) {
    const m = this.manifest?.shared?.[key];
    if (!m) return;
    this._playUrl(`/${m.file}`, {
      level: (opts.levelMult ?? 1.0) * m.level,
      mode: opts.mode || m.mode || "2d",
      x: opts.x || 0,
      y: opts.y || 0,
      z: opts.z || 0,
      pitch: opts.pitch ?? 1.0,
      jitter: opts.jitter !== undefined ? opts.jitter : m.jitter,
      throttleKey: opts.throttleKey ?? key,
      minGapMs: opts.minGapMs ?? 45,
    });
  }

  playRoute66(key, opts = {}) {
    const m = this.manifest?.route66?.[key];
    if (!m) return;
    this._playUrl(`/${m.file}`, {
      level: (opts.levelMult ?? 1.0) * m.level,
      mode: opts.mode || m.mode || "3d",
      x: opts.x || 0,
      y: opts.y || 0,
      z: opts.z || 0,
      pitch: opts.pitch ?? 1.0,
      jitter: opts.jitter ?? false,
      throttleKey: opts.throttleKey ?? key,
      minGapMs: opts.minGapMs ?? 70,
    });
  }

  playUI(key) {
    const m = this.manifest?.ui?.[key];
    if (!m) return;
    this._playUrl(`/${m.file}`, {
      level: m.level,
      mode: "2d",
      throttleKey: `ui_${key}`,
      minGapMs: 40,
    });
  }

  // -------------------------------------------------------------------------
  // Persistent Gapless Loop Helper (Engines, Siren, Projector, Ant, Shield)
  // -------------------------------------------------------------------------
  _updateLoopVoice(id, url, active, targetGain, targetPitch = 1.0, panVal = 0.0) {
    if (!this.ctx || !this.unlocked || this.ctx.state !== "running") return;
    let voice = this.loops.get(id);

    if (!active || targetGain < 0.01 || this.muted || !url) {
      if (voice && voice.gain) {
        voice.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.07);
        if (voice.src && !voice.stopping) {
          voice.stopping = true;
          const oldSrc = voice.src;
          setTimeout(() => {
            try { oldSrc.stop(); } catch {}
          }, 220);
          this.loops.delete(id);
        }
      }
      return;
    }

    // If URL changed (e.g. switched vehicle), stop old voice first
    if (voice && voice.url !== url) {
      try { voice.src.stop(); } catch {}
      this.loops.delete(id);
      voice = null;
    }

    if (!voice) {
      const buf = this.bufferCache.get(url);
      if (!buf) {
        this.ensureBuffer(url);
        return;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = Math.max(0.3, Math.min(2.6, targetPitch));

      const gain = this.ctx.createGain();
      gain.gain.value = 0.001;
      gain.gain.setTargetAtTime(Math.min(1.2, targetGain), this.ctx.currentTime, 0.06);

      const panner = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.value = Math.max(-0.92, Math.min(0.92, panVal));
        src.connect(gain);
        gain.connect(panner);
        panner.connect(this.sfxGain);
      } else {
        src.connect(gain);
        gain.connect(this.sfxGain);
      }
      src.start();
      voice = { url, src, gain, panner, stopping: false };
      this.loops.set(id, voice);
      return;
    }

    const t = this.ctx.currentTime;
    voice.gain.gain.setTargetAtTime(Math.min(1.2, targetGain), t, 0.05);
    voice.src.playbackRate.setTargetAtTime(Math.max(0.3, Math.min(2.6, targetPitch)), t, 0.045);
    if (voice.panner) {
      voice.panner.pan.setTargetAtTime(Math.max(-0.92, Math.min(0.92, panVal)), t, 0.045);
    }
  }

  stopAllArenaLoops() {
    for (const [id, v] of this.loops.entries()) {
      try { v.src.stop(); } catch {}
      this.loops.delete(id);
    }
  }

  // -------------------------------------------------------------------------
  // Authentic PS1 4-Gear Vehicle Engine Loop (SLUS_008.68 0x8003A8F0..AA9C)
  // -------------------------------------------------------------------------
  preloadVehicleAudio(vehIdx, isPlayer = true) {
    if (isPlayer && typeof vehIdx === "number") {
      this.currentVehIdx = vehIdx;
    }
    const v = this.manifest?.vehicles?.[vehIdx];
    if (!v || !this.ctx) return;
    if (v.engine) this.ensureBuffer(`/${v.engine.file}`);
    if (v.horn) this.ensureBuffer(`/${v.horn.file}`);
    if (v.taunt) this.ensureBuffer(`/${v.taunt.file}`);
    for (const s of Object.values(v.samples || {})) {
      if (s?.file) this.ensureBuffer(`/${s.file}`);
    }
  }

  playVehicleHorn(vehIdx) {
    const v = this.manifest?.vehicles?.[vehIdx];
    if (!v?.horn) return;
    // Exact SLUS_008.68 0x8003AC6C: play_2d_full(veh_snd, 1)
    this._playUrl(`/${v.horn.file}`, { level: v.horn.level, mode: "2d", important: true, throttleKey: "veh_horn", minGapMs: 550 });
  }

  playVehicleKillVoice(vehIdx) {
    const v = this.manifest?.vehicles?.[vehIdx];
    if (!v?.horn) return;
    // Authentic SLUS_008.68 0x8003AC4C (called at 0x8003B250/3EC when totaling a rival): plays VEH[1] driver voice!
    setTimeout(() => {
      this._playUrl(`/${v.horn.file}`, { level: v.horn.level, mode: "2d", important: true, throttleKey: "veh_kill_vo", minGapMs: 1200 });
    }, 260);
  }

  updatePlayerDriving(dt, {
    active,
    vehIdx,
    car,
    throttle,
    boost,
    handbrake,
    latSpeed,
    alive,
    hasThrusters,
    burning,
    shieldActive,
    repairing,
  }) {
    if (!this.manifest || !this.unlocked) return;
    if (!active || !alive) {
      this._updateLoopVoice("player_engine", null, false, 0);
      this._updateLoopVoice("player_boost", null, false, 0);
      this._updateLoopVoice("player_fire", null, false, 0);
      this._updateLoopVoice("player_shield", null, false, 0);
      this._updateLoopVoice("station_repair", null, false, 0);
      return;
    }

    const veh = this.manifest.vehicles?.[vehIdx];
    if (veh?.engine) {
      const speedMs = Math.hypot(car.vx || 0, car.vz || 0);
      const mph = speedMs * 2.237;

      // Exact PS1 4-gear automatic transmission curve (3072..8192 Q12 = 0.75x..2.00x!)
      const gearBounds = [0, 34, 66, 98, 165];
      let g = this.playerEngine.gear;
      if (mph > gearBounds[g + 1] && g < 3) g++;
      else if (g > 0 && mph < gearBounds[g] - 7) g--;
      this.playerEngine.gear = g;

      const gLow = gearBounds[g];
      const gHigh = gearBounds[g + 1];
      const gearRatio = Math.max(0, Math.min(1.15, (mph - gLow) / Math.max(12, gHigh - gLow)));
      const baseGearPitch = 0.75 + g * 0.14;
      const revLoad = Math.abs(throttle) > 0.05 ? 0.12 : 0.0;
      const airborneRev = !car.grounded && throttle > 0.1 ? 0.28 : 0.0;
      const boostPitch = boost && throttle > 0.1 ? 0.24 : 0.0;
      const targetPitch = Math.min(2.05, baseGearPitch + gearRatio * 0.68 + revLoad + airborneRev + boostPitch);

      // Exact SLUS_008.68 smooth slew limiter (±0.125/frame -> ~3.8/s)
      const diff = targetPitch - this.playerEngine.pitch;
      const maxStep = 3.8 * dt;
      this.playerEngine.pitch += Math.max(-maxStep, Math.min(maxStep, diff));

      // Exact SLUS_008.68 throttle load volume ramp (2048..4096 Q12 = 0.50x..1.00x)
      const targetVolQ = Math.abs(throttle) > 0.05 || boost ? 1.0 : 0.52;
      this.playerEngine.volQ += (targetVolQ - this.playerEngine.volQ) * Math.min(1, dt * 6.0);

      const engGain = veh.engine.level * this.playerEngine.volQ * 0.68;
      this._updateLoopVoice("player_engine", `/${veh.engine.file}`, true, engGain, this.playerEngine.pitch, 0);
    }

    // Nitro Afterburner / Hover Pod Turbine Loop (SHARED[35])
    const boostActive = (boost && Math.abs(throttle) > 0.1) || hasThrusters;
    const boostMeta = this.manifest.shared?.hover_boost_loop;
    if (boostMeta) {
      const bGain = boost ? 0.44 : hasThrusters ? 0.24 : 0;
      const bPitch = boost ? 1.28 : 0.92 + Math.min(0.4, Math.hypot(car.vx || 0, car.vz || 0) * 0.01);
      this._updateLoopVoice("player_boost", `/${boostMeta.file}`, boostActive, bGain, bPitch, 0);
    }

    // Tire Drift / Handbrake Screech (SLUS 0x8003AB8C -> SHARED[26] / SHARED[27]!)
    this.skidCd = Math.max(0, this.skidCd - dt);
    const absSpd = Math.hypot(car.vx || 0, car.vz || 0);
    const drifting = car.grounded && ((Math.abs(latSpeed) > 6.2 && absSpd > 11) || (handbrake && absSpd > 10));
    if (drifting && this.skidCd <= 0) {
      this.skidCd = 0.42;
      const skidKey = Math.random() < 0.5 ? "tire_skid_0" : "tire_skid_1";
      this.playShared(skidKey, {
        mode: "2d",
        levelMult: Math.min(1.0, 0.48 + Math.abs(latSpeed) * 0.045),
        pitch: 0.92 + Math.min(0.32, absSpd * 0.006),
      });
    }

    // Car On-Fire Loop (SLUS 0x80039C70 -> SHARED[34])
    const fireMeta = this.manifest.shared?.car_fire_loop;
    if (fireMeta) {
      this._updateLoopVoice("player_fire", `/${fireMeta.file}`, Boolean(burning), fireMeta.level * 0.55, 1.0, 0);
    }

    // Forcefield Shield Energy Hum Loop (SLUS 0x8004905C -> SHARED[59])
    const shieldMeta = this.manifest.shared?.shield_loop;
    if (shieldMeta) {
      this._updateLoopVoice("player_shield", `/${shieldMeta.file}`, Boolean(shieldActive), shieldMeta.level * 0.52, 1.0, 0);
    }

    // Service Station Repair Bay Loop (ROUTE66.DLL 0x4B74 -> R66[7])
    const stMeta = this.manifest.route66?.r66_station_loop;
    if (stMeta) {
      this._updateLoopVoice("station_repair", `/${stMeta.file}`, Boolean(repairing), stMeta.level * 0.55, 1.0, 0);
    }
  }

  // -------------------------------------------------------------------------
  // Spatial 3D Loops for AI Rivals & Authentic ROUTE66.DLL Stage Events!
  // -------------------------------------------------------------------------
  updateArenaSpatialLoops(combat) {
    if (!this.manifest || !this.unlocked || !combat) return;

    // 1) Nearest 2 Living AI Rival Engines (each using its own COMMON.EXP vehicle engine!)
    const living = (combat.enemies || [])
      .filter((e) => e.alive)
      .map((e) => ({
        e,
        d: Math.hypot(e.x - this.listenerPos.x, e.y - this.listenerPos.y, e.z - this.listenerPos.z),
      }))
      .sort((a, b) => a.d - b.d);

    for (let slot = 0; slot < 2; slot++) {
      const item = living[slot];
      if (item && item.d < 150) {
        const veh = this.manifest.vehicles?.[item.e.vehIdx];
        if (veh?.engine) {
          const sp = this._computePS1Spatial(item.e.x, item.e.y, item.e.z, "3d");
          const spd = Math.hypot(item.e.vx || 0, item.e.vz || 0);
          const pitch = 0.78 + Math.min(0.85, spd * 0.025);
          this._updateLoopVoice(`ai_eng_${slot}`, `/${veh.engine.file}`, true, veh.engine.level * 0.42 * sp.atten, pitch, sp.pan);
          continue;
        }
      }
      this._updateLoopVoice(`ai_eng_${slot}`, null, false, 0);
    }

    const ev = combat.events;
    if (!ev) return;

    // 2) Highway Patrol Chasing Police Siren Loop with Doppler Shift (ROUTE66.DLL 0x4204 -> R66[5])
    const sirenMeta = this.manifest.route66?.r66_police_siren_loop;
    const chasingPol = (ev.policeUnits || [])
      .filter((p) => p.state === "chasing")
      .sort((a, b) => Math.hypot(a.x - this.listenerPos.x, a.z - this.listenerPos.z) - Math.hypot(b.x - this.listenerPos.x, b.z - this.listenerPos.z))[0];
    if (sirenMeta && chasingPol) {
      const sp = this._computePS1Spatial(chasingPol.x, chasingPol.y, chasingPol.z, "3d_loud");
      // Subtle realistic Doppler shift!
      const dx = chasingPol.x - this.listenerPos.x;
      const dz = chasingPol.z - this.listenerPos.z;
      const dist = Math.hypot(dx, dz) || 1;
      const closingSpd = -((chasingPol.vx || 0) * dx + (chasingPol.vz || 0) * dz) / dist;
      const doppler = Math.max(0.86, Math.min(1.16, 1.0 + closingSpd / 190.0));
      this._updateLoopVoice("r66_police_siren", `/${sirenMeta.file}`, sp.atten > 0.02, sirenMeta.level * 0.58 * sp.atten, doppler, sp.pan);
    } else {
      this._updateLoopVoice("r66_police_siren", null, false, 0);
    }

    // 3) Giant Alien Ant Boss Stalking Loop (ROUTE66.DLL 0x2C88 -> R66[0])
    const antMeta = this.manifest.route66?.r66_ant_walk_loop;
    if (antMeta && ev.giantAnt?.alive) {
      const ant = ev.giantAnt;
      const sp = this._computePS1Spatial(ant.x, ant.y + 3.0, ant.z, "3d_loud");
      this._updateLoopVoice("r66_giant_ant", `/${antMeta.file}`, sp.atten > 0.02, antMeta.level * 0.62 * sp.atten, 1.0, sp.pan);
    } else {
      this._updateLoopVoice("r66_giant_ant", null, false, 0);
    }

    // 4) 66 Drive-In Projection Booth Hum/Click Loop (ROUTE66.DLL 0x5018 -> R66[6])
    const projMeta = this.manifest.route66?.r66_projector_loop;
    const arenaMeta = combat.getArenaMeta?.();
    const thInfo = arenaMeta?.theatre_info;
    let boothPos = thInfo?.booth_pos;
    if (!boothPos && arenaMeta?.destructible_props) {
      const bp = arenaMeta.destructible_props.find((p) => p.kind === "Projectionbooth");
      if (bp) boothPos = [bp.x, bp.y + 3.0, bp.z];
    }
    if (projMeta && ev.projectorAlive && boothPos) {
      const [bx, by, bz] = boothPos;
      const sp = this._computePS1Spatial(bx, by, bz, "3d_loud");
      this._updateLoopVoice("r66_projector", `/${projMeta.file}`, sp.atten > 0.05, projMeta.level * 0.45 * sp.atten, 1.0, sp.pan);
    } else {
      this._updateLoopVoice("r66_projector", null, false, 0);
    }

    // 5) Target Lock-On Audio Tone Transitions (SLUS 0x8003AE84 & 0x8003AEF8 -> SHARED[0] & SHARED[1]!)
    if (combat.lockState !== this.prevLockState || combat.lockedEnemy !== this.prevLockedRef) {
      if (combat.lockState === "acquiring" && combat.lockedEnemy) {
        this.playShared("lock_beep", { mode: "2d", throttleKey: "lock_tone", minGapMs: 180 });
      } else if (combat.lockState === "locked" && this.prevLockState !== "locked") {
        this.playShared("lock_acquired", { mode: "2d", throttleKey: "lock_ok", minGapMs: 220 });
      }
      this.prevLockState = combat.lockState;
      this.prevLockedRef = combat.lockedEnemy;
    }
  }

  // -------------------------------------------------------------------------
  // High-Level Semantic Event Triggers (100% Authentic PS1 Sound Mapping!)
  // -------------------------------------------------------------------------
  // Authentic PS1 Machine Gun (SLUS_008.68 0x80042C08 -> SHARED[41]):
  // Re-triggers ONE dedicated voice per shooter (no overlapping muddy tails, steady mechanical rate!)
  _playMachineGunShot(x, y, z, isPlayer) {
    const m = this.manifest?.shared?.mg_fire;
    if (!m || !this.ctx || !this.unlocked || this.muted || this.ctx.state !== "running") return;

    const url = `/${m.file}`;
    const buf = this.bufferCache.get(url);
    if (!buf) {
      this.ensureBuffer(url);
      return;
    }

    const mode = isPlayer ? "2d" : "3d";
    const { atten, pan } = this._computePS1Spatial(x, y, z, mode);
    const gainVal = m.level * (isPlayer ? 0.78 : 0.62) * atten;
    if (gainVal < 0.015) return;

    const slotKey = isPlayer ? "player_mg" : "ai_mg";
    const prev = this.mgVoices.get(slotKey);
    const now = this.ctx.currentTime;
    if (prev) {
      // Smooth 6ms cutoff on previous MG tail before firing next round (exact PS1 mono SPU voice re-trigger!)
      try {
        prev.gain.gain.cancelScheduledValues(now);
        prev.gain.gain.setValueAtTime(Math.max(0.0001, prev.gain.gain.value), now);
        prev.gain.gain.linearRampToValueAtTime(0.0001, now + 0.006);
        prev.src.stop(now + 0.01);
      } catch {}
    }

    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      // Exact SLUS 0x80042C34 uses play_3d_1x (steady pitch, only tiny ±2% mechanical variance!)
      src.playbackRate.value = 0.98 + Math.random() * 0.04;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(gainVal, now + 0.003);

      if (Math.abs(pan) > 0.02 && this.ctx.createStereoPanner) {
        const panner = this.ctx.createStereoPanner();
        panner.pan.value = pan;
        src.connect(g);
        g.connect(panner);
        panner.connect(this.sfxGain);
      } else {
        src.connect(g);
        g.connect(this.sfxGain);
      }
      src.start(now);
      const rec = { src, gain: g };
      this.mgVoices.set(slotKey, rec);
      src.onended = () => {
        if (this.mgVoices.get(slotKey) === rec) this.mgVoices.delete(slotKey);
      };
    } catch {}
  }

  playWeaponFire(wepId, x, y, z, isPlayer = false, isCombo = false) {
    if (wepId === "mg") {
      this._playMachineGunShot(x, y, z, isPlayer);
      return;
    }
    const mode = isPlayer ? "2d" : "3d";
    const lvl = isPlayer ? 0.92 : 0.78;
    if (wepId === "rockets") {
      this.playShared(isCombo ? "artillery_blast" : "rocket_fire", { mode, x, y, z, levelMult: lvl, throttleKey: `wep_rkt_${isPlayer}`, minGapMs: 85 });
    } else if (wepId === "homing") {
      this.playShared("homing_fire", { mode, x, y, z, levelMult: lvl, throttleKey: `wep_hom_${isPlayer}`, minGapMs: 85 });
    } else if (wepId === "cannon") {
      this.playShared("cannon_fire", { mode, x, y, z, levelMult: isCombo ? 1.18 : lvl, throttleKey: `wep_can_${isPlayer}`, minGapMs: 110 });
    } else if (wepId === "mortar") {
      this.playShared("mortar_fire", { mode, x, y, z, levelMult: isCombo ? 1.15 : lvl, throttleKey: `wep_mrt_${isPlayer}`, minGapMs: 110 });
    } else if (wepId === "mines") {
      this.playShared("mine_drop", { mode, x, y, z, levelMult: lvl, throttleKey: `wep_min_${isPlayer}`, minGapMs: 90 });
    } else if (wepId === "flamer") {
      this.playShared("flame_burst", { mode, x, y, z, levelMult: lvl * 0.9, throttleKey: `wep_flm_${isPlayer}`, minGapMs: 120 });
    }
    if (isCombo) {
      this.playWhipCrack(x, y, z, isPlayer);
    }
  }

  playVehicleSpecial(vehIdx, x, y, z, isPlayer = false) {
    const v = this.manifest?.vehicles?.[vehIdx];
    if (!v) {
      this.playShared("special_beam", { mode: isPlayer ? "2d" : "3d", x, y, z });
      return;
    }

    // 1) Authentic Driver Special Catchphrase (ALL 18 SHARED/*.DLL call play_2d_full(VEH[2])!)
    if (v.taunt) {
      this._playUrl(`/${v.taunt.file}`, {
        level: v.taunt.level * (isPlayer ? 1.05 : 0.75),
        mode: isPlayer ? "2d" : "3d_loud",
        x, y, z,
        important: true,
        throttleKey: `veh_taunt_${vehIdx}_${isPlayer}`,
        minGapMs: 650,
      });
    }

    // Direct native launch calls only. Flight/collision sounds belong to later
    // callbacks and must not all play when the trigger is pressed.
    const recipe = v.special_recipe || { veh_sfx: [3], shared_sfx: [], loud: false };
    if (Array.isArray(recipe.fire_samples)) {
      for (const call of recipe.fire_samples) {
        const sample = v.samples?.[String(call.id)];
        if (!sample?.file) continue;
        this._playUrl(`/${sample.file}`, {
          level: sample.level * (isPlayer ? 0.98 : 0.85),
          mode: call.mode,
          jitter: call.jitter,
          x, y, z, important: true,
          throttleKey: `veh_spec_${vehIdx}_${call.id}_${isPlayer}`, minGapMs: 140,
        });
      }
      return;
    }
    // Compatibility with an older generated manifest.
    const mode = isPlayer ? "2d" : recipe.loud ? "3d_2x" : "3d";
    const lvlMult = (isPlayer ? 0.98 : 0.85) * (recipe.loud ? 1.25 : 1.0);

    (recipe.veh_sfx || []).forEach((si, order) => {
      const sample = v.samples?.[String(si)];
      if (!sample?.file) return;
      const fireSample = () => {
        this._playUrl(`/${sample.file}`, {
          level: sample.level * lvlMult,
          mode,
          x, y, z,
          important: true,
          throttleKey: `veh_spec_${vehIdx}_${si}_${isPlayer}`,
          minGapMs: 140,
        });
      };
      if (order === 0) fireSample();
      else setTimeout(fireSample, order * 140);
    });

    for (const shKey of recipe.shared_sfx || []) {
      this.playShared(shKey, {
        mode: isPlayer ? "2d" : "3d",
        x, y, z,
        levelMult: isPlayer ? 0.88 : 0.78,
        throttleKey: `veh_spec_sh_${vehIdx}_${shKey}`,
        minGapMs: 150,
      });
    }
  }

  playSpecialCue(kind, x, y, z, isPlayer = false) {
    if (kind === "whip_crack") {
      this.playWhipCrack(x, y, z, isPlayer);
      return;
    }
    // Dynamic pitched/looped special cues mirroring native PS1 DLL callbacks:
    // EXCELSR.DLL (chain_zap), VERTIGO.DLL (star_lock/star_beam),
    // HALFTRAK.DLL (hades_erupt pitch 4595/4096=1.12, hades_close 3649/4096=0.89),
    // FRONTIER.DLL (tribal_dive/tribal_tornado).
    const specs = {
      chain_zap:      { veh: 9,  id: "3", fallback: "laser_zap",    rate: 0.94 + Math.random() * 0.24, minGapMs: 260, level: 0.82 },
      star_lock:      { veh: 15, id: "4", fallback: "lock_acquired", rate: 1.05,                        minGapMs: 300, level: 0.90 },
      star_beam:      { veh: 15, id: "3", fallback: "special_beam",  rate: 0.95 + Math.random() * 0.14, minGapMs: 340, level: 0.72 },
      hades_erupt:    { veh: 16, id: "3", fallback: "artillery_blast", rate: 1.12,                      minGapMs: 240, level: 0.96 },
      hades_close:    { veh: 16, id: "3", fallback: "special_beam",  rate: 0.89,                        minGapMs: 240, level: 0.85 },
      tribal_dive:    { veh: 17, id: "4", fallback: "missile_whoosh", rate: 1.06,                       minGapMs: 280, level: 0.92 },
      tribal_tornado: { veh: 17, id: "3", fallback: "flame_burst",   rate: 0.90 + Math.random() * 0.16, minGapMs: 420, level: 0.72 },
    };
    const spec = specs[kind];
    if (!spec) return;
    const sample = this.manifest?.vehicles?.[spec.veh]?.samples?.[spec.id];
    const mode = isPlayer ? "2d" : "3d";
    if (sample?.file) {
      this._playUrl(`/${sample.file}`, {
        level: sample.level * spec.level * (isPlayer ? 1.0 : 0.8),
        mode, x, y, z, rate: spec.rate,
        throttleKey: `spec_cue_${kind}_${isPlayer}`,
        minGapMs: spec.minGapMs,
      });
    } else if (spec.fallback) {
      this.playShared(spec.fallback, {
        mode, x, y, z, rate: spec.rate,
        levelMult: spec.level * (isPlayer ? 0.9 : 0.72),
        throttleKey: `spec_cue_${kind}_${isPlayer}`,
        minGapMs: spec.minGapMs,
      });
    }
  }

  playWheelFortuneImpact(rare, x, y, z) {
    // TBOLT.DLL 0xEC..0x180: rare variant uses vehicle sample 4;
    // regular variant uses SHARED[65]. Both occur on impact, not at launch.
    if (rare) {
      const sample = this.manifest?.vehicles?.[1]?.samples?.['4'];
      if (sample) this._playUrl(`/${sample.file}`, { level: sample.level, mode: '3d', jitter: true,
        x, y, z, throttleKey: 'wheel_fortune_impact', minGapMs: 100 });
    } else {
      this.playShared('missile_whoosh', { mode: '3d', x, y, z, throttleKey: 'wheel_fortune_impact', minGapMs: 100 });
    }
  }

  playExplosion(x, y, z, scale = 1.0, isBigKill = false, kind = "normal") {
    if (kind === "fire") {
      this.playShared("fire_blast", { mode: "3d", x, y, z, levelMult: Math.min(1.15, 0.78 + scale * 0.22), throttleKey: "exp_fire", minGapMs: 110 });
      return;
    }
    const r = Math.random();
    if (isBigKill || scale >= 1.9) {
      this.playShared("exp_totaled", { mode: "3d_2x", x, y, z, throttleKey: "exp_tot", minGapMs: 140 });
      this.playShared(r < 0.55 ? "blast_huge" : "exp_large", { mode: "3d", x, y, z, levelMult: 0.80, throttleKey: "exp_lrg_sub", minGapMs: 110 });
    } else if (scale >= 1.25) {
      this.playShared(r < 0.5 ? "blast_heavy" : "exp_large", { mode: "3d", x, y, z, throttleKey: "exp_lrg", minGapMs: 80 });
    } else if (scale >= 0.85) {
      const k = r < 0.34 ? "blast_0" : r < 0.67 ? "blast_1" : "exp_medium";
      this.playShared(k, { mode: "3d", x, y, z, throttleKey: "exp_med", minGapMs: 70 });
    } else {
      this.playShared("exp_small", { mode: "3d", x, y, z, throttleKey: "exp_sml", minGapMs: 60 });
    }
  }

  playCarImpact(x, y, z, impactSpeed = 10) {
    // Exact SLUS_008.68 0x800106E8 8-tier progressive crash table (SHARED[2..9]) + heavy slam layer!
    const tier = Math.max(0, Math.min(7, Math.floor((impactSpeed - 4) / 3.2)));
    const keys = ["impact_0", "impact_1", "impact_2", "impact_3", "impact_4", "impact_5", "impact_heavy_0", "impact_heavy_1"];
    this.playShared(keys[tier], { mode: "3d", x, y, z, throttleKey: "car_impact", minGapMs: 110 });
    if (impactSpeed >= 18) {
      this.playShared("heavy_slam", { mode: "3d", x, y, z, levelMult: 0.88, throttleKey: "car_slam", minGapMs: 220 });
    }
  }

  playCarScrape(x, y, z, intensity = 0.6) {
    const k = Math.random() < 0.5 ? "scrape_0" : "scrape_1";
    this.playShared(k, {
      mode: "3d",
      x, y, z,
      levelMult: Math.max(0.35, Math.min(0.75, intensity)),
      throttleKey: "car_scrape",
      minGapMs: 260,
    });
  }

  playWreckSizzle(x, y, z) {
    this.playShared("wreck_sizzle", { mode: "3d", x, y, z, levelMult: 0.92, throttleKey: "wreck_siz", minGapMs: 320 });
  }

  playProjectileHit(x, y, z, { hitTarget = false, shielded = false, isPlayerShooter = false, hitBuilding = false } = {}) {
    if (shielded) {
      this.playShared("ricochet_hit", { mode: "3d", x, y, z, levelMult: 0.72, throttleKey: "bul_ric", minGapMs: 115 });
    } else if (hitTarget) {
      const k = Math.random() < 0.5 ? "mg_hit_metal" : "metal_hit";
      this.playShared(k, { mode: "3d", x, y, z, levelMult: 0.60, throttleKey: "bul_hit", minGapMs: 80 });
    } else if (hitBuilding) {
      this.playShared("ricochet_hit", { mode: "3d", x, y, z, levelMult: 0.52, throttleKey: "bul_ric", minGapMs: 120 });
    } else {
      this.playShared("mg_hit_dirt", { mode: "3d", x, y, z, levelMult: 0.58, throttleKey: "bul_hit", minGapMs: 80 });
    }
    if (hitTarget && isPlayerShooter) {
      this.playShared("hit_confirm", { mode: "2d", levelMult: 0.38, throttleKey: "hit_ok", minGapMs: 145 });
    }
  }

  playHitConfirm() {
    this.playShared("hit_confirm", { mode: "2d", levelMult: 0.42, throttleKey: "hit_ok", minGapMs: 150 });
  }

  playMortarImpact(x, y, z) {
    this.playShared("mortar_bounce", { mode: "3d", x, y, z, levelMult: 0.82, throttleKey: "mrt_imp", minGapMs: 120 });
  }

  playDebrisBounce(x, y, z, levelMult = 0.52) {
    this.playShared("debris_bounce", { mode: "3d", x, y, z, levelMult, throttleKey: "deb_bnc", minGapMs: 165 });
  }

  playWhipCrack(x, y, z, isPlayer = false) {
    this.playShared("whip_crack", {
      mode: isPlayer ? "2d" : "3d",
      x, y, z,
      levelMult: isPlayer ? 0.68 : 0.62,
      throttleKey: "whip_crk",
      minGapMs: 180,
    });
  }

  playTireBurnout() {
    this.playShared("tire_burnout", { mode: "2d", levelMult: 0.62, throttleKey: "tire_brn", minGapMs: 1100 });
  }

  playWaterSplash(x, y, z, intensity = 1.0) {
    const k = intensity > 1.2 ? "water_splash_1" : "water_splash_0";
    this.playShared(k, { mode: "3d", x, y, z, levelMult: Math.min(1.1, 0.72 * intensity), throttleKey: "wtr_spl", minGapMs: 220 });
  }

  playLanding(x, y, z, verticalImpact = 8) {
    const k = verticalImpact > 12 ? "land_thud_1" : "land_thud_0";
    this.playShared(k, { mode: "3d", x, y, z, levelMult: Math.min(1.15, 0.6 + verticalImpact * 0.04), throttleKey: "car_land", minGapMs: 180 });
  }

  playNitroIgnition(lowSpeedLaunch = false) {
    this.playShared("nitro_boost", { mode: "2d", levelMult: 0.72, throttleKey: "nitro_ign", minGapMs: 650 });
    if (lowSpeedLaunch) {
      this.playTireBurnout();
    }
  }

  playCrateSmash(x, y, z, isGreen = false) {
    this.playShared("crate_smash", { mode: "3d", x, y, z, levelMult: isGreen ? 1.15 : 0.95, throttleKey: "crate_smash", minGapMs: 80 });
  }

  playPickup(kind) {
    if (kind === "green_special") {
      this.playShared("special_pickup", { mode: "2d", throttleKey: "pu_spec", minGapMs: 120 });
      this.playShared("weapon_equip", { mode: "2d", levelMult: 0.75, throttleKey: "pu_eq", minGapMs: 120 });
    } else if (kind === "brown_crate" || kind === "wep_pickup") {
      this.playShared("weapon_equip", { mode: "2d", throttleKey: "pu_wep", minGapMs: 100 });
    } else if (kind === "shield") {
      this.playShared("shield_activate", { mode: "2d", throttleKey: "pu_sh", minGapMs: 120 });
    } else if (kind === "salvage") {
      this.playShared("pickup_chime", { mode: "2d", pitch: 1.18, throttleKey: "pu_salv", minGapMs: 70 });
    } else {
      // wrench, double damage, jammer, hover
      this.playShared("pickup_chime", { mode: "2d", throttleKey: "pu_gen", minGapMs: 100 });
    }
  }

  playPortalWarp(x, y, z, isAerialLaunch = false, isPlayer = false) {
    // Exact ROUTE66.DLL Observatory@0x32AC & MineEntry@0x3870 -> SHARED[36]!
    this.playShared("portal_warp", {
      mode: isPlayer ? "2d" : "3d",
      x, y, z,
      levelMult: isAerialLaunch ? 1.15 : 0.95,
      pitch: isAerialLaunch ? 0.85 : 1.05,
      throttleKey: "portal_warp",
      minGapMs: 250,
    });
  }

  playBuildingCollapse(x, y, z, isBig = true) {
    // Exact ROUTE66.DLL 0x0FFC & 0x12E4 -> SHARED[37], ServiceStation 0x4650 -> SHARED[44] + debris clatter
    this.playShared(isBig ? "building_collapse" : "prop_smash", {
      mode: "3d",
      x, y, z,
      throttleKey: isBig ? "bldg_col" : "prop_sm",
      minGapMs: 90,
    });
    setTimeout(() => this.playDebrisBounce(x, y + 0.5, z, isBig ? 0.64 : 0.48), 115);
  }

  playRocketLaunch(x, y, z) {
    this.playRoute66("r66_stage_event", { mode: "3d_2x", x, y, z });
    this.playShared("missile_whoosh", { mode: "3d_2x", x, y, z, pitch: 0.72 });
  }

  playDonutLaunch(x, y, z) {
    // Exact ROUTE66.DLL 0x1C94 -> play_3d_2x(R66[1]) (2x LOUD!)
    this.playRoute66("r66_donut_meteor_boom", { mode: "3d_2x", x, y, z });
    this.playShared("quake_rumble", { mode: "2d", levelMult: 0.55, pitch: 0.78 });
  }

  playGiantAntEmerge(x, y, z) {
    // Exact ROUTE66.DLL Ant@0x2D64..0x3168: SHARED[66]@0.89x, SHARED[63]@0.89x, SHARED[58]@0.50x!
    this.playShared("exp_large", { mode: "2d", levelMult: 0.85, pitch: 3645 / 4096 });
    this.playShared("quake_rumble", { mode: "2d", levelMult: 0.78, pitch: 2048 / 4096 });
    this.playRoute66("r66_ant_attack", { mode: "3d_2x", x, y, z });
  }

  playGiantAntAttack(x, y, z) {
    // Exact ROUTE66.DLL Ant@0x26E8 -> R66[3]
    this.playRoute66("r66_ant_attack", { mode: "3d", x, y, z, throttleKey: "ant_atk", minGapMs: 350 });
  }

  playPoliceAlert(x, y, z) {
    // Exact ROUTE66.DLL Police@0x4090 -> R66[4]
    this.playRoute66("r66_police_alert", { mode: "3d_2x", x, y, z, throttleKey: "pol_alert", minGapMs: 500 });
  }

  playWhammy() {
    this.playShared("whammy_hit", { mode: "2d", levelMult: 0.72, throttleKey: "whammy", minGapMs: 250 });
  }
}
