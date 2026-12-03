import * as THREE from "three";
import { NativeSpecialControllers, NATIVE_CONTROLLER_STYLES } from "./nativeSpecialControllers.js";
import { chooseAIRoster, getAIDriverProfile, planRoadWaypoint, assistAIDriving } from "./aiDriving.js";
import { blockTerrainStep } from "./drivingPhysics.js";
import { getHandlingDimensions, getHandlingProfile, stepVehicleHandling, resetHandling } from "./vehicleHandling.js";
import { stepVehicleSuspension, resetSuspension } from "./vehicleSuspension.js";
import { resolveVehicleContact } from "./vehicleContacts.js";
import { getNormalizedVehicleStats, getVehicleMaxHp } from "./vehicleStats.js";
import { VehicleProgressStore } from "./vehicleProgress.js";
import { NATIVE_SPECIAL_NAMES } from "./nativeSpecialNames.js";
import { createNativeLaunchPlan, NATIVE_DISCO_TOPOLOGY, createWheelFortuneShot } from "./nativeSpecialRules.js";
import { ArenaQuestSystem } from "./arenaQuest.js";
import {
  resolveCarAgainstArenaColliders,
  pointHitsArenaColliders,
  pointInTriggerOBB,
} from "./arenaCollision.js";
import { Route66EventsSystem } from "./arenaEvents.js";

// ---------------------------------------------------------------------------
// Vigilante 8: 2nd Offense — reconstructed combat using extracted PS1 assets.
// Damage, timing and special behavior still require comparison with native code.
// Native Brown '?' & Green 'U.S. ARMY' Special Crates, 18 Unique Car Specials,
// Secret Combos, Mine Tunnel Portals, Service Station Repair & Free-For-All AI
// ---------------------------------------------------------------------------

export const WEAPONS_DB = {
  mg: {
    id: "mg",
    name: "MACHINE GUN",
    short: "MG",
    color: "#ffe066",
    unlimited: true,
    maxAmmo: 999,
    pickupAmmo: 999,
    cooldown: 0.10,
    speed: 175,
    damage: 5.5,
    blast: 0,
    homing: false,
    autoAimRad: 0.14, // subtle PS1 soft lock assist (~8 deg)
    gravity: 0,
    projKey: null,
    comboName: null,
    comboCost: 0,
    icon: "/assets/combat/hud/icon_mg.png",
  },
  rockets: {
    id: "rockets",
    name: "BULL'S EYE",
    short: "ROCKETS",
    color: "#ff7b29",
    unlimited: false,
    maxAmmo: 24,
    pickupAmmo: 10,
    cooldown: 0.38,
    speed: 102,
    damage: 24,
    blast: 7.5,
    homing: false,
    autoAimRad: 0.24, // PS1 rocket auto-lead (~14 deg)
    gravity: 0,
    projKey: "rocket",
    comboName: "ROCKET SALVO",
    comboCost: 3,
    combos: [
      { id: "salvo",    name: "ROCKET SALVO", short: "SALVO",    cost: 3, key: "V" },
      { id: "stampede", name: "STAMPEDE",     short: "STAMPEDE", cost: 3, key: "B" },
      { id: "buckshot", name: "BUCKSHOT",     short: "BUCKSHOT", cost: 2, key: "Z" },
    ],
    icon: "/assets/combat/hud/icon_rockets.png",
  },
  homing: {
    id: "homing",
    name: "INTERCEPTOR",
    short: "HOMING",
    color: "#27d3c6",
    unlimited: false,
    maxAmmo: 18,
    pickupAmmo: 8,
    cooldown: 0.58,
    speed: 88,
    damage: 28,
    blast: 8.5,
    homing: true,
    autoAimRad: 0.35,
    gravity: 0,
    projKey: "homing",
    comboName: "MISSILE SWARM",
    comboCost: 2,
    combos: [
      { id: "swarm",       name: "MISSILE SWARM", short: "SWARM",  cost: 2, key: "V" },
      { id: "afterburner", name: "AFTERBURNER",   short: "BURNER", cost: 2, key: "B" },
      { id: "halo",        name: "HALO DECOY",    short: "DECOY",  cost: 2, key: "Z" },
    ],
    icon: "/assets/combat/hud/icon_homing.png",
  },
  cannon: {
    id: "cannon",
    name: "BRUISER",
    short: "CANNON",
    color: "#ff4757",
    unlimited: false,
    maxAmmo: 16,
    pickupAmmo: 7,
    cooldown: 0.76,
    speed: 120,
    damage: 36,
    blast: 10.0,
    homing: false,
    autoAimRad: 0.22,
    gravity: 15,
    projKey: "cannon",
    comboName: "COW PUNCHER",
    comboCost: 2,
    combos: [
      { id: "cow_puncher", name: "COW PUNCHER",      short: "PUNCHER",  cost: 2, key: "V" },
      { id: "bullseye",    name: "BULL'S EYE BLAST", short: "SNIPER",   cost: 3, key: "B" },
      { id: "ricochet",    name: "RICOCHET",         short: "RICOCHET", cost: 2, key: "Z" },
    ],
    icon: "/assets/combat/hud/icon_cannon.png",
  },
  mortar: {
    id: "mortar",
    name: "SKY HAMMER",
    short: "MORTAR",
    color: "#c56cf0",
    unlimited: false,
    maxAmmo: 12,
    pickupAmmo: 5,
    cooldown: 0.92,
    speed: 64,
    damage: 44,
    blast: 13.5,
    homing: false,
    autoAimRad: 0.55,
    gravity: 38,
    projKey: "mortar",
    comboName: "TURTLE TURNOVER",
    comboCost: 2,
    combos: [
      { id: "turtle",    name: "TURTLE TURNOVER", short: "TURTLE", cost: 2, key: "V" },
      { id: "crater",    name: "CRATER MAKER",    short: "CRATER", cost: 3, key: "B" },
      { id: "airstrike", name: "AIR STRIKE",      short: "STRIKE", cost: 3, key: "Z" },
    ],
    icon: "/assets/combat/hud/icon_mortar.png",
  },
  mines: {
    id: "mines",
    name: "ROADKILL",
    short: "MINES",
    color: "#ffa502",
    unlimited: false,
    maxAmmo: 14,
    pickupAmmo: 6,
    cooldown: 0.52,
    speed: 0,
    damage: 40,
    blast: 10.0,
    homing: false,
    autoAimRad: 0,
    gravity: 0,
    projKey: "mine",
    comboName: "CACTUS PATCH",
    comboCost: 3,
    combos: [
      { id: "cactus",   name: "CACTUS PATCH",  short: "CACTUS", cost: 3, key: "V" },
      { id: "magnetic", name: "MAGNETIC MINE", short: "MAGNET", cost: 2, key: "B" },
      { id: "bearhug",  name: "BEAR HUG",      short: "HUG",    cost: 2, key: "Z" },
    ],
    icon: "/assets/combat/hud/icon_mines.png",
  },
  flamer: {
    id: "flamer",
    name: "BRIMSTONE",
    short: "FLAMER",
    color: "#ff5722",
    unlimited: false,
    maxAmmo: 36,
    pickupAmmo: 18,
    cooldown: 0.14,
    speed: 56,
    damage: 11,
    blast: 4.5,
    homing: false,
    autoAimRad: 0.20,
    gravity: -2.0,
    projKey: null,
    isFlame: true,
    comboName: "FIRE WALL",
    comboCost: 4,
    combos: [
      { id: "firewall",   name: "FIRE WALL",   short: "WALL",  cost: 4, key: "V" },
      { id: "oilslick",   name: "OIL SLICK",   short: "OIL",   cost: 3, key: "B" },
      { id: "flamewheel", name: "FLAME WHEEL", short: "WHEEL", cost: 4, key: "Z" },
    ],
    icon: "/assets/combat/hud/icon_mg.png",
  },
};

// Canonical Vigilante 8: 2nd Offense Unique Signature Special Weapon per Vehicle (0..17)
// Names come from the original pilot biographies; effects are ported separately.
export const VEHICLE_SPECIALS = [
  { id: "tantrum", style: "tantrum", color: "#ff6b35" },
  { id: "wheel_fortune", style: "wheel_fortune", color: "#27d3c6" },
  { id: "sidecar", style: "sidecar", color: "#ffd166" },
  { id: "hook", style: "hook", color: "#ff9f43" },
  { id: "thunder", style: "thunder", color: "#ff4757" },
  { id: "abduction", style: "abduction", color: "#39ff88" },
  { id: "laser", style: "laser", color: "#00f2ff" },
  { id: "lemming", style: "lemming", color: "#ff5e57" },
  { id: "smog", style: "smog", color: "#9acd32" },
  { id: "lightning", style: "lightning", color: "#ffe066" },
  { id: "riptide", style: "riptide", color: "#1e90ff" },
  { id: "photon", style: "photon", color: "#70a1ff" },
  { id: "lunar", style: "lunar", color: "#c56cf0" },
  { id: "scrap", style: "scrap", color: "#ffa502" },
  { id: "timewarp", style: "timewarp", color: "#00d2d3" },
  { id: "disruptor", style: "disruptor", color: "#ff4d94" },
  { id: "railgun", style: "railgun", color: "#ff3838" },
  { id: "tomahawk", style: "tomahawk", color: "#ff9f1a" },
].map((special, index) => ({ ...special, name: NATIVE_SPECIAL_NAMES[index] }));

export { getNormalizedVehicleStats } from "./vehicleStats.js";

export const STANDARD_WEAPON_POOL = ["rockets", "homing", "cannon", "mortar", "mines", "flamer"];
export const MAX_WEAPON_SLOTS = 3;
export const MIN_RIVAL_COUNT = 1;
export const MAX_RIVAL_COUNT = 5;
export const DEFAULT_RIVAL_COUNT = 5; // Authentic PS1 Vigilante 8: 2nd Offense Arcade/Quest max (1P + 5 rivals = 6 cars)

// 4 Diverse Free-for-All AI Rivals (Thunderbolt, El Guerrero, Goliath Halftrack, Palomino XIII)
const AI_ROSTER_PREFERRED = [1, 7, 16, 6, 13, 14, 3, 17];

const FALLBACK_HARDPOINTS = {
  mg:      [0.0, 1.32,  1.25],
  rockets: [0.52, 1.82, 0.10],
  homing:  [0.0, 1.76, -1.05],
  cannon:  [0.0, 1.82,  0.25],
  mortar:  [0.0, 1.25, -1.55],
  mines:   [0.0, 0.72, -2.15],
  flamer:  [0.0, 1.78,  0.55],
  special: [0.0, 1.90, -0.50],
};

function createSoftParticleTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0.0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.75)");
  g.addColorStop(0.75, "rgba(255,255,255,0.2)");
  g.addColorStop(1.0, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function loadImageAsync(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function sliceFlipbookFrames(img, frameCount, isPS1) {
  const fw = Math.max(1, Math.floor(img.width / frameCount));
  const fh = img.height;
  const frames = [];
  for (let i = 0; i < frameCount; i++) {
    const c = document.createElement("canvas");
    c.width = fw;
    c.height = fh;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, fw, fh);
    ctx.drawImage(img, i * fw, 0, fw, fh, 0, 0, fw, fh);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = isPS1 ? THREE.NearestFilter : THREE.LinearFilter;
    tex.minFilter = isPS1 ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
    tex.needsUpdate = true;
    frames.push(tex);
  }
  return frames;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

const _tmpVecA = new THREE.Vector3();

export class ArenaCombatSystem {
  constructor({
    arenaGroup,
    sampleHeight,
    getArenaMeta,
    getManifest,
    loadGlbClone,
    prepareVehicleRoot,
    applyMaterials,
    createContactShadow,
    getPlayerCar,
    getPlayerVehicleIndex,
    getPlayerVariant,
    getRenderMode,
    onPopup,
    onKillFeed,
    onPortalWarp,
    onSalvageHotrodEvolve,
    onHitDamage,
    onTotaledKillCam,
    audio,
    decals,
    nextGenVfx,
    livingWorld,
    onExplosionShock,
    onCameraKick,
  }) {
    this.arenaGroup = arenaGroup;
    this.sampleHeight = sampleHeight;
    this.getArenaMeta = getArenaMeta;
    this.getManifest = getManifest;
    this.loadGlbClone = loadGlbClone;
    this.prepareVehicleRoot = prepareVehicleRoot;
    this.applyMaterials = applyMaterials;
    this.createContactShadow = createContactShadow;
    this.getPlayerCar = getPlayerCar;
    this.getPlayerVehicleIndex = getPlayerVehicleIndex;
    this.getPlayerVariant = getPlayerVariant;
    this.getRenderMode = getRenderMode;
    this.onPopup = onPopup || (() => {});
    this.onKillFeed = onKillFeed || (() => {});
    this.onPortalWarp = onPortalWarp || (() => {});
    this.onSalvageHotrodEvolve = onSalvageHotrodEvolve || (() => {});
    this.onHitDamage = onHitDamage || (() => {});
    this.onTotaledKillCam = onTotaledKillCam || (() => {});
    this.audio = audio || null;
    this.decals = decals || null;
    this.nextGenVfx = nextGenVfx || null;
    this.livingWorld = livingWorld || null;
    this.onExplosionShock = onExplosionShock || null;
    this.onCameraKick = onCameraKick || null;
    this._renderMode = this.getRenderMode ? this.getRenderMode() : "remaster";

    this.combatGroup = new THREE.Group();
    this.combatGroup.name = "arena_combat_group";
    this.arenaGroup.add(this.combatGroup);

    this.particleTex = createSoftParticleTexture();

    // Shared auxiliary geometries
    this.geoTracer = new THREE.BoxGeometry(0.12, 0.12, 2.0);
    this.matTracer = new THREE.MeshBasicMaterial({ color: 0xfff2a6 });
    this.geoShockRing = new THREE.RingGeometry(0.65, 1.0, 28);
    this.geoShockRing.rotateX(-Math.PI / 2);
    this.geoPlank = new THREE.BoxGeometry(0.85, 0.14, 0.24);
    this.matPlank = new THREE.MeshStandardMaterial({ color: 0x6b5c3e, roughness: 0.85, metalness: 0.1 });
    this.matGreenPlank = new THREE.MeshStandardMaterial({ color: 0x2f5a2e, roughness: 0.85, metalness: 0.15 });
    this.matMetalDebris = new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.45, metalness: 0.75 });
    this.geoBeaconRing = new THREE.RingGeometry(1.15, 1.55, 24);
    this.geoBeaconRing.rotateX(-Math.PI / 2);
    this.geoRepairPad = new THREE.RingGeometry(3.4, 4.1, 32);
    this.geoRepairPad.rotateX(-Math.PI / 2);
    this.geoAIHoverCone = new THREE.ConeGeometry(0.32, 1.35, 8, 1, true);
    this.matAIHoverCone = new THREE.MeshBasicMaterial({
      color: 0x38e2ff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // Mortar 3D ground impact target marker
    this.mortarMarker = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 2.0, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0xd980ff,
        transparent: true,
        opacity: 0.8,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.mortarMarker.visible = false;
    this.combatGroup.add(this.mortarMarker);

    // Pooled dynamic explosion point light (only visible in PS1 mode; HD uses NextGenVfx 3-light pool!)
    this.blastLight = new THREE.PointLight(0xff8c2b, 0, 68);
    this.blastLight.visible = false;
    this.combatGroup.add(this.blastLight);
    this.blastLightDecay = 0;

    // Combat asset templates (from /assets/combat/combat_manifest.json)
    this.combatManifest = null;
    this.assetsLoadedQuality = null;
    this.weaponTemplates = {};        // mounted 3D weapons (COMMON[19] + flamer)
    this.projectileTemplates = {};    // real 3D projectiles (COMMON[19])
    this.crateTemplates = {};         // native PS1 Brown '?' & Green 'U.S. ARMY' crates (ROUTE66 XOBF[1]!)
    this.powerupTemplates = {};       // native 3D Chrome Wrench, Yellow Jammer, Blue X, Green Shield, Blue Hover Pod (XOBF[1]!)
    this.questItemTemplates = {};     // native 3D Quest Briefcase, Gas Can, Booby-Trap Bomb (XOBF[1] p[20..22]!)
    this.weaponPickupTemplates = {};  // native 3D spinning weapon pickups (XOBF[1] p[10..15]!)
    this.salvageTemplates = {};       // native 3D yellow salvage coins (XOBF[1] p[16..19]!)
    this.shieldTemplate = null;
    this.vfxBanks = {};

    // Authentic PS1 Player Combat State:
    // - Starts with Machine Gun (∞) ONLY, 3 EMPTY weapon slots, and 0 Special ammo (must find Green Crate!)
    this.progressStore = new VehicleProgressStore();
    this.player = {
      hp: 100,
      maxHp: 100,
      vehStats: getNormalizedVehicleStats(null),
      shield: 0,
      shieldMax: 50,
      doubleTimer: 0,         // Blue X Double Damage (2x)
      jammerTimer: 0,         // Yellow Zig-Zag Radar Jammer (blocks enemy lock!)
      hoverTimer: 0,          // Authentic PS1 I_Hover Pod Transformation & Flight (18s)!
      burnTimer: 0,           // Set on fire by Brimstone Burner
      specialAmmo: 0,         // Obtained ONLY from Green 'U.S. ARMY' Special Crate or lucky Brown '?' Crate!
      specialMax: 6,
      kills: 0,
      score: 0,
      salvage: 0,             // Yellow Salvage Upgrade Points!
      salvageBonuses: { speed: 0, accel: 0, armor: 0, avoid: 0 },
      activeSlot: -1,         // -1 = MG, 0..2 = 3 secondary slots, 3 = SPECIAL!
      slots: [null, null, null],
      mgMount: null,
      shieldNode: null,
      shieldFrames: [],
      vehicleRoot: null,
      hardpoints: FALLBACK_HARDPOINTS,
      fireCd: 0,
      deadTimer: 0,
      portalCd: 0,
      repairing: false,
      shake: 0,
      smokeCd: 0,
      flameCd: 0,
      recentHits: [],         // For authentic WHAMMY! multi-weapon combo detection
      hudDirty: true,
    };

    this.enemies = [];
    this.rivalCount = DEFAULT_RIVAL_COUNT;
    this.crates = [];         // Crates (Brown '?', Green 'U.S. ARMY'), floating 3D weapons & powerups
    this.salvageDrops = [];   // Dynamic spinning yellow Salvage coins popped from wrecked/totaled cars!
    this.portals = [];        // Authentic ROUTE66.DLL Portals (3x MineEntry + 2x Observatory Garage Bays)
    this.serviceStations = [];// 2x ServiceStation Repair Bays (canopy trigger p[540])
    this.interactiveProps = [];// 2x Launchable Giant Rockets + 1x Crater Meteorite
    this.breakableDoors = new Map(); // Breakable Observatory & ServiceStation garage bay doors
    this.disabledColliderNodes = new Set(); // Disabled OBB/Convex propNodes (broken doors, launched rockets, shattered meteor)
    this.projectiles = [];
    this.mines = [];
    this.beams = [];          // Instant laser / lightning special beams
    this.activeSpecialFX = []; // Persistent PS1 specials/combos (Steel Hook, Tractor Beam, Zero-G Dome, Time Warp, Oil/Smog Pools, Halo Decoy)
    this.scheduledEvents = []; // Deterministic cadenced shots & delayed strikes (cleaned on clearArena)
    this.flipbooks = [];
    this.particles = [];
    this.debris = [];
    this.shockwaves = [];

    this.lockedEnemy = null;
    this.manualTarget = null; // Set when player presses Tab/T ('Target Select')!
    this.lockState = "none";  // "none" | "acquiring" | "locked" | "jammed" | "wrecked"
    this.lockProgress = 0;
    this.spawnSeq = 0;

    // Authentic ROUTE66.DLL Stage Events (Giant Alien Ant, Rolling Donut, Police Speed-Trap, Animated Billboards, Drive-In Screen & 0xFxxx Rubble!)
    this.events = new Route66EventsSystem(this);

    this.gameMode = "ffa";
    this.questSystem = new ArenaQuestSystem(this);
  }

  get quest() { return this.questSystem.state; }
  clearQuestItems() { this.questSystem.clearItems(); }
  setGameMode(mode) { return this.questSystem.setMode(mode); }
  updateQuest(dt, elapsed, meta) { this.questSystem.update(dt, elapsed, meta); }

  _computeRoadWaypoint(ax, az, tx, tz, graph, car = null) {
    return planRoadWaypoint(ax, az, tx, tz, graph, {
      speed: car ? Math.hypot(car.vx, car.vz) : 0,
      sampleHeight: this.sampleHeight,
      blockedEdges: car?.blockedRouteEdges,
    });
  }

  getPlayerSpecialInfo() {
    const idx = this.getPlayerVehicleIndex();
    return VEHICLE_SPECIALS[idx] || VEHICLE_SPECIALS[0];
  }

  // -------------------------------------------------------------------------
  // 1. Preload Native PS1 / 4x HD Combat Assets (COMMON[19] + ROUTE66 XOBF[1])
  // -------------------------------------------------------------------------
  async ensureAssetsLoaded(renderMode) {
    const q = renderMode === "ps1" ? "ps1" : "hd";
    if (this.assetsLoadedQuality === q && this.combatManifest) return;

    if (!this.combatManifest) {
      const res = await fetch("/assets/combat/combat_manifest.json");
      this.combatManifest = await res.json();
    }

    const cm = this.combatManifest;
    const isPS1 = q === "ps1";

    const loadT = async (relUrl) => {
      const scn = await this.loadGlbClone(`/${relUrl}`);
      this.applyMaterials(scn, false);
      return scn;
    };

    const jobs = [];
    for (const [wid, info] of Object.entries(cm.weapons || {})) {
      jobs.push(loadT(info[q]).then((scn) => { this.weaponTemplates[wid] = scn; }));
    }
    for (const [pid, info] of Object.entries(cm.projectiles || {})) {
      jobs.push(loadT(info[q]).then((scn) => { this.projectileTemplates[pid] = scn; }));
    }
    for (const [cid, info] of Object.entries(cm.crates || {})) {
      jobs.push(loadT(info[q]).then((scn) => { this.crateTemplates[cid] = scn; }));
    }
    for (const [puid, info] of Object.entries(cm.powerups || {})) {
      jobs.push(loadT(info[q]).then((scn) => { this.powerupTemplates[puid] = scn; }));
    }
    for (const [qid, info] of Object.entries(cm.quest_items || {})) {
      jobs.push(loadT(info[q]).then((scn) => { this.questItemTemplates[qid] = scn; }));
    }
    for (const [wpid, info] of Object.entries(cm.weapon_pickups || {})) {
      jobs.push(loadT(info[q]).then((scn) => { this.weaponPickupTemplates[wpid] = scn; }));
    }
    for (const [svid, info] of Object.entries(cm.salvage || {})) {
      jobs.push(loadT(info[q]).then((scn) => { this.salvageTemplates[svid] = scn; }));
    }
    jobs.push(loadT(cm.fx.shield[q]).then((scn) => { this.shieldTemplate = scn; }));

    for (const [vname, vinfo] of Object.entries(cm.vfx || {})) {
      jobs.push(
        loadImageAsync(`/${vinfo[q]}`).then((img) => {
          this.vfxBanks[vname] = {
            frames: sliceFlipbookFrames(img, vinfo.frames, isPS1),
            fps: vinfo.fps,
            additive: vinfo.additive,
            aspect: vinfo.aspect,
            scale: vinfo.scale,
          };
        })
      );
    }

    await Promise.all(jobs);
    this.assetsLoadedQuality = q;
  }

  getVehicleHardpoints(vehIdx, variant, renderMode) {
    const manifest = this.getManifest();
    const q = renderMode === "ps1" ? "ps1" : "hd";
    const veh = manifest?.vehicles?.[vehIdx];
    const hp = veh?.hardpoints?.[variant]?.[q] || veh?.hardpoints?.upgraded?.[q] || veh?.hardpoints?.stock?.[q];
    if (!hp) return FALLBACK_HARDPOINTS;
    // Map flamer cleanly onto cannon/mg roof mount if dedicated socket isn't separate
    const merged = { ...FALLBACK_HARDPOINTS, ...hp };
    if (!hp.flamer && hp.cannon) merged.flamer = [hp.cannon[0], hp.cannon[1], hp.cannon[2] + 0.15];
    return merged;
  }

  // -------------------------------------------------------------------------
  // 2. Physical 3D Weapon Hardpoint Mounting & Recoil Rig
  // -------------------------------------------------------------------------
  _applyWeaponMetallicProfile(mount, isPS1 = false) {
    if (!mount?.heatMats?.length) return;
    const isHeavySteel = ["cannon", "mg", "mortar", "bruiser", "flamer"].includes(mount.id);
    for (const m of mount.heatMats) {
      if (isPS1) {
        m.metalness = 0.0;
        m.roughness = 0.90;
        m.envMapIntensity = 1.0;
        m.emissiveIntensity = 0;
      } else {
        m.metalness = isHeavySteel ? 0.74 : 0.58;
        m.roughness = 0.34;
        m.envMapIntensity = 1.35;
        if (m.emissive) m.emissive.setHex(0xff5a18);
        const h = mount.heat || 0;
        m.emissiveIntensity = h * h * 1.55;
      }
    }
  }

  _disposeMountResources(mount) {
    if (!mount?.heatMats?.length) return;
    for (const m of mount.heatMats) {
      try {
        m.dispose();
      } catch {}
    }
    mount.heatMats = [];
  }

  _triggerMountFire(mount, wepId) {
    if (!mount) return;
    mount.recoil = 1.0;
    const step =
      wepId === "mg" ? 0.22 :
      wepId === "flamer" ? 0.35 :
      wepId === "rockets" || wepId === "homing" ? 0.68 :
      0.95;
    mount.heat = Math.min(1.0, (mount.heat || 0) + step);
  }

  _buildMountedWeaponNode(wepId, hardpoints) {
    const tmpl = this.weaponTemplates[wepId];
    if (!tmpl) return null;
    const clone = tmpl.clone(true);
    this.applyMaterials(clone, false);

    // Clone materials per weapon mount so brushed metal PBR & thermal barrel glow are independent
    const clonedMap = new Map();
    const heatMats = [];
    clone.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const cloneMat = (m) => {
        if (!m) return m;
        if (clonedMap.has(m)) return clonedMap.get(m);
        const cm = m.clone();
        clonedMap.set(m, cm);
        heatMats.push(cm);
        return cm;
      };
      obj.material = Array.isArray(obj.material) ? obj.material.map(cloneMat) : cloneMat(obj.material);
    });

    const mountRoot = new THREE.Group();
    mountRoot.name = `mounted_wep_${wepId}`;
    const hp = hardpoints[wepId] || FALLBACK_HARDPOINTS[wepId] || [0, 1.75, 0];
    mountRoot.position.set(hp[0], hp[1] + 0.03, hp[2]);

    const recoilPivot = new THREE.Group();
    recoilPivot.add(clone);
    mountRoot.add(recoilPivot);

    let barrelNode = null;
    let muzzleMarker = null;
    clone.traverse((obj) => {
      if (obj.name === "barrel") barrelNode = obj;
      if (obj.name === "muzzle") muzzleMarker = obj;
    });

    let muzzleLocal;
    if (wepId === "homing") {
      muzzleLocal = new THREE.Vector3(0, 0.36, 0.85);
    } else if (wepId === "rockets") {
      muzzleLocal = new THREE.Vector3(0.0, 0.05, 0.65);
    } else if (muzzleMarker) {
      muzzleLocal = muzzleMarker.position.clone();
    } else {
      const m = this.combatManifest?.weapons?.[wepId]?.muzzle || [0, 0.25, 0.9];
      muzzleLocal = new THREE.Vector3(m[0], m[1], m[2]);
    }

    const animTarget = barrelNode || recoilPivot;
    const basePos = animTarget.position.clone();

    const mount = {
      id: wepId,
      node: mountRoot,
      recoilPivot,
      animTarget,
      basePos,
      muzzleLocal,
      recoil: 0,
      heat: 0,
      heatMats,
    };
    this._applyWeaponMetallicProfile(mount, this._renderMode === "ps1");
    return mount;
  }

  _buildShieldDomeNode() {
    if (!this.shieldTemplate) return { node: null, frames: [] };
    const clone = this.shieldTemplate.clone(true);
    const frames = [];
    clone.traverse((obj) => {
      if (obj.name && obj.name.startsWith("anim_fx_")) {
        const m = obj.name.match(/_f(\d+)_of_/);
        if (m) frames[Number(m[1])] = obj;
      }
      if (obj.isMesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          mat.transparent = true;
          mat.blending = THREE.AdditiveBlending;
          mat.depthWrite = false;
          mat.side = THREE.DoubleSide;
          mat.opacity = 0.72;
          if (mat.color) mat.color.setHex(0x66ff99);
          mat.needsUpdate = true;
        }
        obj.castShadow = false;
        obj.receiveShadow = false;
      }
    });
    const wrap = new THREE.Group();
    wrap.name = "mounted_shield_dome";
    wrap.scale.set(1.22, 1.65, 1.55);
    wrap.position.set(0, 0.15, 0);
    wrap.visible = false;
    wrap.add(clone);
    return { node: wrap, frames };
  }

  attachPlayerVehicle(vehicleRoot, vehIdx, variant, renderMode) {
    this._renderMode = renderMode || (this.getRenderMode ? this.getRenderMode() : "remaster");
    this.nativeControllers?.clear();
    if (this.player.vehicleRoot) {
      if (this.player.mgMount?.node) {
        this.player.vehicleRoot.remove(this.player.mgMount.node);
        this._disposeMountResources(this.player.mgMount);
      }
      if (this.player.shieldNode) this.player.vehicleRoot.remove(this.player.shieldNode);
      if (this.player.companionRig?.group) this.player.vehicleRoot.remove(this.player.companionRig.group);
      for (const s of this.player.slots) {
        if (s?.mount?.node) {
          this.player.vehicleRoot.remove(s.mount.node);
          this._disposeMountResources(s.mount);
        }
      }
    }

    if (this.player.vehicleIndex !== vehIdx) {
      this.savePlayerProgress();
      const saved = this.progressStore?.load(vehIdx);
      this.player.salvage = saved?.salvage || 0;
      this.player.salvageBonuses = saved?.bonuses || { speed: 0, accel: 0, armor: 0, avoid: 0 };
      this.player.hotrodUnlocked = saved?.hotrodUnlocked || false;
    }
    this.player.vehicleIndex = vehIdx;
    this.player.variant = variant;
    this.player.vehicleRoot = vehicleRoot;
    this.player.hardpoints = this.getVehicleHardpoints(vehIdx, variant, renderMode);

    // Sync authentic SLUS_008.68 Armor / Mass / Avoidance stats for this vehicle!
    const vehManifest = this.getManifest?.();
    const vehEntry = vehManifest?.vehicles?.[vehIdx];
    this.player.rawStats = vehEntry?.raw_stats;
    const st = getNormalizedVehicleStats(vehEntry?.raw_stats);
    const prevRatio = this.player.maxHp > 0 ? this.player.hp / this.player.maxHp : 1;
    this.player.vehStats = st;
    this.player.maxHp = getVehicleMaxHp(this.player.rawStats, variant, this.player.salvageBonuses.armor);
    this.player.hp = this.player.deadTimer > 0 || this.player.hp <= 0 ? 0
      : Math.min(this.player.maxHp, Math.max(1, Math.round(prevRatio * this.player.maxHp)));

    if (!vehicleRoot || !this.combatManifest) return;

    this.player.mgMount = this._buildMountedWeaponNode("mg", this.player.hardpoints);
    if (this.player.mgMount) vehicleRoot.add(this.player.mgMount.node);

    for (let i = 0; i < MAX_WEAPON_SLOTS; i++) {
      const slot = this.player.slots[i];
      if (slot) {
        slot.mount = this._buildMountedWeaponNode(slot.id, this.player.hardpoints);
        if (slot.mount) vehicleRoot.add(slot.mount.node);
      }
    }

    const sh = this._buildShieldDomeNode();
    this.player.shieldNode = sh.node;
    this.player.shieldFrames = sh.frames;
    if (sh.node) {
      sh.node.visible = this.player.shield > 0;
      vehicleRoot.add(sh.node);
    }
    this.player.companionRig = this._buildCompanionRig(vehIdx, variant);
    if (this.player.companionRig?.group) vehicleRoot.add(this.player.companionRig.group);
    this.player.hudDirty = true;
  }

  _buildCompanionRig(vehIdx, variant) {
    const bank = variant === 'upgraded' ? 'upgraded' : 'stock';
    if (vehIdx !== 15 && vehIdx !== 16 && vehIdx !== 17) return null;
    const group = new THREE.Group();
    const items = [];
    if (vehIdx === 15) {
      // VERTIGO.DLL Phase 0: persistent orbiting Star Power satellite
      const t = this.projectileTemplates?.[`star_sat_${bank}`];
      if (!t) return null;
      const m = t.clone(true);
      m.position.set(0, 5.2, -0.6);
      group.add(m);
      items.push(m);
      return { kind: 'star_sat', group, items };
    }
    if (vehIdx === 16) {
      // HALFTRAK.DLL 0x145C: 3 orbiting Hades Gate charge orbs
      const t = this.projectileTemplates?.[`hades_orb_${bank}`];
      if (!t) return null;
      for (let i = 0; i < 3; i++) {
        const m = t.clone(true);
        group.add(m);
        items.push(m);
      }
      return { kind: 'hades_orbs', group, items };
    }
    // FRONTIER.DLL State 0: persistent circling Spirit Eagle
    const t = this.projectileTemplates?.[`tribal_eagle_${bank}`];
    if (!t) return null;
    const m = t.clone(true);
    group.add(m);
    items.push(m);
    return { kind: 'tribal_eagle', group, items };
  }

  _updateCompanionRig(rig, car, specialAmmo, elapsed) {
    if (!rig?.group) return;
    const busy = Boolean(car?.nativeControl || this.nativeControllers?.busy(car));
    if (rig.kind === 'star_sat') {
      rig.group.visible = !busy;
      if (rig.group.visible && rig.items[0]) {
        const m = rig.items[0];
        m.position.set(Math.sin(elapsed * 1.4) * 1.1, 5.2 + Math.sin(elapsed * 2.6) * 0.35, -0.6 + Math.cos(elapsed * 1.4) * 1.1);
        m.rotation.y = elapsed * 2.8;
        m.rotation.x = Math.sin(elapsed * 1.9) * 0.16;
      }
    } else if (rig.kind === 'hades_orbs') {
      rig.group.visible = !car?.nativeControl;
      const visibleCount = Math.min(3, Math.max(0, specialAmmo || 0));
      for (let i = 0; i < rig.items.length; i++) {
        const orb = rig.items[i];
        orb.visible = i < visibleCount;
        if (!orb.visible) continue;
        const ang = elapsed * 2.2 + (i * Math.PI * 2) / 3;
        orb.position.set(Math.cos(ang) * 2.4, 3.1 + Math.sin(elapsed * 3.1 + i) * 0.32, Math.sin(ang) * 2.4);
        orb.rotation.y = -ang;
      }
    } else if (rig.kind === 'tribal_eagle') {
      rig.group.visible = !busy;
      if (rig.group.visible && rig.items[0]) {
        const m = rig.items[0];
        const ang = elapsed * 1.55;
        m.position.set(Math.cos(ang) * 3.8, 5.6 + Math.sin(elapsed * 2.2) * 0.45, Math.sin(ang) * 3.8);
        m.rotation.y = -ang;
        m.rotation.z = 0.28 + Math.sin(elapsed * 5.0) * 0.08;
      }
    }
  }

  resetPlayerLoadout() {
    if (this.player.vehicleRoot) {
      for (const s of this.player.slots) {
        if (s?.mount?.node) this.player.vehicleRoot.remove(s.mount.node);
        if (s?.mount) this._disposeMountResources(s.mount);
      }
    }
    this.player.maxHp = getVehicleMaxHp(this.player.rawStats, this.player.variant, this.player.salvageBonuses.armor);
    this.player.hp = this.player.maxHp;
    this.player.shield = 0;
    this.player.doubleTimer = 0;
    this.player.jammerTimer = 0;
    this.player.hoverTimer = 0;
    this.player.burnTimer = 0;
    this.player.specialAmmo = 0; // Must find a Green 'U.S. ARMY' Special Crate!
    this.player.activeSlot = -1; // Always start with MG ONLY!
    this.player.slots = [null, null, null];
    this.player.fireCd = 0;
    this.player.deadTimer = 0;
    this.player.portalCd = 0;
    this.player.shake = 0;
    this.player.recentHits = [];
    if (this.player.shieldNode) this.player.shieldNode.visible = false;
    this.player.hudDirty = true;
  }

  savePlayerProgress() {
    this.progressStore?.save(this.player.vehicleIndex, {
      salvage: this.player.salvage, bonuses: this.player.salvageBonuses,
      hotrodUnlocked: this.player.hotrodUnlocked === true,
    });
  }

  applySalvageUpgrade(kind) {
    if (!['speed', 'accel', 'armor', 'avoid'].includes(kind)) return;
    this.player.salvage++;
    const previous = this.player.salvageBonuses[kind] || 0;
    this.player.salvageBonuses[kind] = Math.min(5, previous + 1);
    this.player.maxHp = getVehicleMaxHp(this.player.rawStats, this.player.variant, this.player.salvageBonuses.armor);
    if (kind === 'armor' && previous < 5) this.player.hp = Math.min(this.player.maxHp, this.player.hp + 15);
    this.savePlayerProgress();
  }

  applyHotrodEvolution() {
    if (this.player.variant === 'upgraded') return;
    this.player.variant = 'upgraded';
    this.player.hotrodUnlocked = true;
    this.player.maxHp = getVehicleMaxHp(this.player.rawStats, 'upgraded', this.player.salvageBonuses.armor);
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + 25);
    this.savePlayerProgress();
  }

  getActivePlayerWeapon() {
    if (this.player.activeSlot === 3 && this.player.specialAmmo > 0) {
      const sp = this.getPlayerSpecialInfo();
      return {
        id: "special",
        name: `SPECIAL: ${sp.name}`,
        short: "SPECIAL",
        color: "#39ff88",
        unlimited: false,
        comboName: null,
        comboCost: 0,
        icon: "/assets/combat/hud/icon_special.png",
      };
    }
    if (this.player.activeSlot >= 0 && this.player.activeSlot < MAX_WEAPON_SLOTS && this.player.slots[this.player.activeSlot]) {
      return WEAPONS_DB[this.player.slots[this.player.activeSlot].id];
    }
    return WEAPONS_DB.mg;
  }

  selectSlot(slotIdx) {
    if (slotIdx === -1) {
      this.player.activeSlot = -1;
      this.player.hudDirty = true;
      this.audio?.playShared("weapon_switch");
      return;
    }
    if (slotIdx === 3) {
      if (this.player.specialAmmo > 0) {
        this.player.activeSlot = 3;
        this.player.hudDirty = true;
        this.audio?.playShared("weapon_switch");
      }
      return;
    }
    if (slotIdx >= 0 && slotIdx < MAX_WEAPON_SLOTS && this.player.slots[slotIdx]) {
      this.player.activeSlot = slotIdx;
      this.player.hudDirty = true;
      this.audio?.playShared("weapon_switch");
    }
  }

  cycleWeapon(delta) {
    const order = [-1];
    for (let i = 0; i < MAX_WEAPON_SLOTS; i++) {
      if (this.player.slots[i]) order.push(i);
    }
    if (this.player.specialAmmo > 0) order.push(3);
    if (order.length <= 1) {
      this.player.activeSlot = -1;
      return;
    }
    const curPos = Math.max(0, order.indexOf(this.player.activeSlot));
    const nextPos = ((curPos + delta) % order.length + order.length) % order.length;
    this.player.activeSlot = order[nextPos];
    this.player.hudDirty = true;
    this.audio?.playShared("weapon_switch");
  }

  // Authentic PS1 'Target Select' button (Tab / T): manually cycle locked enemy!
  cycleLockedTarget() {
    const pc = this.getPlayerCar();
    const candidates = this.enemies
      .filter((e) => e.alive)
      .sort((a, b) => Math.hypot(a.x - pc.x, a.z - pc.z) - Math.hypot(b.x - pc.x, b.z - pc.z));
    if (!candidates.length) {
      this.manualTarget = null;
      this.lockedEnemy = null;
      return;
    }
    const curIdx = candidates.indexOf(this.lockedEnemy);
    const next = candidates[(curIdx + 1) % candidates.length];
    this.manualTarget = next;
    this.lockedEnemy = next;
    this.lockProgress = 0.45;
    this.onPopup(`TARGET LOCK: ${next.name.toUpperCase()}`, "#ffe066");
  }

  equipWeaponOnPlayer(wepId) {
    const def = WEAPONS_DB[wepId];
    if (!def || def.unlimited) return false;

    const existingIdx = this.player.slots.findIndex((s) => s && s.id === wepId);
    if (existingIdx >= 0) {
      const slot = this.player.slots[existingIdx];
      const before = slot.ammo;
      slot.ammo = Math.min(def.maxAmmo, slot.ammo + def.pickupAmmo);
      const gained = slot.ammo - before;
      this.player.activeSlot = existingIdx;
      this.player.hudDirty = true;
      this.audio?.playPickup("wep_pickup");
      this.onPopup(`${def.name} +${gained || def.pickupAmmo} AMMO`, def.color);
      return true;
    }

    let targetSlot = this.player.slots.findIndex((s) => s === null);
    let replacedName = null;
    if (targetSlot < 0) {
      targetSlot = (this.player.activeSlot >= 0 && this.player.activeSlot < MAX_WEAPON_SLOTS) ? this.player.activeSlot : 0;
      const old = this.player.slots[targetSlot];
      if (old) {
        replacedName = WEAPONS_DB[old.id].short;
        if (old.mount?.node && this.player.vehicleRoot) this.player.vehicleRoot.remove(old.mount.node);
        if (old.mount) this._disposeMountResources(old.mount);
      }
    }

    const mount = this._buildMountedWeaponNode(wepId, this.player.hardpoints);
    if (mount && this.player.vehicleRoot) this.player.vehicleRoot.add(mount.node);
    this.player.slots[targetSlot] = { id: wepId, ammo: def.pickupAmmo, maxAmmo: def.maxAmmo, mount };
    this.player.activeSlot = targetSlot;
    this.player.hudDirty = true;

    const pc = this.getPlayerCar();
    this.spawnFlipbook("sparks", pc.x, pc.y + 1.9, pc.z, 0.55);
    this.audio?.playPickup("wep_pickup");
    this.onPopup(
      replacedName
        ? `MOUNTED ${def.name} (SLOT ${targetSlot + 1} • TROCOU ${replacedName})`
        : `MOUNTED ${def.name} (SLOT ${targetSlot + 1}/3)`,
      def.color
    );
    return true;
  }

  grantSpecialToPlayer(amount = 4) {
    const sp = this.getPlayerSpecialInfo();
    this.player.specialAmmo = Math.min(this.player.specialMax, this.player.specialAmmo + amount);
    this.player.activeSlot = 3; // Highlight newly acquired Green Special!
    this.player.hudDirty = true;
    const pc = this.getPlayerCar();
    this.spawnFlipbook("sparks", pc.x, pc.y + 2.0, pc.z, 0.85, { color: 0x39ff88 });
    this.audio?.playPickup("green_special");
    this.onPopup(`SPECIAL: ${sp.name} (+${amount})!`, "#39ff88");
  }

  dropActiveWeapon() {
    const idx = this.player.activeSlot;
    if (idx < 0 || idx >= MAX_WEAPON_SLOTS || !this.player.slots[idx]) return;
    const old = this.player.slots[idx];
    const def = WEAPONS_DB[old.id];
    if (old.mount?.node && this.player.vehicleRoot) this.player.vehicleRoot.remove(old.mount.node);
    if (old.mount) this._disposeMountResources(old.mount);
    this.player.slots[idx] = null;
    this.player.activeSlot = -1;
    this.player.hudDirty = true;
    const pc = this.getPlayerCar();
    this.spawnFlipbook("smoke_puff", pc.x, pc.y + 1.8, pc.z, 0.75);
    this.audio?.playShared("weapon_drop");
    this.onPopup(`SOLTOU ${def.name}`, "#a5b1c2");
  }

  _consumePlayerSlotAmmo(slotIdx, amount = 1) {
    const slot = this.player.slots[slotIdx];
    if (!slot) return;
    slot.ammo = Math.max(0, slot.ammo - amount);
    if (slot.ammo <= 0) {
      const def = WEAPONS_DB[slot.id];
      if (slot.mount?.node && this.player.vehicleRoot) this.player.vehicleRoot.remove(slot.mount.node);
      if (slot.mount) this._disposeMountResources(slot.mount);
      this.player.slots[slotIdx] = null;
      const nextOcc = this.player.slots.findIndex((s) => s !== null);
      this.player.activeSlot = nextOcc >= 0 ? nextOcc : -1;
      const pc = this.getPlayerCar();
      this.spawnFlipbook("sparks", pc.x, pc.y + 1.75, pc.z, 0.5);
      this.onPopup(`${def.name} SEM MUNIÇÃO`, "#ff8c2b");
    }
    this.player.hudDirty = true;
  }

  // -------------------------------------------------------------------------
  // 3. Native PS1 Crates (Brown '?' & Rare Green 'U.S. ARMY'), Pickups,
  //    3x Mine Tunnel Portals, 2x Service Stations & Interactive Props!
  // -------------------------------------------------------------------------
  clearArenaFeatures() {
    for (const cr of this.crates) this.combatGroup.remove(cr.group);
    for (const sv of this.salvageDrops) this.combatGroup.remove(sv.group);
    for (const st of this.serviceStations) this.combatGroup.remove(st.group);
    this.crates = [];
    this.salvageDrops = [];
    this.portals = [];
    this.serviceStations = [];
    this.interactiveProps = [];
    this.breakableDoors.clear();
    this.disabledColliderNodes.clear();
    this.decals?.clear();
  }

  bindArenaInteractiveProps(propsScene) {
    const meta = this.getArenaMeta();
    this.interactiveProps = [];
    this.breakableDoors.clear();
    this.disabledColliderNodes.clear();
    if (!meta || !propsScene) return;
    for (const ip of meta.interactive_props || []) {
      const node = propsScene.getObjectByName(ip.node_name);
      if (!node) continue;
      this.interactiveProps.push({
        ...ip,
        node,
        origY: node.position.y,
        origVis: true,
        curHp: ip.hp,
        state: "intact", // "intact" | "launching" | "destroyed"
        velY: 0,
        timer: 0,
      });
    }
    for (const bd of meta.breakable_doors || []) {
      const node = propsScene.getObjectByName(bd.node_name);
      if (!node) continue;
      node.visible = true;
      this.breakableDoors.set(bd.node_name, {
        ...bd,
        node,
        curHp: bd.hp || 18,
        broken: false,
      });
    }
  }

  breakDoor(nodeName, attackerIsPlayer = false, silent = false) {
    const door = this.breakableDoors.get(nodeName);
    if (!door || door.broken) return false;
    door.broken = true;
    door.curHp = 0;
    door.node.visible = false;
    this.disabledColliderNodes.add(nodeName);
    this.spawnWoodSplinters(door.x, door.y + 0.4, door.z, 10, true);
    this.nextGenVfx?.spawnSparkBurst(door.x, door.y + 0.5, door.z, 16, 12);
    this.spawnFlipbook("sparks", door.x, door.y + 0.5, door.z, 0.9);
    this.spawnFlipbook("smoke_puff", door.x, door.y + 0.4, door.z, 1.0);
    this.audio?.playBuildingCollapse(door.x, door.y + 0.5, door.z, false);
    if (attackerIsPlayer && !silent) {
      const isObs = nodeName.startsWith("obj_Observatory_");
      this.onPopup(isObs ? "PORTA DO OBSERVATÓRIO ABERTA!" : "PORTA DA GARAGEM ABERTA!", "#ff9f43");
    }
    return true;
  }

  damageBreakableDoor(nodeName, dmg, attackerIsPlayer = false) {
    const door = this.breakableDoors.get(nodeName);
    if (!door || door.broken) return;
    door.curHp -= dmg;
    if (door.curHp <= 0) {
      this.breakDoor(nodeName, attackerIsPlayer, false);
    }
  }

  spawnArenaFeatures() {
    const meta = this.getArenaMeta();
    if (!meta || !this.combatManifest) return;
    this.clearArenaFeatures();

    // --- A) Authentic PS1 Portals (3x MineEntry Tunnel Entrances + 2x Observatory Garage Bays) ---
    //     100% PS1 authentic appearance: ZERO glowing cyan vortex disc — ONLY the native timber/garage
    //     doorway frame with pure pitch-black void opening inside!
    for (let i = 0; i < (meta.portals || []).length; i++) {
      this.portals.push({ ...meta.portals[i], index: i });
    }

    // --- B) 2x Service Station Canopy Repair Bays (exact p[540] fl=4 location) ---
    for (const st of meta.service_stations || []) {
      const group = new THREE.Group();
      group.position.set(st.x, st.y + 0.16, st.z);
      const padMat = new THREE.MeshBasicMaterial({
        color: 0x2ed573,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const pad = new THREE.Mesh(this.geoRepairPad, padMat);
      group.add(pad);
      this.combatGroup.add(group);
      this.serviceStations.push({ ...st, group, pad });
    }

    // --- C) 100% Authentic ROUTE66.EXP Pickup & Crate Locations (Decoded via SLUS_008.68 0x8004A970 / 0x8004AB18!) ---
    //     - Zero invented/synthetic spots! Every crate, spinning 3D weapon, Green 'U.S. ARMY' Special Crate,
    //       Wrench, Shield, 2x Damage, Radar Jammer & Elevated Jump Pod sits at its EXACT native ROUTE66.EXP coordinates!
    //     - Shared `oid` groups (SLUS_008.68 @ 0x8004AC6C) keep 1 active item per group and rotate spots on respawn!
    const rawSpawns = meta.pickup_spawns || [];
    const byOid = new Map();
    const soloSpawns = [];
    for (const sp of rawSpawns) {
      if (sp.oid) {
        if (!byOid.has(sp.oid)) byOid.set(sp.oid, []);
        byOid.get(sp.oid).push(sp);
      } else {
        soloSpawns.push([sp]);
      }
    }
    const groups = [...byOid.values(), ...soloSpawns];

    let wepCursor = 0;
    let puCursor = 0;
    const POWERUP_ROT = ["shield", "double", "jammer"];

    const resolveSpawnDef = (sp) => {
      const pool = sp.pool || [];
      let kind = sp.kind;
      let wepId = null;
      if (kind === "brown_crate" || kind === "wep_pickup") {
        const wepChoices = pool.filter((p) => STANDARD_WEAPON_POOL.includes(p));
        const src = wepChoices.length ? wepChoices : STANDARD_WEAPON_POOL;
        wepId = src[wepCursor % src.length];
        wepCursor++;
      } else if (kind === "powerup_mix") {
        const puChoices = pool.filter((p) => p === "shield" || p === "double" || p === "jammer" || p === "wrench");
        const src = puChoices.length ? puChoices : POWERUP_ROT;
        kind = src[puCursor % src.length];
        puCursor++;
      }
      return {
        kind,
        wepId,
        x: sp.x,
        y: sp.y,
        z: sp.z,
        yaw: sp.yaw || 0,
        elevated: Boolean(sp.elevated),
        pool,
      };
    };

    for (let gi = 0; gi < groups.length; gi++) {
      const grp = groups[gi];
      const sp = grp[0];
      const resolved = resolveSpawnDef(sp);
      this._addArenaPickupEntity({ ...resolved, altSpots: grp, spotIdx: 0 }, gi);
    }
  }

  _addArenaPickupEntity(item, id) {
    const gy = this.sampleHeight(item.x, item.z);
    const py = item.elevated && item.y !== undefined ? item.y : gy;
    const group = new THREE.Group();
    group.position.set(item.x, py, item.z);

    let crateMesh = null;
    let droppedMesh = null;
    let powerupMesh = null;
    let beaconColor = 0xff9f43;
    const isCrate = item.kind === "brown_crate" || item.kind === "green_special";

    if (item.kind === "brown_crate") {
      beaconColor = 0xd49b4b;
      if (this.crateTemplates.brown) {
        crateMesh = this.crateTemplates.brown.clone(true);
        crateMesh.rotation.y = item.yaw || 0;
        group.add(crateMesh);
      }
      const wTmpl = this.weaponPickupTemplates[item.wepId] || this.weaponTemplates[item.wepId];
      if (wTmpl) {
        droppedMesh = wTmpl.clone(true);
        droppedMesh.position.y = 1.35;
        droppedMesh.visible = false;
        group.add(droppedMesh);
      }
    } else if (item.kind === "green_special") {
      beaconColor = 0x26ff66;
      if (this.crateTemplates.green) {
        crateMesh = this.crateTemplates.green.clone(true);
        crateMesh.rotation.y = item.yaw || 0;
        group.add(crateMesh);
      }
    } else if (item.kind === "wep_pickup") {
      const def = WEAPONS_DB[item.wepId] || WEAPONS_DB.rockets;
      beaconColor = new THREE.Color(def.color).getHex();
      const wTmpl = this.weaponPickupTemplates[item.wepId] || this.weaponTemplates[item.wepId];
      if (wTmpl) {
        powerupMesh = wTmpl.clone(true);
        powerupMesh.position.y = 1.35;
        group.add(powerupMesh);
      }
    } else if (item.kind === "hover") {
      beaconColor = 0x38e2ff;
      const pTmpl = this.powerupTemplates.hover || this.powerupTemplates.shield || this.powerupTemplates.double;
      if (pTmpl) {
        powerupMesh = pTmpl.clone(true);
        powerupMesh.position.y = 1.25;
        group.add(powerupMesh);
      }
    } else {
      beaconColor =
        item.kind === "wrench" ? 0x2ed573 :
        item.kind === "shield" ? 0x39ff88 :
        item.kind === "double" ? 0x00d8ff :
        0xffd32a; // jammer
      const pTmpl = this.powerupTemplates[item.kind] || this.powerupTemplates.wrench;
      if (pTmpl) {
        powerupMesh = pTmpl.clone(true);
        powerupMesh.position.y = 1.45;
        group.add(powerupMesh);
      }
    }

    const ringMat = new THREE.MeshBasicMaterial({
      color: beaconColor,
      transparent: true,
      opacity: item.kind === "green_special" ? 0.80 : item.elevated ? 0.65 : isCrate ? 0.34 : 0.54,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(this.geoBeaconRing, ringMat);
    ring.position.y = item.elevated ? 0.05 : 0.14;
    if (item.kind === "green_special") ring.scale.setScalar(1.35);
    group.add(ring);

    this.combatGroup.add(group);
    this.crates.push({
      id,
      kind: item.kind, // "brown_crate" | "green_special" | "wep_pickup" | "wrench" | "shield" | "double" | "jammer" | "hover"
      wepId: item.wepId,
      x: item.x,
      y: py,
      z: item.z,
      elevated: Boolean(item.elevated),
      altSpots: item.altSpots || null,
      spotIdx: item.spotIdx || 0,
      group,
      crateMesh,
      droppedMesh,
      powerupMesh,
      ring,
      state: isCrate ? "intact" : "pickup",
      hp: item.kind === "green_special" ? 14 : 9,
      respawn: 0,
      phase: id * 1.13,
      temporary: Boolean(item.temporary),
    });
  }

  smashCrateOpen(cr, instantCollector = null) {
    if (cr.state !== "intact") return;
    const isGreen = cr.kind === "green_special";
    this.audio?.playCrateSmash(cr.x, cr.y + 0.9, cr.z, isGreen);
    this.spawnWoodSplinters(cr.x, cr.y + 0.9, cr.z, 9, false, isGreen);
    this.nextGenVfx?.spawnSparkBurst(cr.x, cr.y + 1.0, cr.z, isGreen ? 24 : 12, 13, isGreen ? 0xb8ffcf : 0xffe8a0, isGreen ? 0x26ff66 : 0xff7722);
    this.spawnFlipbook("sparks", cr.x, cr.y + 1.0, cr.z, 0.62, { color: isGreen ? 0x4dff88 : 0xffcf5c });
    this.spawnFlipbook("smoke_puff", cr.x, cr.y + 0.9, cr.z, 0.85);

    if (cr.crateMesh) cr.crateMesh.visible = false;

    if (instantCollector === "player") {
      cr.state = "respawning";
      cr.respawn = isGreen ? 42.0 : 20.0;
      cr.group.visible = false;
      this._awardCrateContentsToPlayer(cr);
      this.player.score += isGreen ? 350 : 150;
    } else if (instantCollector && instantCollector.alive) {
      cr.state = "respawning";
      cr.respawn = isGreen ? 42.0 : 20.0;
      cr.group.visible = false;
      if (isGreen) {
        instantCollector.specialAmmo = Math.min(4, instantCollector.specialAmmo + 3);
        this.onKillFeed(`${instantCollector.name.toUpperCase()} PEGOU CAIXA VERDE ESPECIAL!`, "#39ff88");
      } else {
        this.equipWeaponOnEnemy(instantCollector, cr.wepId);
      }
    } else {
      // Shot open from afar!
      if (isGreen) {
        // Green crate stays glowing green open pickup ready to grab!
        cr.state = "open";
        if (cr.crateMesh) {
          cr.crateMesh.visible = true;
          cr.crateMesh.scale.setScalar(0.65);
          cr.crateMesh.position.y = 0.8;
        }
        cr.ring.material.opacity = 0.9;
      } else {
        cr.state = "open";
        if (cr.droppedMesh) cr.droppedMesh.visible = true;
        cr.ring.material.opacity = 0.78;
      }
    }
  }

  _awardCrateContentsToPlayer(cr) {
    if (cr.kind === "green_special") {
      this.grantSpecialToPlayer(4);
      return;
    }
    // Brown '?' Surprise Crate: standard weapon + lucky PS1 surprise (+2 SPECIAL or HOVER PODS!)
    this.equipWeaponOnPlayer(cr.wepId);
    if (cr.kind === "brown_crate") {
      const r = Math.random();
      if (r < 0.16) {
        this.grantSpecialToPlayer(2);
      } else if (r < 0.30) {
        this.activatePlayerHoverPods(18.0);
      }
    }
  }

  activatePlayerHoverPods(duration = 18.0) {
    this.player.hoverTimer = Math.max(this.player.hoverTimer, duration);
    this.player.shield = Math.min(this.player.shieldMax, this.player.shield + 25);
    if (this.player.shieldNode) this.player.shieldNode.visible = true;
    const pc = this.getPlayerCar();
    pc.vy = Math.max(pc.vy || 0, 10.5);
    this.audio?.playPickup("hover");
    this.onPopup("HOVER PODS ATIVOS (18s) — SEGURE ESPAÇO PARA VOAR!", "#38e2ff");
    this.player.hudDirty = true;
  }

  collectPickupByPlayer(cr) {
    if (cr.state === "respawning") return;
    if (cr.state === "intact") {
      this.smashCrateOpen(cr, "player");
      return;
    }

    const isGreen = cr.kind === "green_special";
    if (cr.temporary) {
      this.combatGroup.remove(cr.group);
      const idx = this.crates.indexOf(cr);
      if (idx >= 0) this.crates.splice(idx, 1);
    } else {
      cr.state = "respawning";
      cr.respawn = isGreen ? 42.0 : 21.0;
      cr.group.visible = false;
      if (cr.droppedMesh) cr.droppedMesh.visible = false;
      if (cr.crateMesh) { cr.crateMesh.scale.setScalar(1); cr.crateMesh.position.y = 0; }
    }

    if (cr.kind === "green_special") {
      this.grantSpecialToPlayer(4);
      this.player.score += 350;
    } else if (cr.kind === "brown_crate" || cr.kind === "wep_pickup") {
      this.equipWeaponOnPlayer(cr.wepId);
      this.player.score += 150;
    } else if (cr.kind === "wrench") {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 45);
      this.player.burnTimer = 0;
      this.audio?.playPickup("wrench");
      this.onPopup("REPAIR WRENCH +45 ARMOR", "#2ed573");
      this.player.score += 100;
    } else if (cr.kind === "shield") {
      this.player.shield = this.player.shieldMax;
      if (this.player.shieldNode) this.player.shieldNode.visible = true;
      this.audio?.playPickup("shield");
      this.onPopup("FORCEFIELD SHIELD ATIVO!", "#39ff88");
      this.player.score += 150;
    } else if (cr.kind === "double") {
      this.player.doubleTimer = 16.0;
      this.audio?.playPickup("double");
      this.onPopup("2× DOUBLE DAMAGE (16s)!", "#00d8ff");
      this.player.score += 150;
    } else if (cr.kind === "jammer") {
      this.player.jammerTimer = 16.0;
      this.audio?.playPickup("jammer");
      this.onPopup("RADAR JAMMER ATIVO (16s)!", "#ffd32a");
      this.player.score += 150;
    } else if (cr.kind === "hover") {
      this.activatePlayerHoverPods(18.0);
      this.player.score += 250;
    }
    this.player.hudDirty = true;
  }

  // Spawn 3D Yellow Salvage Upgrade Coins (1 on Wrecked, 3 on TOTALED — authentic PS1!)
  spawnSalvageBurst(x, y, z, count = 3) {
    const keys = ["speed", "accel", "armor", "avoid"];
    for (let i = 0; i < count; i++) {
      const k = keys[Math.floor(Math.random() * keys.length)];
      const tmpl = this.salvageTemplates[k];
      if (!tmpl) continue;
      const group = new THREE.Group();
      const mesh = tmpl.clone(true);
      group.add(mesh);
      const ang = (Math.PI * 2 * i) / Math.max(count, 1) + Math.random() * 0.6;
      const spd = 6 + Math.random() * 6;
      const gy = this.sampleHeight(x, z);
      group.position.set(x, Math.max(y, gy + 1.2), z);
      this.combatGroup.add(group);
      this.salvageDrops.push({
        kind: k,
        group,
        x,
        y: group.position.y,
        z,
        vx: Math.cos(ang) * spd,
        vy: 8.5 + Math.random() * 3.5,
        vz: Math.sin(ang) * spd,
        life: 24.0,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 4. Free-For-All AI Enemies (4 Rivals Fighting Each Other & Player!)
  // -------------------------------------------------------------------------
  clearDynamicEntities() {
    this.nativeControllers?.clear();
    for (const p of this.projectiles) this.combatGroup.remove(p.mesh);
    for (const m of this.mines) this.combatGroup.remove(m.mesh);
    for (const b of this.beams) { this.combatGroup.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh.material.dispose(); }
    for (const fx of this.activeSpecialFX) {
      if (fx.mesh) {
        this.combatGroup.remove(fx.mesh);
        if (!fx.sharedAsset) fx.mesh.traverse?.((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
      }
    }
    for (const f of this.flipbooks) { this.combatGroup.remove(f.sprite); f.sprite.material.dispose(); }
    for (const pt of this.particles) { this.combatGroup.remove(pt.sprite); pt.sprite.material.dispose(); }
    for (const d of this.debris) this.combatGroup.remove(d.mesh);
    for (const sw of this.shockwaves) { this.combatGroup.remove(sw.mesh); sw.mesh.material.dispose(); }
    this.projectiles = [];
    this.mines = [];
    this.beams = [];
    this.activeSpecialFX = [];
    this.scheduledEvents = [];
    this.clearQuestItems();
    this.flipbooks = [];
    this.particles = [];
    this.debris = [];
    this.shockwaves = [];
    this.mortarMarker.visible = false;
    this.nextGenVfx?.clear();
  }

  clearEnemies() {
    for (const e of this.enemies) {
      if (e.mgMount) this._disposeMountResources(e.mgMount);
      for (const s of e.slots || []) {
        if (s?.mount) this._disposeMountResources(s.mount);
      }
      this.combatGroup.remove(e.root);
    }
    this.enemies = [];
    this.lockedEnemy = null;
    this.manualTarget = null;
  }

  equipWeaponOnEnemy(e, wepId) {
    if (!e || !e.alive || !wepId) return;
    const def = WEAPONS_DB[wepId];
    if (!def) return;
    const existing = e.slots.find((s) => s && s.id === wepId);
    if (existing) {
      existing.ammo = Math.min(def.maxAmmo, existing.ammo + def.pickupAmmo);
      return;
    }
    const idx = e.slots.findIndex((s) => s === null);
    const slotIdx = idx >= 0 ? idx : 0;
    if (e.slots[slotIdx]?.mount?.node) e.pivot.remove(e.slots[slotIdx].mount.node);
    if (e.slots[slotIdx]?.mount) this._disposeMountResources(e.slots[slotIdx].mount);
    const mount = this._buildMountedWeaponNode(wepId, e.hardpoints);
    if (mount) e.pivot.add(mount.node);
    e.slots[slotIdx] = { id: wepId, ammo: def.pickupAmmo, mount };
  }

  setRivalCount(count) {
    const n = Math.round(Number(count));
    if (!Number.isFinite(n)) return this.rivalCount;
    this.rivalCount = Math.max(MIN_RIVAL_COUNT, Math.min(MAX_RIVAL_COUNT, n));
    return this.rivalCount;
  }

  async ensureEnemiesSpawned(renderMode, propsScene = null) {
    this._renderMode = renderMode || (this.getRenderMode ? this.getRenderMode() : "remaster");
    const mySeq = ++this.spawnSeq;
    const meta = this.getArenaMeta();
    const manifest = this.getManifest();
    if (!meta || !manifest) return;

    await this.ensureAssetsLoaded(renderMode);
    if (mySeq !== this.spawnSeq) return;

    this.clearEnemies();
    this.clearDynamicEntities();
    this.spawnArenaFeatures();
    if (propsScene) {
      this.bindArenaInteractiveProps(propsScene);
      await this.events.bindToArena(meta, propsScene, renderMode);
      if (mySeq !== this.spawnSeq) return;
    }

    const playerIdx = this.getPlayerVehicleIndex();
    // Authentic PS1 opponent count: 5 in Quest, configurable 1..5 (default 5) in Free-For-All.
    const count = this.quest.active ? DEFAULT_RIVAL_COUNT : this.setRivalCount(this.rivalCount);
    const chosen = this.quest.active ? AI_ROSTER_PREFERRED.filter((i) => i !== playerIdx).slice(0, count)
      : chooseAIRoster(manifest.vehicles, playerIdx, count);
    const spawns = meta.spawns || [];

    const created = await Promise.all(
      chosen.map(async (vehIdx, slot) => {
        this.audio?.preloadVehicleAudio(vehIdx, false);
        const veh = manifest.vehicles[vehIdx];
        const variant = veh.variants.upgraded ? "upgraded" : "stock";
        const q = renderMode === "ps1" ? "ps1" : "hd";
        const varMeta = veh.variants[variant][q];
        const gltfScene = await this.loadGlbClone(`/${varMeta.file}`);
        if (mySeq !== this.spawnSeq) return null;

        const { wheelNodes, frontWheelNodes, animGroups, wheelSusp } = this.prepareVehicleRoot(gltfScene);
        const root = new THREE.Group();
        root.name = `enemy_${veh.slug}_${slot}`;
        const pivot = new THREE.Group();
        pivot.add(gltfScene);
        root.add(pivot);

        const hardpoints = this.getVehicleHardpoints(vehIdx, variant, renderMode);
        const mgMount = this._buildMountedWeaponNode("mg", hardpoints);
        if (mgMount) pivot.add(mgMount.node);

        const sh = this._buildShieldDomeNode();
        if (sh.node) pivot.add(sh.node);

        const shadow = this.createContactShadow();
        shadow.scale.set(4.0, 5.2, 1);
        shadow.position.y = 0.08;
        shadow.visible = renderMode !== "ps1";
        root.add(shadow);

        // Real AI Nighttime Headlight Lens Glows, Red Taillights & Road-Illuminating Front Beam (ZERO fake cones!)
        const aiHeadMat = new THREE.SpriteMaterial({
          map: this.particleTex,
          color: 0xfff3d4,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const aiTailMat = new THREE.SpriteMaterial({
          map: this.particleTex,
          color: 0xff2828,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const hlL = new THREE.Sprite(aiHeadMat);
        const hlR = new THREE.Sprite(aiHeadMat);
        hlL.scale.set(0.55, 0.55, 1);
        hlR.scale.set(0.55, 0.55, 1);
        hlL.position.set(0.76, 0.92, 2.25);
        hlR.position.set(-0.76, 0.92, 2.25);
        const tlL = new THREE.Sprite(aiTailMat);
        const tlR = new THREE.Sprite(aiTailMat);
        tlL.scale.set(0.45, 0.45, 1);
        tlR.scale.set(0.45, 0.45, 1);
        tlL.position.set(0.72, 0.90, -2.25);
        tlR.position.set(-0.72, 0.90, -2.25);
        pivot.add(hlL, hlR, tlL, tlR);

        // Lightweight cyan Hover Pod jet rig for AI bots (4 cones sharing 1 geo/mat, zero extra lights!)
        const hoverRig = new THREE.Group();
        hoverRig.visible = false;
        for (const [hx, hz] of [[-0.95, 1.35], [0.95, 1.35], [-0.95, -1.35], [0.95, -1.35]]) {
          const c = new THREE.Mesh(this.geoAIHoverCone, this.matAIHoverCone);
          c.position.set(hx, -0.35, hz);
          c.rotation.x = Math.PI;
          c.userData.noGTAO = true;
          hoverRig.add(c);
        }
        pivot.add(hoverRig);

        const sp = spawns[(slot + 1) % Math.max(spawns.length, 1)] || { x: -150 + slot * 90, z: -40 + slot * 40, yaw: 0 };
        const gy = this.sampleHeight(sp.x, sp.z);
        const vehStats = { ...getNormalizedVehicleStats(veh.raw_stats), baseMaxHp: getVehicleMaxHp(veh.raw_stats, variant, 0) };
        const aiArchetype =
          vehStats.armNorm >= 0.62
            ? "brawler"
            : (vehStats.spdNorm >= 0.65 || vehStats.avdNorm >= 0.65)
              ? "skirmisher"
              : "gunner";

        return {
          slot,
          vehIdx,
          name: veh.name,
          driver: veh.driver,
          variant,
          rawStats: veh.raw_stats,
          vehStats,
          mass: vehStats.collisionMass,
          handlingProfile: getHandlingProfile(vehStats, getHandlingDimensions(veh, variant, renderMode), wheelSusp),
          specialInfo: VEHICLE_SPECIALS[vehIdx] || VEHICLE_SPECIALS[0],
          root,
          pivot,
          shadow,
          aiHeadMat,
          aiTailMat,
          hoverRig,
          hardpoints,
          mgMount,
          shieldNode: sh.node,
          shieldFrames: sh.frames,
          companionRig: (() => {
            const rig = this._buildCompanionRig(vehIdx, variant);
            if (rig?.group) pivot.add(rig.group);
            return rig;
          })(),
          slots: [null, null, null],
          specialAmmo: 0,
          wheelNodes,
          frontWheelNodes,
          animGroups,
          x: sp.x,
          y: gy,
          z: sp.z,
          vx: 0,
          vz: 0,
          vy: 0,
          yaw: sp.yaw || 0,
          speed: 0,
          steer: 0,
          pitch: 0,
          roll: 0,
          grounded: true,
          radius: 2.35,
          hp: vehStats.baseMaxHp,
          maxHp: vehStats.baseMaxHp,
          shield: 0,
          doubleTimer: 0,
          jammerTimer: 0,
          hoverTimer: 0,
          burnTimer: 0,
          slowTimer: 0,
          wreckedTimer: 0,        // Authentic PS1 "WRECKED — Total it!" state!
          flipRoll: 0,            // Turtle Turnover flip angle!
          alive: true,
          respawnTimer: 0,
          fireCd: 1.2 + slot * 0.45,
          aiTimer: 0,
          portalCd: 0,
          strafeSign: slot % 2 === 0 ? 1 : -1,
          // Tactical Free-For-All AI Brain state!
          aiArchetype,
          aiState: "pursue",      // "pursue" | "standoff" | "attack_run" | "ram_charge" | "disengage" | "unstuck"
          aiStateTimer: 2.2 + slot * 0.4,
          standoffHpRef: vehStats.baseMaxHp,
          stuckTimer: 0,
          stuckCheckX: sp.x,
          stuckCheckZ: sp.z,
          wallHitTime: 0,
          unstuckSteer: slot % 2 === 0 ? 1 : -1,
          avoidCd: slot * 0.025,
          avoidSteer: 0,
          avoidBlocked: false,
          mineCd: 1.5,
          target: null,
          lastAttacker: null,
          aggroTimer: 0,
          recentHits: [],
          smokeCd: 0,
          flameCd: 0,
          dustCd: 0,
        };
      })
    );

    if (mySeq !== this.spawnSeq) return;
    for (const e of created) {
      if (!e) continue;
      this.combatGroup.add(e.root);
      this.syncEnemyTransform(e);
      this.enemies.push(e);
    }
  }

  syncEnemyTransform(e) {
    e.root.position.set(e.x, e.y, e.z);
    e.root.rotation.order = "YXZ";
    e.root.rotation.set(e.pitch, e.yaw, e.roll + e.flipRoll);
  }

  // -------------------------------------------------------------------------
  // 5. Authentic PS1 Animated Flipbook VFX, Beams, Explosions & Splinters
  // -------------------------------------------------------------------------
  spawnFlipbook(bankName, x, y, z, scaleMult = 1.0, opts = {}) {
    const bank = this.vfxBanks[bankName];
    if (!bank || !bank.frames.length) return null;

    if (this.flipbooks.length > 150) {
      const old = this.flipbooks.shift();
      this.combatGroup.remove(old.sprite);
      old.sprite.material.dispose();
    }

    const additive = opts.additive !== undefined ? opts.additive : bank.additive;
    const defaultCol = bankName === "sparks" ? 0xffcf5c : 0xffffff;
    const mat = new THREE.SpriteMaterial({
      map: bank.frames[0],
      color: opts.color !== undefined ? opts.color : defaultCol,
      transparent: true,
      opacity: opts.opacity !== undefined ? opts.opacity : 1.0,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const sprite = new THREE.Sprite(mat);
    const baseH = (opts.size || bank.scale) * scaleMult;
    const baseW = baseH * bank.aspect;
    sprite.position.set(x, y, z);
    sprite.scale.set(baseW, baseH, 1);
    this.combatGroup.add(sprite);

    const fps = opts.fps || bank.fps;
    const life = opts.life || bank.frames.length / fps;
    const entry = {
      sprite,
      bank,
      vx: opts.vx || 0,
      vy: opts.vy || 0,
      vz: opts.vz || 0,
      baseW,
      baseH,
      grow: opts.grow || 0,
      age: 0,
      life,
      fps,
      maxOpacity: opts.opacity !== undefined ? opts.opacity : 1.0,
      fadeOut: opts.fadeOut !== undefined ? opts.fadeOut : true,
    };
    this.flipbooks.push(entry);
    return entry;
  }

  spawnBeamFX(x0, y0, z0, x1, y1, z1, colorHex = 0x00f2ff, radius = 0.28, life = 0.32) {
    const a = new THREE.Vector3(x0, y0, z0);
    const b = new THREE.Vector3(x1, y1, z1);
    const len = Math.max(a.distanceTo(b), 0.5);
    const geo = new THREE.CylinderGeometry(radius, radius, len, 10, 1, true);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(a).lerp(b, 0.5);
    mesh.lookAt(b);
    this.combatGroup.add(mesh);
    this.beams.push({ mesh, age: 0, life });
  }

  // Jagged high-voltage 3D electric arc (Excelsior Chain Lightning + chain jumps!)
  spawnLightningFX(x0, y0, z0, x1, y1, z1, colorHex = 0xffe066, life = 0.42) {
    const segs = 10;
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const jitter = (i === 0 || i === segs) ? 0 : 1.55;
      pts.push(new THREE.Vector3(
        x0 + (x1 - x0) * t + (Math.random() - 0.5) * jitter * 2,
        y0 + (y1 - y0) * t + (Math.random() - 0.5) * jitter * 1.4,
        z0 + (z1 - z0) * t + (Math.random() - 0.5) * jitter * 2
      ));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
    });
    const line = new THREE.Line(geo, mat);
    line.userData.noGTAO = true;
    this.combatGroup.add(line);
    this.beams.push({ mesh: line, age: 0, life });
    // Companion bright core cylinder for extra bloom punch
    this.spawnBeamFX(x0, y0, z0, x1, y1, z1, colorHex, 0.14, life * 0.72);
  }

  _scheduleEvent(delay, fn) {
    this.scheduledEvents.push({ t: delay, fn });
  }

  spawnParticle({ x, y, z, vx = 0, vy = 1, vz = 0, size = 1.6, grow = 2.2, life = 0.6, color = 0xd9b382, opacity = 0.55, additive = false }) {
    if (this.particles.length > 180) {
      const old = this.particles.shift();
      this.combatGroup.remove(old.sprite);
      old.sprite.material.dispose();
    }
    const mat = new THREE.SpriteMaterial({
      map: this.particleTex,
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.set(size, size, 1);
    this.combatGroup.add(sprite);
    this.particles.push({ sprite, vx, vy, vz, size, grow, age: 0, life, maxOpacity: opacity });
  }

  spawnWoodSplinters(x, y, z, count = 8, isMetal = false, isGreenWood = false) {
    const mat = isMetal ? this.matMetalDebris : isGreenWood ? this.matGreenPlank : this.matPlank;
    for (let i = 0; i < count; i++) {
      if (this.debris.length > 64) {
        const old = this.debris.shift();
        this.combatGroup.remove(old.mesh);
      }
      const mesh = new THREE.Mesh(this.geoPlank, mat);
      const sc = 0.65 + Math.random() * 0.7;
      mesh.scale.set(sc, sc, sc);
      mesh.position.set(x + (Math.random() - 0.5) * 0.9, y + Math.random() * 0.5, z + (Math.random() - 0.5) * 0.9);
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.combatGroup.add(mesh);

      const ang = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 11;
      this.debris.push({
        mesh,
        vx: Math.cos(ang) * spd,
        vy: 6.5 + Math.random() * 8.5,
        vz: Math.sin(ang) * spd,
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 14,
        rz: (Math.random() - 0.5) * 14,
        life: 1.35 + Math.random() * 0.6,
        flaming: isMetal,
        smokeCd: 0,
      });
    }
  }

  _ensureCarPartAssets() {
    if (this._carPartGeos) return;
    this._carPartGeos = [
      new THREE.BoxGeometry(1.15, 0.08, 0.92),        // Hood / roof panel
      new THREE.BoxGeometry(1.55, 0.16, 0.24),        // Chrome bumper bar
      new THREE.BoxGeometry(0.10, 0.65, 1.05),        // Bent door panel
      new THREE.CylinderGeometry(0.32, 0.32, 0.09, 10), // Hubcap / wheel disc
    ];
    this._carPartMats = [
      new THREE.MeshStandardMaterial({ color: 0x3b2c25, roughness: 0.58, metalness: 0.68 }), // Scorched body panel
      new THREE.MeshStandardMaterial({ color: 0xb8c2cc, roughness: 0.22, metalness: 0.92 }), // Bent chrome bumper
      new THREE.MeshStandardMaterial({ color: 0x6b3a24, roughness: 0.68, metalness: 0.52 }), // Rusted twisted fender
      new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.45, metalness: 0.78 }), // Dark chassis metal
    ];
  }

  prewarmVfxMaterials(renderer, scene, camera) {
    if (!renderer || !scene || !camera) return;
    this._ensureCarPartAssets();
    const warmupGroup = new THREE.Group();
    warmupGroup.position.set(0, -9000, 0);
    const mats = [
      this.matPlank,
      this.matGreenPlank,
      this.matMetalDebris,
      this.matTracer,
      ...this._carPartMats,
    ];
    for (let i = 0; i < mats.length; i++) {
      if (!mats[i]) continue;
      const m = new THREE.Mesh(this._carPartGeos[i % this._carPartGeos.length], mats[i]);
      m.frustumCulled = false;
      warmupGroup.add(m);
    }
    const sprMat = new THREE.SpriteMaterial({
      map: this.particleTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const spr = new THREE.Sprite(sprMat);
    spr.frustumCulled = false;
    warmupGroup.add(spr);
    scene.add(warmupGroup);
    try {
      renderer.compile(scene, camera);
    } catch {}
    scene.remove(warmupGroup);
    sprMat.dispose();
  }

  // Pilar 2: Real-Time Detachable Car Body Parts (hoods, chrome bumpers, doors, hubcaps flying off with sparks!)
  spawnCarPartBurst(x, y, z, count = 3, flaming = false) {
    this._ensureCarPartAssets();
    for (let i = 0; i < count; i++) {
      if (this.debris.length > 36) {
        const old = this.debris.shift();
        this.combatGroup.remove(old.mesh);
      }
      const gi = Math.floor(Math.random() * this._carPartGeos.length);
      const mi = gi === 1 ? 1 : Math.floor(Math.random() * this._carPartMats.length);
      const mesh = new THREE.Mesh(this._carPartGeos[gi], this._carPartMats[mi]);
      const sc = 0.78 + Math.random() * 0.48;
      mesh.scale.set(sc, sc, sc);
      mesh.position.set(x + (Math.random() - 0.5) * 1.4, y + 0.6 + Math.random() * 0.8, z + (Math.random() - 0.5) * 1.4);
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.combatGroup.add(mesh);

      const ang = Math.random() * Math.PI * 2;
      const spd = 7.5 + Math.random() * 14.5;
      this.debris.push({
        mesh,
        vx: Math.cos(ang) * spd,
        vy: 8.5 + Math.random() * 11.5,
        vz: Math.sin(ang) * spd,
        rx: (Math.random() - 0.5) * 16,
        ry: (Math.random() - 0.5) * 16,
        rz: (Math.random() - 0.5) * 16,
        life: 2.2 + Math.random() * 1.1,
        flaming: flaming || Math.random() < 0.45,
        smokeCd: 0,
      });
    }
  }

  // Pilar 2: Progressive Chassis Charring / Battle-Scarred Paint + Smoldering Ember Tint (restores on repair!)
  _updateChassisDamageVisual(root, hpRatio, isWrecked = false) {
    if (!root) return;
    const clamped = Math.max(0, Math.min(1, hpRatio));
    const bucket = isWrecked ? -1 : Math.round(clamped * 16);
    if (root.userData._dmgBucket === bucket) return;
    root.userData._dmgBucket = bucket;

    const charAmt = isWrecked ? 0.72 : clamped < 0.72 ? Math.min(0.62, ((0.72 - clamped) / 0.72) * 0.62) : 0;
    const emberAmt = isWrecked ? 0.45 : clamped < 0.28 ? ((0.28 - clamped) / 0.28) * 0.32 : 0;
    const sootColor = this._sootColor || (this._sootColor = new THREE.Color(0x281c16));
    const emberColor = this._emberColor || (this._emberColor = new THREE.Color(0xff420a));

    root.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const nm = obj.name || "";
      if (nm.startsWith("wheel_") || nm.startsWith("anim_") || nm.startsWith("wep_")) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m.color) continue;
        if (!m.userData._origColor) {
          m.userData._origColor = m.color.clone();
          m.userData._origRough = m.roughness ?? 0.5;
          m.userData._origEmissive = m.emissive ? m.emissive.clone() : null;
        }
        m.color.copy(m.userData._origColor).lerp(sootColor, charAmt);
        if (typeof m.roughness === "number") {
          m.roughness = Math.min(0.96, m.userData._origRough + charAmt * 0.45);
        }
        if (m.emissive && m.userData._origEmissive) {
          m.emissive.copy(m.userData._origEmissive).lerp(emberColor, emberAmt);
        }
      }
    });
  }

  spawnTireDust(x, y, z, yaw, speed, intensity = 1.0) {
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    for (const side of [-1, 1]) {
      const px = x - fx * 1.45 + rx * side * 1.15 + (Math.random() - 0.5) * 0.35;
      const pz = z - fz * 1.45 + rz * side * 1.15 + (Math.random() - 0.5) * 0.35;
      this.spawnParticle({
        x: px,
        y: y + 0.25,
        z: pz,
        vx: -fx * speed * 0.08 + (Math.random() - 0.5) * 1.0,
        vy: 0.8 + Math.random() * 0.9,
        vz: -fz * speed * 0.08 + (Math.random() - 0.5) * 1.0,
        size: 0.48 + intensity * 0.32,
        grow: 1.35,
        life: 0.24 + Math.random() * 0.12,
        color: 0xc9a374,
        opacity: Math.min(0.18, 0.14 * intensity),
      });
    }
  }

  spawnShockRing(x, y, z, scale = 1.0, colorHex = 0xffaa33) {
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(this.geoShockRing, ringMat);
    ring.position.set(x, y, z);
    ring.scale.set(scale, 1, scale);
    this.combatGroup.add(ring);
    this.shockwaves.push({ mesh: ring, age: 0, life: 0.50, maxScale: 12.0 * scale });
  }

  spawnExplosion(x, y, z, scale = 1.0, isBigKill = false, ringColor = 0xffaa33, kind = "normal") {
    const gy = this.sampleHeight(x, z);
    const cy = Math.max(y, gy + 0.6);
    this.audio?.playExplosion(x, cy, z, scale, isBigKill, kind);

    const isHD = Boolean(this.nextGenVfx && this.nextGenVfx.group.visible);
    if (isHD) {
      // Pure Next-Gen 3D Volumetric Pyroclastic Explosion (Fireball + Shock Dome + Mushroom Smoke + Sparks + Embers + Shrapnel + Flickering Light!)
      this.nextGenVfx.spawnVolumetricExplosion(x, cy, z, scale, isBigKill, ringColor);
    } else {
      // Authentic PS1 (1999) 2D Flipbook Explosion Sprites
      this.blastLight.visible = true;
      this.blastLight.position.set(x, cy + 3.2, z);
      this.blastLight.intensity = Math.max(this.blastLight.intensity, 22 * scale);
      this.blastLightDecay = Math.max(this.blastLightDecay, 0.48);

      this.spawnFlipbook("explosion_big", x, cy + 2.8 * scale, z, scale * 0.88, {
        vy: 1.8 * scale, grow: 0.35, fps: isBigKill ? 10 : 13, fadeOut: false,
      });
      this.spawnFlipbook(isBigKill ? "explosion_burst" : "fireball", x + (Math.random() - 0.5) * 1.2, cy + 1.4 * scale, z + (Math.random() - 0.5) * 1.2, scale * 0.92, {
        vy: 1.2 * scale, fps: 17,
      });
      this.spawnFlipbook("sparks", x, cy + 1.5 * scale, z, scale * 1.15, { vy: 2.2, fps: 18 });

      for (let i = 0; i < (isBigKill ? 3 : 2); i++) {
        const ang = (Math.PI * 2 * i) / 3 + Math.random();
        this.spawnFlipbook("smoke_cloud", x + Math.cos(ang) * 1.4 * scale, cy + 2.2 * scale, z + Math.sin(ang) * 1.4 * scale, scale * 0.85, {
          vx: Math.cos(ang) * 2.2 * scale,
          vy: (3.2 + Math.random() * 2.0) * scale,
          vz: Math.sin(ang) * 2.2 * scale,
          color: 0x5c4f45,
          opacity: 0.78,
          grow: 0.45,
          fps: 9,
        });
      }
      if (isBigKill) this.spawnWoodSplinters(x, cy + 1.0, z, 10, true);
    }

    this.decals?.spawnBlastCrater(x, z, Math.max(2.6, scale * 3.8), ringColor);
    this.onExplosionShock?.(x, cy, z, scale, isBigKill);
    this.spawnShockRing(x, gy + 0.35, z, scale, ringColor);

    const pc = this.getPlayerCar();
    const dist = Math.hypot(pc.x - x, pc.z - z);
    if (dist < 58) {
      this.player.shake = Math.min(1.5, this.player.shake + (1 - dist / 58) * 0.82 * scale);
    }
  }

  // -------------------------------------------------------------------------
  // 6. Firing Weapons, Target Lock Auto-Aim, Secret Combos & 18 Car Specials!
  // -------------------------------------------------------------------------
  _getMountMuzzleWorld(mount, fallbackCar) {
    if (mount && mount.node && mount.node.parent) {
      mount.node.updateWorldMatrix(true, false);
      _tmpVecA.copy(mount.muzzleLocal);
      mount.node.localToWorld(_tmpVecA);
      return { x: _tmpVecA.x, y: _tmpVecA.y, z: _tmpVecA.z };
    }
    const fx = Math.sin(fallbackCar.yaw);
    const fz = Math.cos(fallbackCar.yaw);
    return { x: fallbackCar.x + fx * 2.0, y: fallbackCar.y + 1.5, z: fallbackCar.z + fz * 2.0 };
  }

  // Compute authentic PS1 auto-aim yaw & pitch toward locked target (respecting Radar Jammer!)
  _computeAutoAimAngles(sx, sy, sz, baseYaw, basePitch, target, weapon) {
    if (!target || !this._isTargetLockable(target)) {
      return { yaw: baseYaw, pitch: basePitch, vx: null, vy: null, vz: null };
    }
    const tgt = target === "player" ? this.getPlayerCar() : target;
    if (!tgt || tgt.x === undefined) {
      return { yaw: baseYaw, pitch: basePitch, vx: null, vy: null, vz: null };
    }
    const rawDist = Math.hypot(tgt.x - sx, tgt.z - sz) || 1;
    const leadT = Math.min(0.45, rawDist / Math.max(weapon.speed || 100, 45));
    const tx = tgt.x + (tgt.vx || 0) * leadT;
    const ty = tgt.y + 1.25;
    const tz = tgt.z + (tgt.vz || 0) * leadT;
    const dx = tx - sx;
    const dy = ty - sy;
    const dz = tz - sz;
    const horiz = Math.hypot(dx, dz) || 1;
    const aimYaw = Math.atan2(dx, dz);
    const err = wrapAngle(aimYaw - baseYaw);

    // Sky Hammer Mortar: true ballistic arc solver straight onto locked enemy!
    if (weapon.id === "mortar" && horiz < 145 && Math.abs(err) < 0.85) {
      const tFlight = Math.max(0.75, Math.min(2.1, horiz / Math.max(weapon.speed * 0.85, 30)));
      const vx = (tx - sx) / tFlight;
      const vz = (tz - sz) / tFlight;
      const vy = (ty - sy + 0.5 * weapon.gravity * tFlight * tFlight) / tFlight;
      return { yaw: aimYaw, pitch: basePitch, vx, vy, vz };
    }

    if (Math.abs(err) <= (weapon.autoAimRad || 0.16) && horiz < 185) {
      // Elevation pitch compensation (+ gravity lead for Bruiser Cannon!)
      const tFlight = horiz / Math.max(weapon.speed, 40);
      const gravDrop = 0.5 * (weapon.gravity || 0) * tFlight * tFlight;
      const aimPitch = -Math.atan2(dy + gravDrop, horiz);
      return { yaw: aimYaw, pitch: aimPitch, vx: null, vy: null, vz: null };
    }
    return { yaw: baseYaw, pitch: basePitch, vx: null, vy: null, vz: null };
  }

  _isTargetLockable(target) {
    if (!target) return false;
    if (target === "player") return this.player.deadTimer <= 0 && this.player.jammerTimer <= 0;
    return target.alive && target.jammerTimer <= 0;
  }

  getNativeControllers() {
    return this.nativeControllers ||= new NativeSpecialControllers({
      actors: () => [this.getPlayerCar(), ...this.enemies],
      projectiles: () => this.projectiles,
      alive: c => c === this.getPlayerCar() ? this.player.deadTimer <= 0 : (c.weapon ? c.life > 0 : c.alive),
      visual: c => c === this.getPlayerCar() ? this.player.vehicleRoot : c.pivot,
      height: (x, z, y) => this.sampleHeight(x, z, y),
      blocked: (x, y, z) => {
        const meta = this.getArenaMeta();
        if (!meta) return true;
        const w = meta.world;
        return x < w.min_x + 16 || x > w.max_x - 16 || z < w.min_z + 16 || z > w.max_z - 16
          || Boolean(pointHitsArenaColliders(x, y, z, meta, this.disabledColliderNodes, 0.8));
      },
      model: key => {
        const template = this.projectileTemplates?.[key];
        if (!template) return null;
        const mesh = template.clone(true);
        this.combatGroup?.add(mesh);
        return mesh;
      },
      remove: mesh => { if (mesh) this.combatGroup.remove(mesh); }, // Cached GLB resources are shared.
      place: (mesh, x, y, z, yaw, scale) => {
        if (!mesh) return;
        mesh.position.set(x, y, z); mesh.rotation.y = yaw; mesh.scale.setScalar(scale);
      },
      placeTransform: (mesh, x, y, z, yaw, pitch = 0, roll = 0, sx = 1, sy = sx, sz = sx) => {
        if (!mesh) return;
        mesh.position.set(x, y, z);
        mesh.rotation.order = 'YXZ';
        mesh.rotation.set(pitch, yaw, roll);
        mesh.scale.set(sx, sy, sz);
      },
      setVisible: (mesh, visible) => {
        if (mesh) mesh.visible = visible;
      },
      isGrounded: c => c?.grounded !== false,
      arenaBounds: () => {
        const w = this.getArenaMeta?.()?.world;
        return w ? { minX: w.min_x + 18, maxX: w.max_x - 18, minZ: w.min_z + 18, maxZ: w.max_z - 18 } : null;
      },
      hasShield: c => (c === this.getPlayerCar() ? this.player.shield > 0.5 : Boolean(c?.shield > 0.5)),
      applyImpulse: (car, vx = 0, vy = 0, vz = 0, yawRate = 0, pitchRate = 0) => {
        if (!car) return;
        car.vx = (car.vx || 0) + vx;
        car.vz = (car.vz || 0) + vz;
        if (vy !== 0) {
          car.vy = Math.max(car.vy || 0, 0) + vy;
          if (vy > 1.5) car.grounded = false;
        }
        if (yawRate !== 0) car.impactYawRate = Math.max(-14, Math.min(14, (car.impactYawRate || 0) + yawRate));
        if (pitchRate !== 0) car.pitch = (car.pitch || 0) + pitchRate;
      },
      fx: (kind, p) => {
        if (!p) return;
        if (kind === 'sparkBurst') {
          this.spawnExplosion(p.x, p.y, p.z, 0.72, false, p.color ?? 0xffe066);
        } else if (kind === 'colliderBeam') {
          if (p.flipBit === 0) {
            this.spawnBeamFX(p.ox, p.oy, p.oz, p.ex, p.ey, p.ez, 0x00f2ff, 0.34 * p.crossScale, 0.055);
            this.spawnBeamFX(p.ox, p.oy, p.oz, p.ex, p.ey, p.ez, 0xffffff, 0.12 * p.crossScale, 0.045);
          }
        } else if (kind === 'lightningArc') {
          if (Math.random() < 0.45) {
            this.spawnLightningFX(p.x0, p.y0, p.z0, p.x1, p.y1, p.z1, p.color ?? 0xffe066, 0.08);
          }
        } else if (kind === 'starBeam') {
          if (Math.random() < 0.5) {
            this.spawnBeamFX(p.x, p.y, p.z, p.x, p.groundY + 0.15, p.z, 0xff4d94, 0.65, 0.065);
            this.spawnBeamFX(p.x, p.y, p.z, p.x, p.groundY + 0.15, p.z, 0xffffff, 0.24, 0.05);
          }
        } else if (kind === 'scorchMark') {
          this.spawnShockRing(p.x, p.y, p.z, 0.75, p.color ?? 0xff4d94);
          this.spawnFlipbook('fireball', p.x, p.y + 0.3, p.z, 0.48, { fps: 24 });
        } else if (kind === 'fireGeyser') {
          const n = p.count || 1;
          for (let i = 0; i < n; i++) {
            const ox = p.x + (i ? (Math.random() - 0.5) * 4.2 : 0);
            const oz = p.z + (i ? (Math.random() - 0.5) * 4.2 : 0);
            this.spawnExplosion(ox, p.y + 0.6, oz, 1.05, false, 0xff3838, 'fire');
          }
        } else if (kind === 'terrainRipple') {
          this.spawnShockRing(p.x, p.y, p.z, 2.8, 0xff5722);
          this.spawnShockRing(p.x, p.y + 0.2, p.z, 1.8, 0xffb347);
        } else if (kind === 'dustPuff') {
          this.spawnFlipbook('smoke_puff', p.x, p.y, p.z, 0.9, { fps: 18 });
        } else if (kind === 'towCable') {
          this.spawnBeamFX(p.x0, p.y0, p.z0, p.x1, p.y1, p.z1, 0xffb347, 0.14, 0.05);
        } else if (kind === 'sfx') {
          this.audio?.playSpecialCue?.(p.kind, p.x, p.y, p.z, Boolean(p.isPlayer));
        }
      },
      damage: (victim, amount, state) => {
        if (victim === this.getPlayerCar()) this.damagePlayer(amount, state.car.x, state.car.z, { skipKnockback: true });
        else this._applyDamageToEnemy(victim, amount, state.car.x, state.car.z, state.owner, 'special', true, { skipKnockback: true });
      },
    });
  }

  getSpecialHudStatus() {
    if (!this.nativeControllers) return { playerActive: null, incomingThreat: null };
    return this.nativeControllers.getHudStatus(this.getPlayerCar());
  }

  canActivateSpecial(spInfo, car, target) {
    if (car.nativeControl || this.nativeControllers?.busy(car)) return false;
    if (spInfo.style === 'railgun') {
      // HALFTRAK.DLL 0x14C0..0x1528: Hades Gate requires grounded car & destination inside arena.
      if (car.grounded === false) return false;
      const w = this.getArenaMeta?.()?.world;
      if (w && this._isTargetLockable(target)) {
        const obj = target === 'player' ? this.getPlayerCar() : target;
        if (obj.x < w.min_x + 18 || obj.x > w.max_x - 18 || obj.z < w.min_z + 18 || obj.z > w.max_z - 18) return false;
      }
      return true;
    }
    if (spInfo.style !== 'hook') return true;
    if (!this._isTargetLockable(target)) return false;
    const object = target === 'player' ? this.getPlayerCar() : target;
    return Math.hypot(object.x - car.x, object.z - car.z) <= 72;
  }

  firePlayerWeapon(isSpecial = false, isCombo = false, comboIdx = 0) {
    if (this.quest.active && (this.quest.completed || this.quest.failed)) return;
    if (this.player.deadTimer > 0) return;
    const pc = this.getPlayerCar();
    if (pc.nativeControl) return;

    // Firing Special via [G], Right-Click, OR having Slot 4 (SPECIAL) selected!
    if (isSpecial || this.player.activeSlot === 3) {
      if (this.player.fireCd > 0) return;
      if (this.player.specialAmmo <= 0) {
        this.onPopup("SEM SPECIAL — PROCURE A CAIXA VERDE U.S. ARMY!", "#39ff88");
        this.player.activeSlot = -1;
        this.player.hudDirty = true;
        return;
      }
      const spInfo = this.getPlayerSpecialInfo();
      if (!this.canActivateSpecial(spInfo, pc, this.lockedEnemy)) {
        const msg = (pc.nativeControl || this.nativeControllers?.busy(pc))
          ? 'AGUARDE O ESPECIAL TERMINAR'
          : spInfo.style === 'railgun'
            ? (pc.grounded === false ? 'HADES GATE EXIGE ESTAR NO CHÃO!' : 'DESTINO FORA DOS LIMITES DA ARENA')
            : 'TRAVE UM ALVO AO ALCANCE DO ESPECIAL';
        this.onPopup(msg, spInfo.color);
        return;
      }
      this.player.specialAmmo--;
      this.player.fireCd = 0.72;
      const dmgMult = this.player.doubleTimer > 0 ? 2.0 : 1.0;
      this.executeUniqueSpecial("player", pc, spInfo, this.lockedEnemy, dmgMult);
      if (this.player.specialAmmo <= 0 && this.player.activeSlot === 3) {
        const nextOcc = this.player.slots.findIndex((s) => s !== null);
        this.player.activeSlot = nextOcc >= 0 ? nextOcc : -1;
      }
      this.player.hudDirty = true;
      return;
    }

    if (this.player.fireCd > 0) return;
    const slotIdx = this.player.activeSlot;
    const slot = (slotIdx >= 0 && slotIdx < MAX_WEAPON_SLOTS) ? this.player.slots[slotIdx] : null;
    const wep = slot ? WEAPONS_DB[slot.id] : WEAPONS_DB.mg;
    const mount = slot ? slot.mount : this.player.mgMount;
    const dmgMult = this.player.doubleTimer > 0 ? 2.0 : 1.0;

    // All 3 Authentic PS1 Secret Weapon Combos per Weapon ([V] / [B] / [Z] or Middle Click)!
    if (isCombo) {
      const comboList = wep.combos || [];
      const comboSpec = comboList[comboIdx] || comboList[0];
      if (!slot || !comboSpec || slot.ammo < comboSpec.cost) {
        this.onPopup(
          slot && comboSpec
            ? `${comboSpec.name} PRECISA DE ${comboSpec.cost} MUNIÇÕES!`
            : "EQUIPE UMA ARMA PARA USAR COMBOS (V / B / Z)!",
          "#ffd32a"
        );
        return;
      }
      this.player.fireCd = wep.cooldown * 1.25;
      this._triggerMountFire(mount, wep.id);
      this.onCameraKick?.(0.85, 0.18, (Math.random() - 0.5) * 0.25, 2.2);
      const muzzle = this._getMountMuzzleWorld(mount, pc);
      this._executeWeaponCombo("player", pc, wep, muzzle, this.lockedEnemy, dmgMult, comboIdx);
      this._consumePlayerSlotAmmo(slotIdx, comboSpec.cost);
      return;
    }

    this.player.fireCd = wep.cooldown;
    this._triggerMountFire(mount, wep.id);
    const muzzle = this._getMountMuzzleWorld(mount, pc);

    if (wep.id === "mines") {
      const fx = Math.sin(pc.yaw);
      const fz = Math.cos(pc.yaw);
      this.spawnMine("player", muzzle.x - fx * 0.9, muzzle.z - fz * 0.9, wep, dmgMult);
      this.spawnFlipbook("smoke_puff", muzzle.x, muzzle.y + 0.1, muzzle.z, 0.55);
      this.audio?.playWeaponFire("mines", muzzle.x, muzzle.y, muzzle.z, true, false);
      this._consumePlayerSlotAmmo(slotIdx, 1);
      return;
    }

    const isHD = Boolean(this.nextGenVfx && this.nextGenVfx.group.visible);

    if (wep.id === "mg") {
      const aim = this._computeAutoAimAngles(muzzle.x, muzzle.y, muzzle.z, pc.yaw, pc.pitch, this.lockedEnemy, wep);
      this.spawnProjectile("player", wep, muzzle.x, muzzle.y, muzzle.z, aim.yaw + (Math.random() - 0.5) * 0.02, aim.pitch, null, dmgMult);
      if (isHD) {
        this.nextGenVfx.spawnMuzzleFlash(muzzle.x, muzzle.y, muzzle.z, aim.yaw, aim.pitch, 0.88, 0xffe08a);
        this.nextGenVfx.flashLight(muzzle.x, muzzle.y, muzzle.z, 0xffd27a, 18, 22, 26, false);
      } else {
        this.spawnFlipbook("muzzle_mg", muzzle.x, muzzle.y, muzzle.z, 0.72, { fps: 34 });
      }
      this.audio?.playWeaponFire("mg", muzzle.x, muzzle.y, muzzle.z, true, false);
      return;
    }

    if (wep.id === "flamer") {
      const aim = this._computeAutoAimAngles(muzzle.x, muzzle.y, muzzle.z, pc.yaw, pc.pitch, this.lockedEnemy, wep);
      this.spawnProjectile("player", wep, muzzle.x, muzzle.y, muzzle.z, aim.yaw + (Math.random() - 0.5) * 0.09, aim.pitch, null, dmgMult);
      if (isHD) {
        this.nextGenVfx.spawnMuzzleFlash(muzzle.x, muzzle.y, muzzle.z, aim.yaw, aim.pitch, 1.05, 0xff7b22);
        this.nextGenVfx.flashLight(muzzle.x, muzzle.y, muzzle.z, 0xff6b1a, 28, 30, 16, true);
      } else {
        this.spawnFlipbook("fireball", muzzle.x, muzzle.y, muzzle.z, 0.34, { fps: 26 });
      }
      this.audio?.playWeaponFire("flamer", muzzle.x, muzzle.y, muzzle.z, true, false);
      this._consumePlayerSlotAmmo(slotIdx, 1);
      return;
    }

    const aim = this._computeAutoAimAngles(muzzle.x, muzzle.y, muzzle.z, pc.yaw, pc.pitch, this.lockedEnemy, wep);
    const homingTarget = (wep.homing && this._isTargetLockable(this.lockedEnemy)) ? this.lockedEnemy : null;
    this.spawnProjectile("player", wep, muzzle.x, muzzle.y, muzzle.z, aim.yaw, aim.pitch, homingTarget, dmgMult, aim.vx, aim.vy, aim.vz);
    if (isHD) {
      this.nextGenVfx.spawnMuzzleFlash(muzzle.x, muzzle.y, muzzle.z, aim.yaw, aim.pitch, wep.id === "cannon" ? 1.55 : 1.18, 0xffb347);
      this.nextGenVfx.spawnSmokePlume(muzzle.x, muzzle.y + 0.15, muzzle.z, {
        vx: Math.sin(aim.yaw) * 4.5, vy: 1.5, vz: Math.cos(aim.yaw) * 4.5,
        size: 0.9, grow: 2.2, life: 0.85, opacity: 0.45, fire: 0.45, color: 0xc8b8a4,
      });
      this.nextGenVfx.flashLight(muzzle.x, muzzle.y, muzzle.z, 0xff9b35, wep.id === "cannon" ? 56 : 36, 40, 14, true);
    } else {
      this.spawnFlipbook("muzzle_rocket", muzzle.x, muzzle.y, muzzle.z, wep.id === "cannon" ? 1.15 : 0.85, { fps: 24 });
    }
    this.audio?.playWeaponFire(wep.id, muzzle.x, muzzle.y, muzzle.z, true, false);
    this.player.shake = Math.min(1.0, this.player.shake + (wep.id === "cannon" ? 0.24 : 0.15));
    if (wep.id === "cannon") {
      this.onCameraKick?.(0.72, 0.14, (Math.random() - 0.5) * 0.16, 1.8);
    } else if (wep.id === "mortar" || wep.id === "rockets" || wep.id === "homing") {
      this.onCameraKick?.(0.45, 0.10, (Math.random() - 0.5) * 0.10, 1.1);
    }
    this._consumePlayerSlotAmmo(slotIdx, 1);
  }

  _executeWeaponCombo(owner, car, wep, muzzle, target, dmgMult, comboIdx = 0) {
    const comboSpec = (wep.combos && wep.combos[comboIdx]) || { id: "default", name: wep.comboName || "COMBO" };
    if (owner === "player") this.onPopup(`⚡ COMBO: ${comboSpec.name}!`, wep.color);
    this.audio?.playWeaponFire(wep.id, muzzle.x, muzzle.y, muzzle.z, owner === "player", true);
    const lockT = this._isTargetLockable(target) ? target : null;
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    const rx = Math.cos(car.yaw), rz = -Math.sin(car.yaw);

    if (wep.id === "homing") {
      if (comboSpec.id === "afterburner") {
        // INTERCEPTOR COMBO 2 — AFTERBURNER: Rocket-thruster surge forward + rear blast shock!
        car.vx = (car.vx || 0) + fx * 38.0;
        car.vz = (car.vz || 0) + fz * 38.0;
        car.vy = Math.max(car.vy || 0, 5.0);
        this.spawnExplosion(car.x - fx * 2.8, car.y + 0.9, car.z - fz * 2.8, 1.25, false, 0x27d3c6, "fire");
        this.applySplashDamage(car.x - fx * 3.0, car.y + 0.9, car.z - fz * 3.0, 11.0, 32 * dmgMult, owner, null, "homing", true, { extraKnockback: 1.9 });
        this.audio?.playNitroIgnition(true);
      } else if (comboSpec.id === "halo") {
        // INTERCEPTOR COMBO 3 — HALO DECOY: Orbiting glowing decoy flare diverting incoming homing missiles!
        const flareMesh = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.65, 1),
          new THREE.MeshBasicMaterial({ color: 0x38ffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending })
        );
        flareMesh.userData.noGTAO = true;
        this.combatGroup.add(flareMesh);
        this.activeSpecialFX.push({
          kind: "halo_decoy",
          owner,
          car,
          x: car.x,
          y: car.y + 4.4,
          z: car.z,
          mesh: flareMesh,
          age: 0,
          life: 7.5,
        });
      } else {
        // INTERCEPTOR COMBO 1 — MISSILE SWARM: 3 curving homing missiles!
        for (const sp of [-0.26, 0, 0.26]) {
          this.spawnProjectile(owner, wep, muzzle.x, muzzle.y, muzzle.z, car.yaw + sp, car.pitch - 0.08, lockT, dmgMult * 1.15, null, null, null, { isHeavyFinisher: true });
        }
        this.spawnFlipbook("muzzle_rocket", muzzle.x, muzzle.y, muzzle.z, 1.3);
      }
    } else if (wep.id === "rockets") {
      if (comboSpec.id === "stampede") {
        // BULL'S EYE COMBO 2 — STAMPEDE: 5 cadenced high-speed rockets in tight stream!
        for (let k = 0; k < 5; k++) {
          this._scheduleEvent(k * 0.075, () => {
            const c = owner === "player" ? this.getPlayerCar() : car;
            const cf = Math.sin(c.yaw), cz = Math.cos(c.yaw);
            const mx = c.x + cf * 2.0, my = c.y + 1.5, mz = c.z + cz * 2.0;
            const aim = this._computeAutoAimAngles(mx, my, mz, c.yaw, c.pitch, lockT, wep);
            this.spawnProjectile(owner, wep, mx, my, mz, aim.yaw + (Math.random() - 0.5) * 0.04, aim.pitch, null, dmgMult * 0.92, Math.sin(aim.yaw) * 128, -Math.sin(aim.pitch) * 128, Math.cos(aim.yaw) * 128, { isHeavyFinisher: k >= 3 });
          });
        }
      } else if (comboSpec.id === "buckshot") {
        // BULL'S EYE COMBO 3 — BUCKSHOT: 6-rocket wide shotgun blast!
        for (const sp of [-0.28, -0.17, -0.06, 0.06, 0.17, 0.28]) {
          this.spawnProjectile(owner, wep, muzzle.x, muzzle.y, muzzle.z, car.yaw + sp, car.pitch + (Math.random() - 0.5) * 0.05, null, dmgMult * 0.78, null, null, null, { extraKnockback: 1.35, isHeavyFinisher: true });
        }
        this.spawnFlipbook("muzzle_rocket", muzzle.x, muzzle.y, muzzle.z, 1.45);
      } else {
        // BULL'S EYE COMBO 1 — ROCKET SALVO: 4 rapid fan rockets!
        for (const sp of [-0.15, -0.05, 0.05, 0.15]) {
          this.spawnProjectile(owner, wep, muzzle.x, muzzle.y, muzzle.z, car.yaw + sp, car.pitch, null, dmgMult * 1.05, null, null, null, { isHeavyFinisher: true });
        }
        this.spawnFlipbook("muzzle_rocket", muzzle.x, muzzle.y, muzzle.z, 1.35);
      }
    } else if (wep.id === "cannon") {
      if (comboSpec.id === "bullseye") {
        // BRUISER COMBO 2 — BULL'S EYE BLAST: Hyper-velocity armor-piercing sniper cannon shell!
        const aim = this._computeAutoAimAngles(muzzle.x, muzzle.y, muzzle.z, car.yaw, car.pitch, lockT, wep);
        const sfx = Math.sin(aim.yaw), sfz = Math.cos(aim.yaw);
        this.spawnBeamFX(muzzle.x, muzzle.y, muzzle.z, muzzle.x + sfx * 65, muzzle.y, muzzle.z + sfz * 65, 0xff4757, 0.18, 0.24);
        this.spawnProjectile(owner, wep, muzzle.x, muzzle.y, muzzle.z, aim.yaw, aim.pitch, null, dmgMult * 2.1, sfx * 200, -Math.sin(aim.pitch) * 180 + 1.5, sfz * 200, { extraKnockback: 2.0, isHeavyFinisher: true });
      } else if (comboSpec.id === "ricochet") {
        // BRUISER COMBO 3 — RICOCHET: Bouncing cannonball that skips twice across terrain/walls!
        const aim = this._computeAutoAimAngles(muzzle.x, muzzle.y, muzzle.z, car.yaw, car.pitch, lockT, wep);
        this.spawnProjectile(owner, wep, muzzle.x, muzzle.y, muzzle.z, aim.yaw, aim.pitch, null, dmgMult * 1.35, null, null, null, { bouncesLeft: 2, extraKnockback: 1.7, isHeavyFinisher: true });
        this.spawnFlipbook("muzzle_rocket", muzzle.x, muzzle.y, muzzle.z, 1.3);
      } else {
        // BRUISER COMBO 1 — COW PUNCHER: giant knockback shell!
        const aim = this._computeAutoAimAngles(muzzle.x, muzzle.y, muzzle.z, car.yaw, car.pitch, lockT, wep);
        this.spawnProjectile(owner, wep, muzzle.x, muzzle.y, muzzle.z, aim.yaw, aim.pitch, null, dmgMult * 1.65, null, null, null, { extraKnockback: 2.2, isHeavyFinisher: true });
        this.spawnFlipbook("muzzle_rocket", muzzle.x, muzzle.y, muzzle.z, 1.55);
      }
    } else if (wep.id === "mortar") {
      if (comboSpec.id === "crater") {
        // SKY HAMMER COMBO 2 — CRATER MAKER: Colossal seismic mega-mortar with 22m crater blast!
        const aim = this._computeAutoAimAngles(muzzle.x, muzzle.y, muzzle.z, car.yaw, car.pitch, lockT, wep);
        this.spawnProjectile(owner, wep, muzzle.x, muzzle.y, muzzle.z, aim.yaw, aim.pitch, null, dmgMult * 1.85, aim.vx, aim.vy, aim.vz, { blastOverride: 22.0, extraKnockback: 2.6, flipTarget: true, isHeavyFinisher: true });
        this.spawnFlipbook("muzzle_rocket", muzzle.x, muzzle.y, muzzle.z, 1.6);
      } else if (comboSpec.id === "airstrike") {
        // SKY HAMMER COMBO 3 — AIR STRIKE: 5 high-altitude mortar shells raining over target zone!
        const tgtObj = lockT === "player" ? this.getPlayerCar() : lockT;
        const cx = tgtObj ? tgtObj.x : car.x + fx * 42;
        const cz = tgtObj ? tgtObj.z : car.z + fz * 42;
        for (let k = 0; k < 5; k++) {
          this._scheduleEvent(0.25 + k * 0.16, () => {
            const ox = cx + (Math.random() - 0.5) * 18;
            const oz = cz + (Math.random() - 0.5) * 18;
            const oy = this.sampleHeight(ox, oz) + 46;
            this.spawnProjectile(owner, wep, ox, oy, oz, 0, Math.PI / 2, null, dmgMult * 0.95, (Math.random() - 0.5) * 4, -38, (Math.random() - 0.5) * 4, { isHeavyFinisher: true });
          });
        }
      } else {
        // SKY HAMMER COMBO 1 — TURTLE TURNOVER: 3 flipping mortar bombs!
        for (const sp of [-0.16, 0, 0.16]) {
          const aim = this._computeAutoAimAngles(muzzle.x, muzzle.y, muzzle.z, car.yaw + sp, car.pitch, lockT, wep);
          this.spawnProjectile(owner, wep, muzzle.x, muzzle.y, muzzle.z, aim.yaw + sp * 0.4, aim.pitch, null, dmgMult * 1.1, aim.vx, aim.vy, aim.vz, { flipTarget: true, isHeavyFinisher: true });
        }
        this.spawnFlipbook("muzzle_rocket", muzzle.x, muzzle.y, muzzle.z, 1.4);
      }
    } else if (wep.id === "mines") {
      if (comboSpec.id === "magnetic") {
        // ROADKILL COMBO 2 — MAGNETIC MINE: 2 homing proximity mines that chase nearby rivals!
        for (const side of [-1.6, 1.6]) {
          this.spawnMine(owner, car.x - fx * 3.4 + rx * side, car.z - fz * 3.4 + rz * side, wep, dmgMult * 1.25, { magnetic: true });
        }
      } else if (comboSpec.id === "bearhug") {
        // ROADKILL COMBO 3 — BEAR HUG: Magnetic trap mine that pulls, slows & flips victims!
        this.spawnMine(owner, car.x - fx * 3.2, car.z - fz * 3.2, wep, dmgMult * 1.55, { magnetic: true, bearHug: true });
      } else {
        // ROADKILL COMBO 1 — CACTUS PATCH: 3 spread mines!
        for (const side of [-2.4, 0, 2.4]) {
          this.spawnMine(owner, car.x - fx * 3.4 + rx * side, car.z - fz * 3.4 + rz * side, wep, dmgMult * 1.15);
        }
      }
    } else if (wep.id === "flamer") {
      if (comboSpec.id === "oilslick") {
        // BRIMSTONE COMBO 2 — OIL SLICK: Giant black slippery hazard behind car that spins pursuers!
        this.spawnHazardPool(owner, car.x - fx * 4.5, car.z - fz * 4.5, 9.5, 9.5, "oil", 0x161210, dmgMult);
      } else if (comboSpec.id === "flamewheel") {
        // BRIMSTONE COMBO 3 — FLAME WHEEL: Blazing ground-skimming wave of 7 fireballs rolling forward!
        for (let k = 0; k < 7; k++) {
          this._scheduleEvent(k * 0.065, () => {
            const c = owner === "player" ? this.getPlayerCar() : car;
            const cf = Math.sin(c.yaw), cz = Math.cos(c.yaw);
            const wx = c.x + cf * (3.5 + k * 5.2);
            const wz = c.z + cz * (3.5 + k * 5.2);
            const wy = this.sampleHeight(wx, wz) + 1.0;
            this.spawnExplosion(wx, wy, wz, 0.95, false, 0xff5722, "fire");
            this.applySplashDamage(wx, wy, wz, 7.5, 22 * dmgMult, owner, null, "flamer", true, { ignite: true });
          });
        }
      } else {
        // BRIMSTONE COMBO 1 — FIRE WALL: 8-way burning blast ring!
        for (let i = 0; i < 8; i++) {
          const ang = car.yaw + (Math.PI * 2 * i) / 8;
          this.spawnProjectile(owner, wep, car.x + Math.sin(ang) * 2.2, car.y + 1.2, car.z + Math.cos(ang) * 2.2, ang, 0, null, dmgMult * 1.4, null, null, null, { isHeavyFinisher: true });
        }
        this.spawnShockRing(car.x, car.y + 0.4, car.z, 1.4, 0xff5722);
      }
    }
    if (owner === "player") this.player.shake = Math.min(1.2, this.player.shake + 0.35);
  }

  // Reconstructed special behavior. Native launch audio is audited separately;
  // effects, damage and timing are not yet fully ported from the DLL callbacks.
  executeUniqueSpecial(owner, car, spInfo, target, dmgMult = 1.0) {
    if (!this.canActivateSpecial(spInfo, car, target)) return false;
    const colHex = new THREE.Color(spInfo.color).getHex();
    const lockT = this._isTargetLockable(target) ? target : null;
    if (owner === "player") {
      this.onPopup(`★ ${spInfo.name}! ★`, spInfo.color);
      this.player.shake = Math.min(1.3, this.player.shake + 0.38);
      this.onCameraKick?.(0.85, 0.18, 0, 2.2);
    }

    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    const rx = Math.cos(car.yaw), rz = -Math.sin(car.yaw);
    const sx = car.x + fx * 1.8, sy = car.y + 1.9, sz = car.z + fz * 1.8;
    const vIdx = owner === "player" ? this.getPlayerVehicleIndex() : (car.vehIdx ?? 0);
    this.audio?.playVehicleSpecial(vIdx, sx, sy, sz, owner === "player");

    const getOrigin = () => {
      const c = owner === "player" ? this.getPlayerCar() : car;
      const cf = Math.sin(c.yaw), cz = Math.cos(c.yaw);
      return { c, fx: cf, fz: cz, rx: cz, rz: -cf, x: c.x + cf * 1.9, y: c.y + 1.85, z: c.z + cz * 1.9 };
    };
    const isAliveShooter = () => (owner === "player" ? this.player.deadTimer <= 0 : car.alive);

    const variant = owner === 'player' ? this.getPlayerVariant?.() : car.variant;
    if (NATIVE_CONTROLLER_STYLES.has(spInfo.style)) {
      return this.getNativeControllers().start(spInfo.style, owner, car, lockT === 'player' ? this.getPlayerCar() : lockT,
        variant === 'upgraded' ? 'upgraded' : 'stock', dmgMult);
    }
    const nativePlan = createNativeLaunchPlan(spInfo.style, variant);
    if (nativePlan) {
      for (const shot of nativePlan) {
        const launch = () => {
          if (!isAliveShooter()) return;
          const o = getOrigin();
          const direction = shot.backwards ? -1 : 1;
          const yaw = o.c.yaw + (shot.backwards ? Math.PI : 0);
          const pitch = (o.c.pitch || 0) * direction;
          const x = o.c.x + o.fx * 2 * direction + o.rx * shot.side;
          const z = o.c.z + o.fz * 2 * direction + o.rz * shot.side;
          this.spawnProjectile(owner, shot.weapon, x, o.y, z, yaw, pitch,
            shot.weapon.homing ? lockT : null, dmgMult,
            Math.sin(yaw) * Math.cos(pitch) * shot.weapon.speed + (o.c.vx || 0),
            -Math.sin(pitch) * shot.weapon.speed + (o.c.vy || 0),
            Math.cos(yaw) * Math.cos(pitch) * shot.weapon.speed + (o.c.vz || 0),
            { ...shot.extra, specialTag: spInfo.name });
        };
        if (shot.delay > 0) this._scheduleEvent(shot.delay, launch); else launch();
      }
      return;
    }

    switch (spInfo.style) {
      case "wheel_fortune": {
        // Wheel O' Fortune launches one native projectile; it is not a radial pulse.
        const variant = owner === 'player' ? this.getPlayerVariant?.() : car.variant;
        const shot = createWheelFortuneShot(variant, this.specialRandom || Math.random);
        const pitch = car.pitch || 0;
        const cp = Math.cos(pitch);
        this.spawnProjectile(owner, shot.weapon, sx, sy, sz, car.yaw, pitch, null, dmgMult,
          fx * cp * shot.weapon.speed + (car.vx || 0),
          -Math.sin(pitch) * shot.weapon.speed + (car.vy || 0),
          fz * cp * shot.weapon.speed + (car.vz || 0),
          { ...shot.extra, specialTag: spInfo.name });
        break;
      }

      case "photon": {
        const bank = variant === 'upgraded' ? 'upgraded' : 'stock';
        const template = this.projectileTemplates[`disco_ball_${bank}`];
        const mesh = template ? template.clone(true) : new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 8), this.matTracer);
        mesh.position.set(sx, sy, sz);
        this.combatGroup.add(mesh);
        this.activeSpecialFX.push({ kind: 'native_disco_ball', mesh, owner, targetRef: lockT,
          x: sx, y: sy, z: sz, vy: 16, age: 0, life: NATIVE_DISCO_TOPOLOGY.lifetimeTicks / 60,
          nextEmission: NATIVE_DISCO_TOPOLOGY.emissionTicks / 60, bank, dmgMult,
          emittedCount: 0,
          sharedAsset: Boolean(template) });
        break;
      }

      default:
        break;
    }
  }

  // Persistent ground hazard pool (Smog Check toxic cloud, Brimstone Oil Slick, Fire Wall)
  spawnHazardPool(owner, x, z, radius = 8.0, life = 6.0, kind = "oil", colorHex = 0x1a1512, dmgMult = 1.0) {
    const gy = this.sampleHeight(x, z);
    const geo = new THREE.CircleGeometry(radius, 24);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: kind === "oil" ? 0.72 : 0.48,
      blending: kind === "oil" ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, gy + 0.12, z);
    mesh.userData.noGTAO = true;
    this.combatGroup.add(mesh);
    this.activeSpecialFX.push({
      kind: "hazard_pool",
      poolType: kind,
      owner,
      x,
      y: gy,
      z,
      radius,
      dmgMult,
      mesh,
      age: 0,
      life,
      tickCd: 0,
    });
  }

  spawnMine(owner, x, z, weapon, dmgMult = 1.0, opts = {}) {
    const gy = this.sampleHeight(x, z);
    let mesh;
    const blinkFrames = [];
    if (this.projectileTemplates.mine) {
      mesh = this.projectileTemplates.mine.clone(true);
      mesh.traverse((obj) => {
        if (obj.name && obj.name.startsWith("anim_fx_")) {
          const m = obj.name.match(/_f(\d+)_of_/);
          if (m) blinkFrames[Number(m[1])] = obj;
        }
      });
    } else {
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 0.28, 10), this.matMetalDebris);
    }
    if (opts.bearHug) mesh.scale.setScalar(1.35);
    mesh.position.set(x, gy + 0.08, z);
    this.combatGroup.add(mesh);
    this.mines.push({
      mesh,
      blinkFrames,
      owner,
      x,
      y: gy + 0.08,
      z,
      armed: 0.75,
      age: 0,
      life: 36,
      damage: weapon.damage * dmgMult,
      blast: opts.bearHug ? weapon.blast * 1.4 : weapon.blast,
      magnetic: Boolean(opts.magnetic),
      bearHug: Boolean(opts.bearHug),
    });
  }

  spawnProjectile(owner, weapon, x, y, z, yaw, pitch, target, dmgMult = 1.0, customVx = null, customVy = null, customVz = null, extra = {}) {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const sx = x + fx * 0.55;
    const sz = z + fz * 0.55;

    let mesh;
    if (weapon.isGas) {
      this.geoSpecialGas ||= new THREE.SphereGeometry(0.7, 10, 8);
      this.matSpecialGas ||= new THREE.MeshBasicMaterial({ color: 0x9acd32, transparent: true, opacity: 0.35, depthWrite: false });
      mesh = new THREE.Mesh(this.geoSpecialGas, this.matSpecialGas);
    } else if (weapon.isFlame) {
      mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xff7b1a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending })
      );
    } else if (weapon.projKey && this.projectileTemplates[weapon.projKey]) {
      mesh = this.projectileTemplates[weapon.projKey].clone(true);
      const sc = weapon.projectileScale ?? (weapon.id === "cannon" ? 1.18 : weapon.id === "mortar" ? 1.28 : 0.80);
      mesh.scale.setScalar(sc);
    } else {
      mesh = new THREE.Mesh(this.geoTracer, this.matTracer);
    }

    let vx = customVx !== null ? customVx : fx * weapon.speed;
    let vz = customVz !== null ? customVz : fz * weapon.speed;
    let vy = customVy !== null ? customVy : -Math.sin(pitch) * weapon.speed;
    if (customVy === null) {
      if (weapon.id === "mortar") vy += 25.0;
      else if (weapon.id === "cannon") vy += 4.2;
    }

    mesh.position.set(sx, y, sz);
    mesh.lookAt(sx + vx, y + vy, sz + vz);
    this.combatGroup.add(mesh);

    this.projectiles.push({
      owner,
      weapon,
      mesh,
      x: sx,
      y,
      z: sz,
      vx,
      vy,
      vz,
      target,
      damage: weapon.damage * dmgMult,
      life: weapon.life ?? (weapon.id === "mg" ? 1.15 : weapon.isFlame ? 0.65 : 4.8),
      trailCd: 0,
      extra,
    });
  }

  // Reconstructed WHAMMY window; native timing/multiplier have not been decoded.
  // Keep each attacker's sequence separate and award only when its tier increases.
  _checkWhammyBonus(victimObj, wepTag, owner) {
    if (!owner || !wepTag) return 1;
    const now = this.combatTime || 0;
    const hits = (victimObj.recentHits || []).filter((h) => now - h.t < 2.6);
    const previous = new Set(hits.filter((h) => h.owner === owner).map((h) => h.w)).size;
    victimObj.recentHits = hits.filter((h) => h.owner !== owner || h.w !== wepTag);
    victimObj.recentHits.push({ owner, w: wepTag, t: now });
    const distinct = new Set(victimObj.recentHits.filter((h) => h.owner === owner).map((h) => h.w)).size;
    if (distinct >= 2) {
      if (owner === 'player' && distinct > previous) {
        this.audio?.playWhammy();
        this.onPopup(`${distinct}× WHAMMY!`, "#ff8c2b");
        this.player.score += distinct * 200;
      }
      return 1.35;
    }
    return 1.0;
  }

  _applyDamageToEnemy(e, rawDmg, srcX, srcZ, owner, wepTag, isHeavyFinisher = false, opts = {}) {
    if (!e.alive) return;
    if (e.nativeControl?.state?.phase === 'underground') return;
    if (e.shield > 0) {
      e.shield = Math.max(0, e.shield - rawDmg);
      if (e.shield <= 0 && e.shieldNode) e.shieldNode.visible = false;
      return;
    }

    const whammyMult = this._checkWhammyBonus(e, wepTag, owner);
    const dmg = rawDmg * whammyMult;
    e.hp -= dmg;

    // Update AI Free-For-All retaliation memory (so AI retaliates against whoever shot it — player OR another AI!)
    if (owner && owner !== e) {
      e.lastAttacker = owner;
      e.aggroTimer = 9.0;
    }

    if (opts.ignite) e.burnTimer = Math.max(e.burnTimer, 4.5);
    if (opts.slowTarget) e.slowTimer = Math.max(e.slowTimer, 4.5);
    if (opts.flipTarget) e.flipRoll = Math.PI;

    // Knockback impulse
    const dx = e.x - srcX;
    const dz = e.z - srcZ;
    const ln = Math.hypot(dx, dz) || 1;
    const massScale = 1 / Math.max(.75, e.vehStats?.collisionMass ?? e.mass ?? 1);
    const kb = (opts.extraKnockback || 1.0) * Math.min(20, dmg * 0.45) * massScale;
    if (kb > 2 && !opts.skipKnockback) {
      e.vx += (dx / ln) * kb;
      e.vz += (dz / ln) * kb;
      if (opts.extraKnockback > 1.3) {
        e.vy = Math.max(e.vy, 9.5 * opts.extraKnockback * 0.5 * massScale);
        e.grounded = false;
      }
    }

    if (owner === "player") {
      this.player.score += Math.round(dmg * 10);
      this.onHitDamage?.(e.x, e.y + 2.3, e.z, Math.round(dmg), whammyMult > 1.0, false);
    }

    // Pilar 2: Update progressive chassis charring + launch flying car panels on heavy hits!
    this._updateChassisDamageVisual(e.pivot, e.hp / Math.max(e.maxHp, 1), e.wreckedTimer > 0);
    if (dmg >= 18) {
      this.spawnCarPartBurst(e.x, e.y + 1.0, e.z, dmg >= 34 ? 2 : 1, e.hp < e.maxHp * 0.35);
    }

    // Authentic PS1 WRECKED -> TOTAL IT! State Machine!
    if (e.hp <= 0) {
      const wasWrecked = e.wreckedTimer > 0;
      if (!wasWrecked && !isHeavyFinisher && dmg < 30) {
        // Enter WRECKED burning limp-mode for 4.5s ("Total it!")
        e.hp = 8;
        e.wreckedTimer = 4.5;
        this._updateChassisDamageVisual(e.pivot, 0.08, true);
        this.spawnCarPartBurst(e.x, e.y + 1.1, e.z, 3, true);
        this.audio?.playWreckSizzle(e.x, e.y + 1.0, e.z);
        this.spawnExplosion(e.x, e.y + 1.2, e.z, 1.0, false);
        this.spawnSalvageBurst(e.x, e.y + 1.3, e.z, 1);
        if (owner === "player") {
          this.onPopup(`${e.name.toUpperCase()} WRECKED — TOTAL IT!`, "#ff9f43");
        }
      } else {
        // TOTALED!! Triple Salvage Points!
        const isTotal = wasWrecked || isHeavyFinisher || dmg >= 28;
        this.killEnemy(e, owner, isTotal);
      }
    }
  }

  applySplashDamage(x, y, z, radius, maxDmg, owner, directTarget = null, wepTag = "explosive", isHeavyFinisher = false, opts = {}) {
    const pc = this.getPlayerCar();

    // Smash nearby crates caught in blast radius!
    for (const cr of this.crates) {
      if (cr.state === "intact" && Math.hypot(cr.x - x, cr.z - z) < radius + 1.6) {
        this.smashCrateOpen(cr, null);
      }
    }

    // Check interactive Giant Rockets, Crater Meteorite & 66 Drive-In Screen!
    for (const ip of this.interactiveProps) {
      if (ip.state === "intact" && Math.hypot(ip.x - x, ip.z - z) < radius + 7.5) {
        this._damageInteractiveProp(ip, maxDmg, owner);
      }
    }

    // Check ROUTE66.DLL Destructible Buildings (0xFxxx rubble, DonutShop, Burger, Walls), Giant Ant, Police Cruisers & Chain-Exploding Gas Pumps!
    this.events.damageDestructibleAt(x, y, z, radius, maxDmg, owner);
    this.livingWorld?.damageGasPumpsAt(x, y, z, radius, maxDmg, owner);

    // Player splash damage
    if (owner !== "player" && this.player.deadTimer <= 0) {
      const d = Math.hypot(pc.x - x, pc.y + 1.2 - y, pc.z - z);
      if (d < radius + 2.4) {
        const falloff = directTarget === 'player' ? 1 : Math.max(0.25, 1 - d / (radius + 2.4));
        this.damagePlayer(maxDmg * falloff, x, z, opts);
      }
    }

    // ALL AI enemies splash damage (works for BOTH player blasts AND AI-vs-AI blasts!)
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (owner === e && e !== directTarget) continue;
      const d = Math.hypot(e.x - x, e.y + 1.2 - y, e.z - z);
      if (d < radius + e.radius) {
        const falloff = e === directTarget ? 1.0 : Math.max(0.25, 1 - d / (radius + e.radius));
        this._applyDamageToEnemy(e, maxDmg * falloff, x, z, owner, wepTag, isHeavyFinisher || radius >= 9.0, opts);
      }
    }
  }

  _damageInteractiveProp(ip, dmg, owner) {
    if (ip.state !== "intact") return;
    ip.curHp -= dmg;
    if (ip.curHp > 0) return;

    if (ip.kind === "rocket") {
      // GIANT ROCKET LAUNCH EVENT!!
      ip.state = "launching";
      ip.velY = 8.0;
      ip.timer = 4.5;
      this.disabledColliderNodes.add(ip.node_name);
      this.spawnExplosion(ip.x, ip.y + 2.0, ip.z, 1.85, false);
      this.audio?.playRocketLaunch(ip.x, ip.y + 2.0, ip.z);
      this.onKillFeed("FOGUETE GIGANTE DECOLOU EM METEOR CRATER!", "#ff9f43");
      if (owner === "player") {
        this.onPopup("ROCKET LAUNCH! (+500)", "#ff9f43");
        this.player.score += 500;
      }
      // Drop a bonus Brown '?' Crate at the launchpad!
      this._addArenaPickupEntity({
        kind: "brown_crate",
        wepId: STANDARD_WEAPON_POOL[Math.floor(Math.random() * STANDARD_WEAPON_POOL.length)],
        x: ip.x + 5.0,
        z: ip.z + 5.0,
        yaw: 0,
        temporary: true,
      }, 9000 + Math.floor(Math.random() * 999));
    } else if (ip.kind === "meteor_ant") {
      // CRATER METEORITE SHATTER -> SHOCKWAVE + GIANT ALIEN ANT BOSS (ROUTE66.DLL @ 0x221C) + WRENCH DROP (oid 0x0121)!
      ip.state = "destroyed";
      ip.node.visible = false;
      ip.timer = 70.0;
      this.disabledColliderNodes.add(ip.node_name);
      this.spawnExplosion(ip.x, ip.y + 3.0, ip.z, 2.5, true, 0x39ff88);
      this.applySplashDamage(ip.x, ip.y + 1.5, ip.z, 26.0, 35, null, null, "meteor", true, { extraKnockback: 2.2 });
      if (owner === "player") {
        this.player.score += 750;
      }
      // Authentic ROUTE66.EXP oid=0x0121 (f1=0x0041) crater-center Repair Wrench drop!
      this._addArenaPickupEntity({
        kind: "wrench",
        wepId: null,
        x: ip.x + 2.8,
        z: ip.z + 2.8,
        yaw: 0,
        temporary: true,
      }, 9400 + Math.floor(Math.random() * 999));
      this.events.spawnGiantAnt(ip.x, ip.z, this.getRenderMode());
    } else if (ip.kind === "theatre") {
      // Authentic ROUTE66.EXP oid=0x003E reward: blasting the 66 Drive-In screen reveals rubble hole & drops Green Special Crate!
      ip.state = "destroyed";
      ip.node.visible = false;
      if (ip.rubbleObj) ip.rubbleObj.visible = true;
      this.disabledColliderNodes.add(ip.node_name);
      ip.timer = 75.0;
      this.spawnExplosion(ip.x, ip.y + 8.0, ip.z, 2.2, true, 0x39ff88);
      this.onKillFeed("TELA DO 66 DRIVE-IN DESTRUÍDA — CAIXA VERDE ESPECIAL LIBERADA!", "#39ff88");
      if (owner === "player") {
        this.onPopup("DRIVE-IN DESTRUÍDO! CAIXA VERDE NO PÁTIO!", "#39ff88");
        this.player.score += 500;
      }
      this._addArenaPickupEntity({
        kind: "green_special",
        wepId: null,
        x: ip.x - 4.0,
        z: ip.z + 10.0,
        yaw: 0,
        temporary: true,
      }, 9600 + Math.floor(Math.random() * 999));
    }
  }

  damagePlayer(dmg, srcX, srcZ, opts = {}) {
    if (this.quest.active && (this.quest.completed || this.quest.failed)) return;
    if (this.player.deadTimer > 0) return;
    if (this.getPlayerCar?.()?.nativeControl?.state?.phase === 'underground') return;
    if (this.player.shield > 0) {
      this.player.shield = Math.max(0, this.player.shield - dmg);
      if (this.player.shield <= 0 && this.player.shieldNode) {
        this.player.shieldNode.visible = false;
        this.onPopup("SHIELD QUEBRADO!", "#39ff88");
      }
      this.player.hudDirty = true;
      return;
    }
    this.player.hp = Math.max(0, this.player.hp - dmg);
    this.player.shake = Math.min(1.3, this.player.shake + 0.35);
    if (dmg >= 10) {
      this.onCameraKick?.(0.45, 0.08, (Math.random() - 0.5) * 0.45, -1.5);
    }
    if (opts.ignite) this.player.burnTimer = Math.max(this.player.burnTimer, 3.5);
    this._updateChassisDamageVisual(this.player.vehicleRoot, this.player.hp / Math.max(this.player.maxHp, 1), false);

    const pc = this.getPlayerCar();
    if (dmg >= 16) {
      this.spawnCarPartBurst(pc.x, pc.y + 1.0, pc.z, dmg >= 30 ? 2 : 1, this.player.hp < this.player.maxHp * 0.35);
    }
    const dx = pc.x - srcX;
    const dz = pc.z - srcZ;
    const ln = Math.hypot(dx, dz) || 1;
    if (!opts.skipKnockback) {
      const massScale = 1 / Math.max(.75, this.player.vehStats?.collisionMass ?? 1);
      pc.vx = (pc.vx || 0) + (dx / ln) * Math.min(13, dmg * 0.35) * massScale;
      pc.vz = (pc.vz || 0) + (dz / ln) * Math.min(13, dmg * 0.35) * massScale;
    }

    if (this.player.hp <= 0) {
      this.player.deadTimer = 3.2;
      this.spawnCarPartBurst(pc.x, pc.y + 1.1, pc.z, 5, true);
      this.spawnExplosion(pc.x, pc.y + 1.0, pc.z, 1.95, true);
      if (this.quest.active) this.questSystem.finish(false, 'VEÍCULO DESTRUÍDO');
      else this.onPopup("TOTALED! RENASCENDO...", "#ff4757", true);
    }
  }

  killEnemy(e, killer, isTotal = true) {
    if (!e || !e.alive) return;
    e.alive = false;
    e.hp = 0;
    e.wreckedTimer = 0;
    e.flipRoll = 0;
    e.hoverTimer = 0;
    if (e.hoverRig) e.hoverRig.visible = false;
    for (const wn of e.wheelNodes) wn.rotation.z = 0;
    e.respawnTimer = this.quest.active ? 999999 : 8.5;
    e.root.visible = false;
    if (this.quest.active) {
      this.quest.enemiesDefeated = Math.min(this.quest.enemiesTotal, this.quest.enemiesDefeated + 1);
    }
    if (this.manualTarget === e) this.manualTarget = null;

    for (let i = 0; i < MAX_WEAPON_SLOTS; i++) {
      if (e.slots[i]?.mount?.node) e.pivot.remove(e.slots[i].mount.node);
      e.slots[i] = null;
    }
    e.specialAmmo = 0;
    e.shield = 0;
    if (e.shieldNode) e.shieldNode.visible = false;

    this.spawnCarPartBurst(e.x, e.y + 1.2, e.z, isTotal ? 6 : 4, true);
    this.spawnExplosion(e.x, e.y + 1.2, e.z, isTotal ? 2.15 : 1.75, true);
    // Authentic PS1 Salvage Drop: TRIPLE Yellow Salvage Coins on TOTALED!
    this.spawnSalvageBurst(e.x, e.y + 1.5, e.z, isTotal ? 3 : 1);

    if (killer === "player") {
      this.player.kills++;
      this.player.score += isTotal ? 1500 : 1000;
      if (isTotal) {
        this.audio?.playVehicleKillVoice(this.getPlayerVehicleIndex());
        this.onTotaledKillCam?.(e);
      }
      const msg = isTotal ? `TOTALED! ${e.name.toUpperCase()} (+1500 • 3× SALVAGE)` : `${e.name.toUpperCase()} DESTRUÍDO! (+1000)`;
      this.onPopup(msg, "#ff4757", true);
      this.onKillFeed(`VOCÊ TOTALIZOU ${e.name.toUpperCase()}!`, "#ff4757");
    } else if (killer && killer.name) {
      // True Free-for-All AI-vs-AI Kill Feed!
      this.onKillFeed(`${killer.name.toUpperCase()} TOTALIZOU ${e.name.toUpperCase()}!`, "#ffa502");
    } else {
      this.onKillFeed(`${e.name.toUpperCase()} FOI DESTRUÍDO!`, "#ff8c2b");
    }
    this.player.hudDirty = true;
  }

  // -------------------------------------------------------------------------
  // 7. Per-Frame Update Loop (Lock-On, Portals, Repair Bays, FFA AI, VFX)
  // -------------------------------------------------------------------------
  _updateMountRecoil(mount, dt) {
    if (!mount) return;
    if (mount.recoil <= 0 && (mount.heat || 0) <= 0) return;

    if (mount.recoil > 0) {
      mount.recoil = Math.max(0, mount.recoil - dt * 6.5);
      const k = mount.recoil;
      if (mount.id === "mortar") {
        mount.animTarget.position.set(mount.basePos.x, mount.basePos.y - k * 0.24, mount.basePos.z);
      } else {
        const kickZ = mount.id === "cannon" ? 0.38 : mount.id === "mg" ? 0.14 : 0.24;
        mount.animTarget.position.set(mount.basePos.x, mount.basePos.y, mount.basePos.z - k * kickZ);
      }
    }

    if ((mount.heat || 0) > 0) {
      mount.heat = Math.max(0, mount.heat - dt * 1.15);
      const glow = this._renderMode === "ps1" ? 0 : mount.heat * mount.heat * 1.55;
      if (mount.heatMats) {
        for (const m of mount.heatMats) m.emissiveIntensity = glow;
      }
    }
  }

  _pickPortalExit(pt, meta) {
    const exits = meta?.portal_exits || {};
    const links = pt.links || [];
    if (!links.length) return null;
    let totalW = 0;
    for (const lk of links) totalW += lk.weight || 1;
    let r = Math.random() * totalW;
    for (const lk of links) {
      r -= lk.weight || 1;
      if (r <= 0) return exits[lk.target] || null;
    }
    return exits[links[0].target] || null;
  }

  _checkPortalWarp(entity, isPlayer) {
    const meta = this.getArenaMeta();
    if (!meta || entity.portalCd > 0 || !this.portals.length) return;
    for (let i = 0; i < this.portals.length; i++) {
      const pt = this.portals[i];
      if (!pt.trigger) continue;
      if (pointInTriggerOBB(entity.x, entity.y + 0.8, entity.z, pt.trigger, isPlayer ? 0.65 : 0.4)) {
        const dest = this._pickPortalExit(pt, meta);
        if (!dest) continue;

        // Authentic ROUTE66.DLL @ 0x399C: exiting through Observatory Front Garage automatically shatters its door!
        if (dest.breakDoor) {
          this.breakDoor(dest.breakDoor, isPlayer, true);
        }
        // Physically open the High-Poly Observatory Dome shutters whenever launching from Observatory!
        if (dest.isAerialLaunch || pt.kind === "garage") {
          this.livingWorld?.triggerObservatoryDomeOpen(6.5);
        }

        entity.x = dest.x;
        entity.z = dest.z;
        entity.y = dest.isAerialLaunch ? dest.y : this.sampleHeight(dest.x, dest.z) + 0.25;
        entity.yaw = dest.yaw;
        const exitSpd = Math.max(dest.speed || 28, Math.hypot(entity.vx || 0, entity.vz || 0) + 6);
        entity.vx = Math.sin(dest.yaw) * exitSpd;
        entity.vz = Math.cos(dest.yaw) * exitSpd;
        entity.vy = dest.vy || 1.2;
        entity.grounded = !dest.isAerialLaunch;
        resetHandling(entity);
        entity.portalCd = 3.5;

        // Subtle dust cloud on tunnel exit (or rocket blast plume when launched from Observatory Dome!)
        this.audio?.playPortalWarp(dest.x, entity.y + 1.2, dest.z, dest.isAerialLaunch, isPlayer);
        if (dest.isAerialLaunch) {
          this.spawnExplosion(dest.x, dest.y, dest.z, 1.15, false, 0xff9f43);
        } else {
          this.spawnFlipbook("smoke_puff", dest.x, entity.y + 1.4, dest.z, 1.1, { color: 0x8b7762, opacity: 0.65 });
        }

        if (isPlayer) {
          this.player.shake = Math.min(1.0, this.player.shake + (dest.isAerialLaunch ? 0.55 : 0.25));
          this.onPopup(
            dest.isAerialLaunch
              ? `CANHÃO DO OBSERVATÓRIO!`
              : `TÚNEL → ${dest.name.toUpperCase()}`,
            dest.isAerialLaunch ? "#ff9f43" : "#ffe066"
          );
          this.onPortalWarp(dest);
        } else {
          this.onKillFeed(`${entity.name.toUpperCase()} ATRAVESSOU ${pt.name.toUpperCase()}!`, "#ffd166");
        }
        return;
      }
    }
  }

  _isServiceStationDestroyed(st) {
    if (!st || !this.events?.destructibles) return false;
    for (const d of this.events.destructibles) {
      if (d.kind === "ServiceStation" && Math.hypot(d.x - st.x, d.z - st.z) < 22) {
        return Boolean(d.destroyed);
      }
    }
    return false;
  }

  update(dt, elapsed, isFiring, renderMode, nightFactor = 0) {
    if (renderMode && renderMode !== this._renderMode) {
      this._renderMode = renderMode;
      const isPS1 = renderMode === "ps1";
      this._applyWeaponMetallicProfile(this.player?.mgMount, isPS1);
      for (const s of this.player?.slots || []) {
        if (s?.mount) this._applyWeaponMetallicProfile(s.mount, isPS1);
      }
      for (const e of this.enemies || []) {
        this._applyWeaponMetallicProfile(e?.mgMount, isPS1);
        for (const s of e?.slots || []) {
          if (s?.mount) this._applyWeaponMetallicProfile(s.mount, isPS1);
        }
      }
    }
    if (this.quest.active && (this.quest.completed || this.quest.failed)) return;
    const meta = this.getArenaMeta();
    if (!meta) return;
    this.combatTime = (this.combatTime || 0) + dt;
    const pc = this.getPlayerCar();

    this.player.fireCd = Math.max(0, this.player.fireCd - dt);
    this.player.portalCd = Math.max(0, this.player.portalCd - dt);
    this.player.shake = Math.max(0, this.player.shake - dt * 2.8);
    if (this.player.vehicleRoot) {
      this._updateChassisDamageVisual(this.player.vehicleRoot, this.player.hp / Math.max(this.player.maxHp, 1), false);
    }

    // Tick active powerup timers (Double Damage, Radar Jammer, Shield, Burn)
    if (this.player.doubleTimer > 0) {
      this.player.doubleTimer = Math.max(0, this.player.doubleTimer - dt);
      if (this.player.doubleTimer === 0) this.player.hudDirty = true;
    }
    if (this.player.jammerTimer > 0) {
      this.player.jammerTimer = Math.max(0, this.player.jammerTimer - dt);
      if (this.player.jammerTimer === 0) this.player.hudDirty = true;
    }
    if (this.player.hoverTimer > 0) {
      this.player.hoverTimer = Math.max(0, this.player.hoverTimer - dt);
      if (this.player.hoverTimer === 0) {
        this.player.hudDirty = true;
        this.onPopup("HOVER PODS DESATIVADOS", "#70a1ff");
      }
    }
    if (this.player.burnTimer > 0 && this.player.deadTimer <= 0) {
      this.player.burnTimer = Math.max(0, this.player.burnTimer - dt);
      this.player.hp = Math.max(1, this.player.hp - dt * 4.5);
    }

    // Animate recoil springs on ALL mounted player weapons
    this._updateMountRecoil(this.player.mgMount, dt);
    for (const s of this.player.slots) {
      if (s?.mount) this._updateMountRecoil(s.mount, dt);
    }

    // Animate 3D Green Forcefield Shield Dome
    if (this.player.shield > 0) {
      this.player.shield = Math.max(0, this.player.shield - dt * 1.1);
      if (this.player.shieldNode) {
        this.player.shieldNode.visible = this.player.shield > 0;
        this.player.shieldNode.rotation.y += dt * 2.4;
        if (this.player.shieldFrames.length > 0) {
          const fi = Math.floor(elapsed * 12) % this.player.shieldFrames.length;
          for (let i = 0; i < this.player.shieldFrames.length; i++) {
            if (this.player.shieldFrames[i]) this.player.shieldFrames[i].visible = i === fi;
          }
        }
      }
    }

    // Animate passive orbiting companions (#15 Vertigo satellite, #16 Goliath orbs, #17 Wapiti eagle)
    this._updateCompanionRig(this.player.companionRig, pc, this.player.specialAmmo, elapsed);

    // Player Portal Warp & Service Station Repair Bay!
    if (this.player.deadTimer <= 0) {
      const pWrapper = pc;
      pWrapper.portalCd = this.player.portalCd;
      this._checkPortalWarp(pWrapper, true);
      this.player.portalCd = pWrapper.portalCd;

      let inStation = false;
      const spd = Math.hypot(pc.vx || 0, pc.vz || 0);
      for (const st of this.serviceStations) {
        if (this._isServiceStationDestroyed(st)) continue;
        const insideBay = st.trigger
          ? pointInTriggerOBB(pc.x, pc.y + 0.8, pc.z, st.trigger, 2.2)
          : Math.hypot(pc.x - st.x, pc.z - st.z) < st.radius;
        if (insideBay && spd < 14 && this.player.hp < this.player.maxHp) {
          inStation = true;
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + dt * 18.0);
          this.player.burnTimer = 0;
          if (!this.player.repairing) this.onPopup("POSTO 66: REPARANDO ARMADURA...", "#2ed573");
          if (Math.random() < dt * 7) {
            this.spawnFlipbook("sparks", pc.x + (Math.random() - 0.5) * 2, pc.y + 1.4, pc.z + (Math.random() - 0.5) * 2, 0.35, { color: 0x2ed573 });
          }
          break;
        }
      }
      this.player.repairing = inStation;
    }

    // Player burning smoke/fire when damaged (Volumetric smoke + rising embers in HD, flipbooks in PS1!)
    if (this.player.deadTimer <= 0 && (this.player.hp < 50 || this.player.burnTimer > 0)) {
      const isHDVfx = Boolean(this.nextGenVfx && this.nextGenVfx.group.visible);
      this.player.smokeCd -= dt;
      if (this.player.smokeCd <= 0) {
        this.player.smokeCd = 0.16;
        if (isHDVfx) {
          this.nextGenVfx.spawnSmokePlume(pc.x + Math.sin(pc.yaw) * 0.9, pc.y + 1.55, pc.z + Math.cos(pc.yaw) * 0.9, {
            vy: 3.1, size: 1.0, grow: 2.4, life: 1.15, opacity: 0.62,
            fire: (this.player.hp < 30 || this.player.burnTimer > 0) ? 0.85 : 0.0,
            color: 0x38322e,
          });
        } else {
          this.spawnFlipbook("smoke_puff", pc.x, pc.y + 1.6, pc.z, 0.72, { vy: 2.6, color: 0x3a322c, opacity: 0.65 });
        }
      }
      if (this.player.hp < 30 || this.player.burnTimer > 0) {
        this.player.flameCd -= dt;
        if (this.player.flameCd <= 0) {
          this.player.flameCd = 0.14;
          if (isHDVfx) {
            this.nextGenVfx.spawnEmberBurst(pc.x + Math.sin(pc.yaw) * 1.0, pc.y + 1.5, pc.z + Math.cos(pc.yaw) * 1.0, 2, 0.45);
          } else {
            this.spawnFlipbook("flame_loop", pc.x + Math.sin(pc.yaw) * 1.0, pc.y + 1.55, pc.z + Math.cos(pc.yaw) * 1.0, 0.65, { vy: 1.5, color: 0xff7b1a, fps: 18 });
          }
        }
      }
    }

    if (this.player.deadTimer > 0) {
      this.player.deadTimer -= dt;
      if (this.player.deadTimer <= 0 && !this.quest.active) {
        this.resetPlayerLoadout();
        const sp = meta.spawns[0];
        if (sp) {
          pc.x = sp.x; pc.z = sp.z; pc.y = this.sampleHeight(sp.x, sp.z);
          pc.vx = 0; pc.vz = 0; pc.vy = 0; pc.speed = 0; pc.yaw = sp.yaw; resetHandling(pc);
        }
        this.onPopup("DE VOLTA À BATALHA! (SÓ METRALHADORA)", "#27d3c6");
      }
    } else if (isFiring) {
      this.firePlayerWeapon(false, false);
    }

    // 1) Authentic PS1 Target Lock-On System (supports manual Tab/T selection + auto-lock + Radar Jammer!)
    const fx = Math.sin(pc.yaw);
    const fz = Math.cos(pc.yaw);
    const lockRange = 180 + this.player.salvageBonuses.avoid * 15;
    let bestE = null;
    if (this.manualTarget && this.manualTarget.alive && Math.hypot(this.manualTarget.x - pc.x, this.manualTarget.z - pc.z) < lockRange + 40) {
      bestE = this.manualTarget;
    } else {
      this.manualTarget = null;
      let bestScore = Infinity;
      const lockCands = [...this.enemies];
      if (this.events?.giantAnt?.alive) lockCands.push(this.events.giantAnt);
      for (const e of lockCands) {
        if (!e.alive) continue;
        const dx = e.x - pc.x;
        const dz = e.z - pc.z;
        const dist = Math.hypot(dx, dz);
        if (dist > lockRange || dist < 1) continue;
        const dot = (dx * fx + dz * fz) / dist;
        if (dot > 0.45) {
          const sc = dist * (1.65 - dot);
          if (sc < bestScore) { bestScore = sc; bestE = e; }
        }
      }
    }
    if (bestE !== this.lockedEnemy) {
      this.lockedEnemy = bestE;
      this.lockProgress = 0.25;
    }
    if (this.lockedEnemy) {
      if (this.lockedEnemy.jammerTimer > 0) {
        this.lockState = "jammed";
        this.lockProgress = 0;
      } else if (this.lockedEnemy.wreckedTimer > 0) {
        this.lockState = "wrecked";
        this.lockProgress = 1;
      } else {
        const tgtAvd = this.lockedEnemy.vehStats?.avdNorm ?? 0.4;
        const lockRate = 2.85 - tgtAvd * 1.15; // Agile cars resist target lock longer!
        this.lockProgress = Math.min(1, this.lockProgress + dt * lockRate);
        this.lockState = this.lockProgress >= 0.85 ? "locked" : "acquiring";
      }
    } else {
      this.lockState = "none";
      this.lockProgress = 0;
    }

    // Show 3D Mortar Ground Impact Ring when Sky Hammer Mortar is active and locked!
    const actWep = this.getActivePlayerWeapon();
    if (actWep.id === "mortar" && this.lockedEnemy && this.lockedEnemy.alive && this.player.deadTimer <= 0) {
      const my = this.sampleHeight(this.lockedEnemy.x, this.lockedEnemy.z) + 0.25;
      this.mortarMarker.position.set(this.lockedEnemy.x, my, this.lockedEnemy.z);
      this.mortarMarker.rotation.z += dt * 3.0;
      this.mortarMarker.visible = true;
    } else {
      this.mortarMarker.visible = false;
    }

    // 2) Animate Service Station Repair Pads (auto-disabled when the ServiceStation building is destroyed!)
    for (const st of this.serviceStations) {
      const dead = this._isServiceStationDestroyed(st);
      if (st.group) st.group.visible = !dead;
      if (dead) continue;
      st.pad.rotation.z -= dt * 0.8;
      st.pad.material.opacity = 0.24 + Math.sin(elapsed * 3.5) * 0.10;
    }

    // 3) Animate Interactive Giant Rockets & Respawning Meteorite
    for (const ip of this.interactiveProps) {
      if (ip.state === "launching") {
        ip.timer -= dt;
        ip.velY += 28.0 * dt;
        ip.node.position.y += ip.velY * dt;
        if (Math.random() < dt * 16) {
          this.spawnFlipbook("fireball", ip.x, ip.node.position.y - 4.0, ip.z, 0.9);
          this.spawnFlipbook("smoke_cloud", ip.x, ip.node.position.y - 6.0, ip.z, 1.0, { color: 0x554c44 });
        }
        if (ip.timer <= 0) {
          ip.state = "destroyed";
          ip.node.visible = false;
          ip.timer = 35.0;
        }
      } else if (ip.state === "destroyed") {
        ip.timer -= dt;
        if (ip.timer <= 0) {
          ip.state = "intact";
          ip.curHp = ip.hp;
          ip.node.position.y = ip.origY;
          ip.node.visible = true;
          if (ip.rubbleObj) ip.rubbleObj.visible = false;
          this.disabledColliderNodes.delete(ip.node_name);
        }
      }
    }

    // 4) Update Crates, Floating 3D Weapons, Powerups & Yellow Salvage Coins!
    for (let i = this.crates.length - 1; i >= 0; i--) {
      const cr = this.crates[i];
      if (cr.state === "respawning") {
        cr.respawn -= dt;
        if (cr.respawn <= 0) {
          // Authentic PS1 oid-group spot rotation on respawn (SLUS_008.68 @ 0x8004AC6C)!
          if (cr.altSpots && cr.altSpots.length > 1) {
            cr.spotIdx = (cr.spotIdx + 1) % cr.altSpots.length;
            const nxt = cr.altSpots[cr.spotIdx];
            cr.x = nxt.x;
            cr.z = nxt.z;
            cr.elevated = Boolean(nxt.elevated);
            cr.y = cr.elevated && nxt.y !== undefined ? nxt.y : this.sampleHeight(nxt.x, nxt.z);
            cr.group.position.set(cr.x, cr.y, cr.z);
          }
          const isCrate = cr.kind === "brown_crate" || cr.kind === "green_special";
          cr.state = isCrate ? "intact" : "pickup";
          cr.hp = cr.kind === "green_special" ? 14 : 9;
          cr.group.visible = true;
          if (cr.crateMesh) { cr.crateMesh.visible = true; cr.crateMesh.scale.setScalar(1); cr.crateMesh.position.y = 0; }
          if (cr.droppedMesh) cr.droppedMesh.visible = false;
          if (cr.powerupMesh) cr.powerupMesh.visible = true;
          cr.ring.material.opacity = cr.kind === "green_special" ? 0.80 : cr.elevated ? 0.65 : isCrate ? 0.34 : 0.54;
        }
        continue;
      }

      if (cr.state === "open" && cr.droppedMesh) {
        cr.droppedMesh.rotation.y += dt * 2.7;
        cr.droppedMesh.position.y = 1.3 + Math.sin(elapsed * 3.8 + cr.phase) * 0.25;
      } else if (cr.state === "open" && cr.kind === "green_special" && cr.crateMesh) {
        cr.crateMesh.rotation.y += dt * 2.8;
        cr.crateMesh.position.y = 0.9 + Math.sin(elapsed * 4.0 + cr.phase) * 0.24;
      } else if (cr.powerupMesh) {
        cr.powerupMesh.rotation.y += dt * 2.5;
        cr.powerupMesh.position.y = 1.4 + Math.sin(elapsed * 3.4 + cr.phase) * 0.26;
      } else if (cr.kind === "green_special" && cr.crateMesh) {
        // Subtle pulsing emerald glow on rare Green 'U.S. ARMY' Special Crate
        cr.ring.scale.setScalar(1.25 + Math.sin(elapsed * 5.0 + cr.phase) * 0.14);
      }

      if (cr.kind !== "green_special") {
        cr.ring.scale.setScalar(0.96 + Math.sin(elapsed * 4.0 + cr.phase) * 0.08);
      }

      if (
        this.player.deadTimer <= 0 &&
        Math.hypot(pc.x - cr.x, pc.z - cr.z) < 3.6 &&
        Math.abs((pc.y + 1.2) - (cr.y + 0.8)) < 3.8
      ) {
        this.collectPickupByPlayer(cr);
      }
    }

    // Yellow Salvage Upgrade Coins physics & collection!
    for (let i = this.salvageDrops.length - 1; i >= 0; i--) {
      const sv = this.salvageDrops[i];
      sv.life -= dt;
      if (sv.life <= 0) {
        this.combatGroup.remove(sv.group);
        this.salvageDrops.splice(i, 1);
        continue;
      }
      sv.vy -= 20.0 * dt;
      sv.x += sv.vx * dt;
      sv.z += sv.vz * dt;
      sv.y += sv.vy * dt;
      const gy = this.sampleHeight(sv.x, sv.z) + 0.95;
      if (sv.y <= gy) {
        sv.y = gy;
        if (Math.abs(sv.vy) > 4.2) {
          this.audio?.playDebrisBounce(sv.x, sv.y, sv.z, 0.44);
        }
        sv.vy = Math.abs(sv.vy) * 0.42;
        sv.vx *= 0.65;
        sv.vz *= 0.65;
      }
      sv.group.position.set(sv.x, sv.y + Math.sin(elapsed * 5 + i) * 0.12, sv.z);
      sv.group.rotation.y += dt * 3.6;

      if (this.player.deadTimer <= 0 && Math.hypot(pc.x - sv.x, pc.z - sv.z) < 4.2) {
        this.applySalvageUpgrade(sv.kind);
        this.player.score += 250;
        this.player.hudDirty = true;
        this.audio?.playPickup("salvage");
        const labels = { speed: "TOP SPEED", accel: "ACCELERATION", armor: "ARMOR", avoid: "AVOIDANCE" };
        // Authentic PS1 B5: Collecting 4 Salvage Points in Stock (Lv.1) physically evolves the car to Hotrod (Lv.2)!
        if (this.player.salvage >= 4 && this.getPlayerVariant?.() === "stock") {
          this.applyHotrodEvolution();
          this.spawnShockRing(pc.x, pc.y + 0.5, pc.z, 2.2, 0xffd32a);
          this.nextGenVfx?.spawnSparkBurst(pc.x, pc.y + 1.2, pc.z, 34, 15);
          this.onPopup("★ SALVAGE LV.2: EVOLUÇÃO HOTROD DESBLOQUEADA! ★", "#ffd32a");
          this.onKillFeed("SEU VEÍCULO EVOLUIU PARA HOTROD (LV.2)!", "#ffd32a");
          this.onSalvageHotrodEvolve?.();
        } else {
          this.onPopup(`+1 SALVAGE POINT (${labels[sv.kind]} UP!)`, "#ffd32a");
        }
        this.combatGroup.remove(sv.group);
        this.salvageDrops.splice(i, 1);
      }
    }

    // 5) Update True Free-For-All AI Combatants!
    this.updateEnemiesFFA(dt, elapsed, meta, renderMode, nightFactor);

    // 6) Car-to-Car Ramming Collisions (Player <-> AI AND AI <-> AI!)
    this.resolveVehicleCollisions();

    // 7) Update 3D Projectiles & Blinking Roadkill Mines
    this.updateProjectiles(dt, meta);
    this.updateMines(dt);

    // 8) Update Authentic ROUTE66.DLL Stage Events & Route 66 Quest Mode!
    this.events.update(dt, elapsed, meta, renderMode, nightFactor);
    if (this.quest.active) this.updateQuest(dt, elapsed, meta);

    // 9) Update Animated PS1 Flipbooks, Beams, Debris, Shockwaves & Next-Gen Decals/Volumetric VFX
    this.updateVFX(dt, elapsed);
  }

  // -------------------------------------------------------------------------
  // 8. Tactical Free-For-All AI Brain (PS1 Vigilante 8 Archetypes: Brawler,
  //    Skirmisher, Gunner — Standoff Firing, Ram Passes, Disengage U-Turns,
  //    Reverse Unstuck, Obstacle Whiskers, LoS Checks & Roadkill Mines!)
  // -------------------------------------------------------------------------
  _probeAIObstacles(e, meta) {
    const speed = Math.hypot(e.vx, e.vz);
    const look = Math.min(38, Math.max(13, speed * 0.8 + speed * speed / 42));
    const probe = yaw => {
      const x = Math.sin(yaw), z = Math.cos(yaw);
      let previous = this.sampleHeight(e.x, e.z, e.y);
      for (let distance = 5; distance <= look + 0.01; distance += 5) {
        const px = e.x + x * distance, pz = e.z + z * distance;
        const height = this.sampleHeight(px, pz, e.y);
        const hit = pointHitsArenaColliders(px, e.y + 1.15, pz, meta, this.disabledColliderNodes, 1);
        if ((hit.hit && !hit.breakable) || (height - previous) / 5 > 0.7) return distance;
        previous = height;
      }
      return Infinity;
    };
    const center = probe(e.yaw), left = probe(e.yaw - 0.52), right = probe(e.yaw + 0.52);
    e.avoidDistance = center;
    e.avoidBlocked = center < 10;
    e.avoidSteer = Number.isFinite(center)
      ? (left > right ? -0.85 : right > left ? 0.85 : e.strafeSign * 0.95)
      : Number.isFinite(left) && right > left ? 0.42 : Number.isFinite(right) && left > right ? -0.42 : 0;
    if (e.avoidBlocked && e.navWp) {
      e.blockedRouteEdges ||= new Set();
      e.blockedRouteEdges.add(`${Math.min(e.navWp.fromIndex, e.navWp.nodeIndex)}:${Math.max(e.navWp.fromIndex, e.navWp.nodeIndex)}`);
      e.blockedRouteUntil = (this.combatTime || 0) + 3;
      e.navCd = 0;
    }
    if (e.blockedRouteUntil && (this.combatTime || 0) > e.blockedRouteUntil) e.blockedRouteEdges?.clear();
  }

  _hasLineOfSight(ax, ay, az, bx, by, bz, meta) {
    for (let k = 1; k <= 3; k++) {
      const t = k * 0.25;
      const px = ax + (bx - ax) * t;
      const py = ay + 1.35 + (by - ay) * t;
      const pz = az + (bz - az) * t;
      const hit = pointHitsArenaColliders(px, py, pz, meta, this.disabledColliderNodes, 0.35);
      if (hit.hit && !hit.breakable) return false;
    }
    return true;
  }

  _tryDropAIMine(e) {
    if (e.mineCd > 0) return false;
    const mSlot = e.slots.find((s) => s && s.id === "mines" && s.ammo > 0);
    if (!mSlot) return false;
    const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
    const dmgMult = (e.doubleTimer > 0 ? 1.5 : 1.0) * (e.target === "player" ? 0.65 : 0.95);
    this.spawnMine(e, e.x - fx * 3.1, e.z - fz * 3.1, WEAPONS_DB.mines, dmgMult);
    this.audio?.playWeaponFire("mines", e.x, e.y + 0.8, e.z, false, false);
    mSlot.ammo--;
    if (mSlot.ammo <= 0) {
      if (mSlot.mount?.node) e.pivot.remove(mSlot.mount.node);
      const si = e.slots.indexOf(mSlot);
      if (si >= 0) e.slots[si] = null;
    }
    e.mineCd = 3.2;
    return true;
  }

  updateEnemiesFFA(dt, elapsed, meta, renderMode, nightFactor = 0) {
    const pc = this.getPlayerCar();
    const w = meta.world;
    const isHD = renderMode !== "ps1";

    for (const e of this.enemies) {
      e.shadow.visible = isHD;
      if (e.aiHeadMat) {
        const hlOn = isHD && e.alive && nightFactor > 0.22;
        e.aiHeadMat.opacity = hlOn ? Math.min(0.92, nightFactor * 1.15) : 0;
      }
      e.portalCd = Math.max(0, e.portalCd - dt);
      e.aggroTimer = Math.max(0, e.aggroTimer - dt);
      e.doubleTimer = Math.max(0, e.doubleTimer - dt);
      e.jammerTimer = Math.max(0, e.jammerTimer - dt);
      e.hoverTimer = Math.max(0, (e.hoverTimer || 0) - dt);
      e.slowTimer = Math.max(0, e.slowTimer - dt);
      e.mineCd = Math.max(0, (e.mineCd || 0) - dt);
      e.flipRoll *= Math.exp(-2.2 * dt);

      this._updateMountRecoil(e.mgMount, dt);
      for (const s of e.slots) if (s?.mount) this._updateMountRecoil(s.mount, dt);

      if (e.shield > 0 && e.shieldNode) {
        e.shield = Math.max(0, e.shield - dt * 1.1);
        e.shieldNode.visible = e.shield > 0;
        e.shieldNode.rotation.y += dt * 2.2;
        if (e.shieldFrames.length) {
          const fi = Math.floor(elapsed * 12) % e.shieldFrames.length;
          for (let k = 0; k < e.shieldFrames.length; k++) if (e.shieldFrames[k]) e.shieldFrames[k].visible = k === fi;
        }
      }

      if (!e.alive) {
        if (e.aiTailMat) e.aiTailMat.opacity = 0;
        if (this.quest.active) continue;
        e.respawnTimer -= dt;
        if (e.respawnTimer <= 0) {
          const sp = meta.spawns[Math.floor(Math.random() * meta.spawns.length)] || { x: 0, z: 0, yaw: 0 };
          e.x = sp.x; e.z = sp.z; e.y = this.sampleHeight(e.x, e.z);
          e.vx = 0; e.vz = 0; e.vy = 0; e.speed = 0; e.yaw = sp.yaw || 0; resetHandling(e);
          e.hp = e.maxHp; e.alive = true; e.root.visible = true; e.target = null; e.lastAttacker = null;
          e.recentHits = [];
          e.hoverTimer = 0; if (e.hoverRig) e.hoverRig.visible = false;
          for (const wn of e.wheelNodes) wn.rotation.z = 0;
          e.aiState = "pursue"; e.aiStateTimer = 2.0; e.stuckTimer = 0; e.stuckCheckX = sp.x; e.stuckCheckZ = sp.z; e.wallHitTime = 0;
          this._updateChassisDamageVisual(e.pivot, 1.0, false);
          this.syncEnemyTransform(e);
        }
        continue;
      }

      // Burning damage-over-time & WRECKED countdown
      if (e.burnTimer > 0) {
        e.burnTimer = Math.max(0, e.burnTimer - dt);
        e.hp -= dt * 4.2;
        if (e.hp <= 0) { this.killEnemy(e, e.lastAttacker, false); continue; }
      }
      if (e.wreckedTimer > 0) {
        e.wreckedTimer -= dt;
        if (e.wreckedTimer <= 0) {
          this.killEnemy(e, e.lastAttacker, false);
          continue;
        }
      }

      if (e.companionRig) this._updateCompanionRig(e.companionRig, e, e.specialAmmo, elapsed);
      if (e.nativeControl) { this.syncEnemyTransform(e); continue; }

      // Re-pick target immediately if current target died/vanished, or every ~2.0–3.2s
      const curTargetValid =
        (e.target === "player" && this.player.deadTimer <= 0) ||
        (e.target && e.target !== "player" && e.target.alive);
      e.aiTimer -= dt;
      if (e.aiTimer <= 0 || !curTargetValid) {
        e.aiTimer = 2.0 + Math.random() * 1.4;

        // Pick BEST FREE-FOR-ALL combat target across Player + ALL other living AI enemies!
        const allTargets = [];
        if (this.player.deadTimer <= 0) {
          allTargets.push({ ref: "player", x: pc.x, z: pc.z, hp: this.player.hp, wrecked: false, jammed: this.player.jammerTimer > 0 });
        }
        for (const other of this.enemies) {
          if (other === e || !other.alive) continue;
          allTargets.push({ ref: other, x: other.x, z: other.z, hp: other.hp, wrecked: other.wreckedTimer > 0, jammed: other.jammerTimer > 0 });
        }

        let bestT = null;
        let bestScore = Infinity;
        for (const cand of allTargets) {
          let score = Math.hypot(cand.x - e.x, cand.z - e.z);
          // Strong retaliation aggro if this rival recently attacked us (keeps AI-vs-AI duels fierce!)
          if (e.aggroTimer > 0 && cand.ref === e.lastAttacker) score *= 0.48;
          // Opportunistic finisher on WRECKED cars!
          if (cand.wrecked) score *= 0.52;
          // Radar Jammer breaks AI interest!
          if (cand.jammed) score *= 2.5;
          // Spread out slightly if 2+ other rivals are already targeting this same vehicle
          let crowd = 0;
          for (const ally of this.enemies) {
            if (ally !== e && ally.alive && ally.target === cand.ref) crowd++;
          }
          if (crowd >= 2) score *= 1.28;
          score *= 0.86 + Math.random() * 0.28;
          if (score < bestScore) { bestScore = score; bestT = cand.ref; }
        }
        if (bestT !== e.target && e.aiState !== "unstuck") {
          e.aiState = "pursue";
          e.aiStateTimer = 2.5;
        }
        e.target = bestT;
      }

      // Resolve current target object & kinematics
      let tgtObj = null;
      if (e.target === "player" && this.player.deadTimer <= 0) tgtObj = pc;
      else if (e.target && e.target.alive) tgtObj = e.target;

      const tgtVx = tgtObj ? (tgtObj.vx || 0) : 0;
      const tgtVz = tgtObj ? (tgtObj.vz || 0) : 0;
      const tgtSpd = Math.hypot(tgtVx, tgtVz);
      const distT = tgtObj ? Math.hypot(tgtObj.x - e.x, tgtObj.z - e.z) : 999;
      const toTgtYaw = tgtObj ? Math.atan2(tgtObj.x - e.x, tgtObj.z - e.z) : e.yaw;
      const aimErrToTgt = wrapAngle(toTgtYaw - e.yaw);
      const absAimErr = Math.abs(aimErrToTgt);
      const hasFlamer = e.slots.some((s) => s && s.id === "flamer" && s.ammo > 0);
      const ownedCount = e.slots.filter(Boolean).length;

      // Priority Pickup Seeking (Low HP Wrench/Service Station, Rare Green Special, Unarmed Crate)
      let pickupX = 0, pickupZ = 0, seekingPickup = false;
      if (e.hp < e.maxHp * 0.36) {
        let bestD = 185;
        for (const cr of this.crates) {
          if (cr.kind === "wrench" && cr.state !== "respawning") {
            const d = Math.hypot(cr.x - e.x, cr.z - e.z);
            if (d < bestD) { bestD = d; pickupX = cr.x; pickupZ = cr.z; seekingPickup = true; }
          }
        }
        for (const st of this.serviceStations) {
          if (this._isServiceStationDestroyed(st)) continue;
          const d = Math.hypot(st.x - e.x, st.z - e.z);
          if (d < bestD) { bestD = d; pickupX = st.x; pickupZ = st.z; seekingPickup = true; }
        }
      }
      if (!seekingPickup && e.specialAmmo === 0) {
        for (const cr of this.crates) {
          if (cr.kind === "green_special" && cr.state !== "respawning") {
            const d = Math.hypot(cr.x - e.x, cr.z - e.z);
            if (d < 105) { pickupX = cr.x; pickupZ = cr.z; seekingPickup = true; break; }
          }
        }
      }
      if (!seekingPickup && e.hoverTimer <= 0) {
        for (const cr of this.crates) {
          if (cr.kind === "hover" && cr.state !== "respawning") {
            const d = Math.hypot(cr.x - e.x, cr.z - e.z);
            if (d < 52) { pickupX = cr.x; pickupZ = cr.z; seekingPickup = true; break; }
          }
        }
      }
      if (!seekingPickup && ownedCount === 0) {
        let bestD = 120;
        for (const cr of this.crates) {
          if ((cr.kind === "brown_crate" || cr.kind === "wep_pickup") && cr.state !== "respawning") {
            const d = Math.hypot(cr.x - e.x, cr.z - e.z);
            if (d < bestD) { bestD = d; pickupX = cr.x; pickupZ = cr.z; seekingPickup = true; }
          }
        }
      }

      // Proactive 10 Hz Obstacle Whiskers (walls, buildings, steep canyon faces)
      e.avoidCd = Math.max(0, (e.avoidCd || 0) - dt);
      if (e.avoidCd <= 0) {
        e.avoidCd = 0.10;
        this._probeAIObstacles(e, meta);
      }

      const evs = e.vehStats || getNormalizedVehicleStats(e.rawStats);
      const profile = e.handlingProfile ||= getHandlingProfile(evs);
      const driver = e.driverProfile ||= getAIDriverProfile(evs, e.specialInfo);
      const spdScale = e.wreckedTimer > 0 ? 0.24 : e.slowTimer > 0 ? 0.46 : 1.0;
      const aiSpdMult = 0.84 + evs.spdNorm * 0.36;
      const aiAccMult = 0.80 + evs.accNorm * 0.44;

      // Stuck Detector -> Automatic Reverse Unstuck Maneuver!
      e.stuckTimer = (e.stuckTimer || 0) + dt;
      if (e.stuckTimer >= 0.62) {
        const moved = Math.hypot(e.x - (e.stuckCheckX ?? e.x), e.z - (e.stuckCheckZ ?? e.z));
        e.stuckCheckX = e.x;
        e.stuckCheckZ = e.z;
        e.stuckTimer = 0;
        const shouldBeMoving = e.aiState !== "standoff" || distT > 38 || absAimErr > 0.45;
        if (e.aiState !== "unstuck" && e.wreckedTimer <= 0 && shouldBeMoving && !e.drivingRecovery && (moved < 1.15 || e.wallHitTime > 0.36)) {
          e.aiState = "unstuck";
          e.aiStateTimer = 0.85 + Math.random() * 0.35;
          e.unstuckSteer = e.avoidSteer !== 0 ? -Math.sign(e.avoidSteer) : -e.strafeSign;
          e.wallHitTime = 0;
        }
      }

      // Tactical AI State Machine — eliminates endless circling around stationary targets!
      e.aiStateTimer = Math.max(0, (e.aiStateTimer || 0) - dt);
      let desiredYaw = e.yaw;
      let desiredSpd = 24 * aiSpdMult * spdScale;
      let reversePivotToAim = false;
      let manualSteerOverride = null;

      if (e.aiState === "unstuck") {
        // Real reverse gear with opposite steering to pull cleanly off walls/obstacles!
        desiredSpd = -11.5 * spdScale;
        manualSteerOverride = e.unstuckSteer;
        if (e.aiStateTimer <= 0) {
          e.strafeSign = -e.strafeSign;
          e.aiState = "pursue";
          e.aiStateTimer = 2.4;
          e.wallHitTime = 0;
        }
      } else if (seekingPickup) {
        // Navigate straight (or via 89-node road graph when far) to urgent pickup/repair bay
        let navX = pickupX, navZ = pickupZ;
        const pDist = Math.hypot(pickupX - e.x, pickupZ - e.z) || 1;
        e.navCd = Math.max(0, (e.navCd || 0) - dt);
        if (pDist > 56 && meta.ai_road_graph) {
          if (e.navCd <= 0 || !e.navWp) {
            e.navCd = 0.85;
            e.navWp = this._computeRoadWaypoint(e.x, e.z, pickupX, pickupZ, meta.ai_road_graph, e);
          }
          if (e.navWp) { navX = e.navWp.x; navZ = e.navWp.z; }
        } else {
          e.navWp = null;
        }
        desiredYaw = Math.atan2(navX - e.x, navZ - e.z);
        const turnErr = Math.abs(wrapAngle(desiredYaw - e.yaw));
        desiredSpd = (turnErr > 1.05 ? 14 : 30) * aiSpdMult * spdScale;
      } else if (tgtObj) {
        const targetStationary = tgtSpd < 4.8;

        // State transitions
        if (e.aiState === "pursue") {
          if (distT < Math.max(36, driver.preferredRange + 10)) {
            if (targetStationary) {
              const wantsRam = e.hp > e.maxHp * 0.4 && Math.random() < driver.ramChance;
              if (wantsRam) {
                e.aiState = "ram_charge";
                e.aiStateTimer = 2.9;
              } else {
                e.aiState = "standoff";
                e.aiStateTimer = 4.0 + Math.random() * 2.2;
                e.standoffHpRef = e.hp;
              }
            } else if (distT < 44) {
              e.aiState = "attack_run";
              e.aiStateTimer = 3.2 + Math.random() * 1.8;
            }
          }
        } else if (e.aiState === "standoff") {
          if (tgtSpd > 6.8 || distT > driver.preferredRange + 22) {
            e.aiState = "pursue";
            e.aiStateTimer = 2.5;
          } else if (e.standoffHpRef - e.hp >= 22 || e.aiStateTimer <= 0) {
            // Dynamically break off or charge after laying down fire so combat stays intense!
            if (e.aiArchetype === "brawler" || (e.hp > e.maxHp * 0.5 && Math.random() < 0.42)) {
              e.aiState = "ram_charge";
              e.aiStateTimer = 2.6;
            } else {
              e.strafeSign = -e.strafeSign;
              e.aiState = "disengage";
              e.aiStateTimer = driver.disengageSeconds + Math.random() * 0.4;
            }
          }
        } else if (e.aiState === "ram_charge") {
          const overshot = distT < 15 && Math.cos(aimErrToTgt) < -0.15;
          if (overshot || e.aiStateTimer <= 0) {
            this._tryDropAIMine(e);
            e.aiState = "disengage";
            e.aiStateTimer = 2.1 + Math.random() * 0.8;
          }
        } else if (e.aiState === "attack_run") {
          if (targetStationary && distT < 46) {
            e.aiState = (e.aiArchetype === "brawler" && Math.random() < 0.5) ? "ram_charge" : "standoff";
            e.aiStateTimer = 4.2;
            e.standoffHpRef = e.hp;
          } else if (distT > 62) {
            e.aiState = "pursue";
            e.aiStateTimer = 2.5;
          } else if ((distT < 11.5 && Math.cos(aimErrToTgt) < 0.15) || e.aiStateTimer <= 0) {
            this._tryDropAIMine(e);
            e.aiState = "disengage";
            e.aiStateTimer = 1.8 + Math.random() * 0.7;
          }
        } else if (e.aiState === "disengage") {
          if (distT < 26) this._tryDropAIMine(e);
          if (distT >= 44 || e.aiStateTimer <= 0) {
            e.strafeSign = -e.strafeSign;
            e.aiState = targetStationary && distT < 48 ? "standoff" : "pursue";
            e.aiStateTimer = 3.2;
            e.standoffHpRef = e.hp;
          }
        }

        // State execution (steering & throttle)
        if (e.aiState === "pursue") {
          let navX = tgtObj.x, navZ = tgtObj.z;
          e.navCd = Math.max(0, (e.navCd || 0) - dt);
          if (distT > 56 && meta.ai_road_graph) {
            if (e.navCd <= 0 || !e.navWp) {
              e.navCd = 0.85;
              e.navWp = this._computeRoadWaypoint(e.x, e.z, tgtObj.x, tgtObj.z, meta.ai_road_graph, e);
            }
            if (e.navWp) { navX = e.navWp.x; navZ = e.navWp.z; }
          } else {
            e.navWp = null;
            const leadT = Math.min(0.65, distT / 82);
            navX = tgtObj.x + tgtVx * leadT;
            navZ = tgtObj.z + tgtVz * leadT;
          }
          desiredYaw = Math.atan2(navX - e.x, navZ - e.z);
          const turnErr = Math.abs(wrapAngle(desiredYaw - e.yaw));
          desiredSpd = (turnErr > 1.15 ? 14 : 31.5) * aiSpdMult * spdScale;
        } else if (e.aiState === "standoff") {
          // Dead-on aim onto stationary/slow target — ZERO orbiting!
          const idealMin = hasFlamer ? 11.5 : Math.max(10, driver.preferredRange - 10);
          const idealMax = hasFlamer ? 21.5 : driver.preferredRange + 8;
          desiredYaw = toTgtYaw;
          if (distT > idealMax) {
            // Smoothly close in and brake into firing pocket
            const approach = Math.max(10, Math.min(25, (distT - idealMin) * 0.92));
            desiredSpd = (absAimErr > 1.2 ? 10 : approach) * aiSpdMult * spdScale;
          } else if (distT < idealMin) {
            // Too close! Back up in reverse gear while keeping nose trained straight on target!
            desiredSpd = -9.8 * spdScale;
            reversePivotToAim = true;
          } else {
            // Inside ideal firing pocket!
            if (absAimErr < 0.30) {
              // Locked dead-on! Brake to a controlled turret stop/slow roll and unleash firepower!
              desiredSpd = (hasFlamer ? 3.5 : 0.0) * spdScale;
            } else if (absAimErr > 1.72) {
              // Target is behind us -> crisp 3-point reverse pivot to face target rapidly!
              desiredSpd = -8.8 * spdScale;
              reversePivotToAim = true;
            } else {
              // Target is off to the side -> slow tight turning roll to snap nose onto target!
              desiredSpd = 8.5 * aiSpdMult * spdScale;
            }
          }
        } else if (e.aiState === "ram_charge") {
          // Full-throttle straight-through ramming charge!
          const leadT = Math.min(0.28, distT / 95);
          desiredYaw = Math.atan2(tgtObj.x + tgtVx * leadT - e.x, tgtObj.z + tgtVz * leadT - e.z);
          const turnErr = Math.abs(wrapAngle(desiredYaw - e.yaw));
          desiredSpd = (turnErr > 1.35 ? 14 : 34.5) * aiSpdMult * spdScale;
        } else if (e.aiState === "attack_run") {
          // Intercept moving target cleanly with predictive lead (stays INSIDE firing cone!)
          const leadT = Math.min(0.52, distT / 88);
          desiredYaw = Math.atan2(tgtObj.x + tgtVx * leadT - e.x, tgtObj.z + tgtVz * leadT - e.z);
          if (distT > 26) desiredYaw += e.strafeSign * 0.07; // subtle weave only at medium-long range
          const turnErr = Math.abs(wrapAngle(desiredYaw - e.yaw));
          const matchSpd = Math.max(12, Math.min(33, tgtSpd + (distT - 18) * 0.85));
          desiredSpd = (turnErr > 1.05 ? 14 : matchSpd) * aiSpdMult * spdScale;
        } else if (e.aiState === "disengage") {
          // Open clean distance away from target before turning back for a fresh pass!
          desiredYaw = toTgtYaw + Math.PI + e.strafeSign * 0.36;
          desiredSpd = 28.5 * aiSpdMult * spdScale;
        }
      }

      // Anti-clumping separation from nearby living AIs + proactive obstacle whisker blending
      if (e.aiState !== "unstuck" && manualSteerOverride === null) {
        let sepX = 0, sepZ = 0;
        for (const other of this.enemies) {
          if (other === e || !other.alive) continue;
          const ox = e.x - other.x, oz = e.z - other.z;
          const od = Math.hypot(ox, oz);
          if (od > 0.01 && od < 10.5) {
            const wSep = (10.5 - od) / 10.5;
            sepX += (ox / od) * wSep;
            sepZ += (oz / od) * wSep;
          }
        }
        if ((sepX !== 0 || sepZ !== 0) && desiredSpd > 6) {
          const sepYaw = Math.atan2(sepX, sepZ);
          desiredYaw += Math.max(-0.32, Math.min(0.32, wrapAngle(sepYaw - desiredYaw) * 0.35));
        }
        // Only apply forward obstacle whiskers when moving forward (don't disturb reverse-pivot aim)
        if (desiredSpd > 3.5 && e.avoidSteer !== 0) {
          desiredYaw += e.avoidSteer * (e.avoidBlocked ? 1.15 : 0.65);
          if (e.avoidBlocked) desiredSpd = Math.min(desiredSpd, 13.0 * spdScale);
        }
      }

      const fx = Math.sin(e.yaw);
      const fz = Math.cos(e.yaw);
      const hF = this.sampleHeight(e.x + fx * 1.8, e.z + fz * 1.8, e.y);
      const hB = this.sampleHeight(e.x - fx * 1.8, e.z - fz * 1.8, e.y);
      const forwardGrade = (hF - hB) / 3.6;
      const sideX = Math.cos(e.yaw), sideZ = -Math.sin(e.yaw);
      const lateralGrade = (this.sampleHeight(e.x + sideX * 1.3, e.z + sideZ * 1.3, e.y)
        - this.sampleHeight(e.x - sideX * 1.3, e.z - sideZ * 1.3, e.y)) / 2.6;
      const isAIHover = e.hoverTimer > 0 && e.wreckedTimer <= 0;

      const fwdSpeed = e.vx * fx + e.vz * fz;

      // Steering with physically accurate reverse steering polarity!
      let targetSteer;
      if (manualSteerOverride !== null) {
        targetSteer = manualSteerOverride;
      } else {
        const diff = wrapAngle(desiredYaw - e.yaw);
        // When backing up in reverse-pivot, invert front-wheel steer so the NOSE swings onto the target!
        const polarity = (reversePivotToAim || fwdSpeed < -0.5) ? -1 : 1;
        targetSteer = Math.max(-1, Math.min(1, diff * 2.15 * polarity));
      }

      const assist = assistAIDriving(e, profile, driver, desiredYaw, desiredSpd, dt, {
        waypoint: e.aiState === 'pursue' || seekingPickup ? e.navWp : null,
        forwardGrade, obstacleDistance: desiredSpd > 0 ? e.avoidDistance : Infinity,
      });
      desiredSpd = assist.speed;
      if (manualSteerOverride === null && assist.recovering) targetSteer = assist.steer;

      // Authentic Forward + Active Brake + Reverse Gear Longitudinal Dynamics!
      let driveAcc = 0;
      if (desiredSpd >= 0) {
        if (fwdSpeed < desiredSpd - 0.8) {
          driveAcc = 23.5 * aiAccMult * spdScale;
        } else if (fwdSpeed > desiredSpd + 1.4) {
          driveAcc = -32.0; // crisp active braking!
        } else {
          driveAcc = (desiredSpd - fwdSpeed) * 4.5;
        }
      } else {
        // Reverse gear!
        if (fwdSpeed > 1.2) {
          driveAcc = -36.0; // brake hard before engaging reverse
        } else if (fwdSpeed > desiredSpd) {
          driveAcc = -18.5 * aiAccMult * spdScale;
        } else {
          driveAcc = (desiredSpd - fwdSpeed) * 4.0;
        }
      }

      driveAcc = driveAcc > 0 ? driveAcc * assist.accelerationScale : Math.max(driveAcc, -assist.brakeLimit);
      const handling = stepVehicleHandling(e, dt, {
        stats: evs, profile, throttle: Math.sign(desiredSpd), steer: targetSteer,
        driveAcceleration: driveAcc, hovering: isAIHover, forwardGrade, lateralGrade,
        aeroDrag: profile.heavyFactor > 0 ? profile.aeroDrag : 0.013,
        rollingDrag: profile.heavyFactor > 0 ? profile.poweredDrag : 0.55,
      });
      const newFwd = handling.forwardSpeed;
      const latSpeed = handling.lateralSpeed;
      if (desiredSpd === 0 && Math.abs(newFwd) < 0.12 && Math.abs(forwardGrade) < 0.04) {
        e.vx = 0; e.vz = 0;
      }
      if (e.aiTailMat) {
        const isBraking = desiredSpd < fwdSpeed - 2.2 || desiredSpd < -0.5 || (desiredSpd === 0 && Math.abs(newFwd) < 1.5);
        e.aiTailMat.opacity = isHD && e.alive ? (isBraking ? 0.90 : 0.14 + nightFactor * 0.62) : 0;
      }
      const rx = Math.cos(e.yaw), rz = -Math.sin(e.yaw);
      const nfx = Math.sin(e.yaw), nfz = Math.cos(e.yaw);
      const nrx = Math.cos(e.yaw), nrz = -Math.sin(e.yaw);

      const oldX = e.x, oldZ = e.z;
      e.x += e.vx * dt;
      e.z += e.vz * dt;
      blockTerrainStep(e, oldX, oldZ, this.sampleHeight, isAIHover);

      const pad = 20;
      if (e.x < w.min_x + pad) { e.x = w.min_x + pad; e.vx = Math.abs(e.vx) * 0.5; }
      if (e.x > w.max_x - pad) { e.x = w.max_x - pad; e.vx = -Math.abs(e.vx) * 0.5; }
      if (e.z < w.min_z + pad) { e.z = w.min_z + pad; e.vz = Math.abs(e.vz) * 0.5; }
      if (e.z > w.max_z - pad) { e.z = w.max_z - pad; e.vz = -Math.abs(e.vz) * 0.5; }

      const prevX = e.x;
      const prevZ = e.z;
      const hitDoors = resolveCarAgainstArenaColliders(e, e.radius, profile.collisionHeight, meta, this.disabledColliderNodes, { isAI: true });
      for (const dn of hitDoors) this.breakDoor(dn, false, true);
      if (Math.hypot(e.x - prevX, e.z - prevZ) > 0.08) {
        e.wallHitTime = (e.wallHitTime || 0) + dt;
        if (e.aiState !== "unstuck") {
          e.yaw += e.strafeSign * 0.75 * dt;
        }
      } else {
        e.wallHitTime = Math.max(0, (e.wallHitTime || 0) - dt * 1.5);
      }

      // Check AI Mine Tunnel Portal Warp & Service Station Repair!
      this._checkPortalWarp(e, false);
      for (const st of this.serviceStations) {
        if (this._isServiceStationDestroyed(st)) continue;
        if (Math.hypot(e.x - st.x, e.z - st.z) < st.radius && e.hp < e.maxHp) {
          e.hp = Math.min(e.maxHp, e.hp + dt * 10);
        }
      }

      // AI collects ground-reachable crates, green specials & powerups (including Hover Pods!)
      for (const cr of this.crates) {
        if (cr.state === "respawning") continue;
        const vertTol = cr.kind === "hover" ? 6.5 : 3.8;
        if (Math.hypot(cr.x - e.x, cr.z - e.z) < 3.8 && Math.abs((e.y + 1.2) - (cr.y + 0.8)) < vertTol) {
          if (cr.kind === "brown_crate" || cr.kind === "green_special") {
            if (cr.state === "intact") this.smashCrateOpen(cr, e);
            else {
              cr.state = "respawning"; cr.respawn = cr.kind === "green_special" ? 42.0 : 20.0; cr.group.visible = false;
              if (cr.droppedMesh) cr.droppedMesh.visible = false;
              if (cr.kind === "green_special") {
                e.specialAmmo = Math.min(4, e.specialAmmo + 3);
                this.onKillFeed(`${e.name.toUpperCase()} PEGOU CAIXA VERDE ESPECIAL!`, "#39ff88");
              } else {
                this.equipWeaponOnEnemy(e, cr.wepId);
              }
            }
          } else if (cr.kind === "wep_pickup") {
            cr.state = "respawning"; cr.respawn = 20.0; cr.group.visible = false;
            this.equipWeaponOnEnemy(e, cr.wepId);
          } else if (cr.kind === "wrench" && e.hp < e.maxHp) {
            cr.state = "respawning"; cr.respawn = 22.0; cr.group.visible = false;
            e.hp = Math.min(e.maxHp, e.hp + 45);
          } else if (cr.kind === "shield") {
            cr.state = "respawning"; cr.respawn = 24.0; cr.group.visible = false;
            e.shield = 40;
            if (e.shieldNode) e.shieldNode.visible = true;
          } else if (cr.kind === "jammer") {
            cr.state = "respawning"; cr.respawn = 24.0; cr.group.visible = false;
            e.jammerTimer = 14.0;
          } else if (cr.kind === "double") {
            cr.state = "respawning"; cr.respawn = 24.0; cr.group.visible = false;
            e.doubleTimer = 14.0;
          } else if (cr.kind === "hover") {
            cr.state = "respawning"; cr.respawn = 26.0; cr.group.visible = false;
            e.hoverTimer = 16.0;
            e.vy = Math.max(e.vy, 7.5);
            this.onKillFeed(`${e.name.toUpperCase()} ATIVOU HOVER PODS!`, "#38e2ff");
          }
        }
      }

      const gy = this.sampleHeight(e.x, e.z, e.y);
      if (isAIHover) {
        const hoverAlt = gy + 2.6 + Math.sin(elapsed * 3.2 + e.slot) * 0.45 + (e.avoidBlocked ? 2.4 : 0);
        e.vy += (hoverAlt - e.y) * 14.0 * dt - e.vy * 4.5 * dt;
        e.y += e.vy * dt;
        if (e.y < gy + 0.8) { e.y = gy + 0.8; e.vy = Math.max(0, e.vy); }
        e.grounded = false;
        e.pitch += (-e.speed * 0.004 - e.pitch) * Math.min(1, dt * 8);
        e.roll += (-e.steer * 0.16 - e.roll) * Math.min(1, dt * 8);
        if (e.suspension) resetSuspension(e);
      } else {
        stepVehicleSuspension(e, dt, profile, this.sampleHeight);
      }

      if (e.hoverRig) {
        e.hoverRig.visible = isAIHover;
        if (isAIHover) {
          const pulse = 0.85 + Math.sin(elapsed * 22 + e.slot) * 0.18;
          e.hoverRig.scale.set(1, pulse, 1);
        }
      }

      const wSpin = isAIHover ? 0 : (e.speed * dt) / 0.52;
      const targetFold = isAIHover ? Math.PI * 0.5 : 0;
      for (const wn of e.wheelNodes) {
        wn.rotation.x += wSpin;
        wn.rotation.z += (targetFold - wn.rotation.z) * Math.min(1, dt * 9);
      }
      for (const fw of e.frontWheelNodes) fw.rotation.y = isAIHover ? 0 : handling.steeringAngle;

      e.dustCd -= dt;
      if (e.grounded && Math.abs(e.steer || 0) > 0.72 && Math.abs(e.speed) > 16 && e.dustCd <= 0) {
        e.dustCd = 0.22;
        this.spawnTireDust(e.x, e.y, e.z, e.yaw, e.speed, 0.45);
      }
      this.decals?.updateCarSkids(
        `ai_${e.slot}`,
        e,
        e.grounded && Math.abs(latSpeed) > 3.6 && Math.abs(newFwd) > 8,
        Math.min(0.65, 0.25 + Math.abs(latSpeed) * 0.06)
      );

      // Damaged smoke & roaring fire (Volumetric smoke + rising embers in HD, PS1 flipbooks in PS1!)
      const isHDVfx = Boolean(this.nextGenVfx && this.nextGenVfx.group.visible);
      e.smokeCd -= dt;
      if ((e.hp < 58 || e.wreckedTimer > 0) && e.smokeCd <= 0) {
        e.smokeCd = (e.hp < 28 || e.wreckedTimer > 0) ? 0.11 : 0.22;
        if (isHDVfx) {
          this.nextGenVfx.spawnSmokePlume(e.x + nfx * 0.7, e.y + 1.55, e.z + nfz * 0.7, {
            vy: 3.3, size: 1.15, grow: 2.8, life: 1.25, opacity: 0.68,
            fire: (e.hp < 32 || e.burnTimer > 0 || e.wreckedTimer > 0) ? 0.92 : 0.0,
            color: 0x352e29,
          });
        } else {
          this.spawnFlipbook("smoke_puff", e.x + nfx * 0.7, e.y + 1.55, e.z + nfz * 0.7, 0.78, { vy: 2.8, color: 0x38302a, opacity: 0.72 });
        }
      }
      e.flameCd -= dt;
      if ((e.hp < 32 || e.burnTimer > 0 || e.wreckedTimer > 0) && e.flameCd <= 0) {
        e.flameCd = 0.14;
        if (isHDVfx) {
          this.nextGenVfx.spawnEmberBurst(e.x + nfx * 0.85, e.y + 1.6, e.z + nfz * 0.85, 2, 0.5);
        } else {
          this.spawnFlipbook("flame_loop", e.x + nfx * 0.85, e.y + 1.65, e.z + nfz * 0.85, 0.74, { vy: 1.6, color: 0xff7b1a, fps: 18 });
        }
      }

      // Rear-pursuit Roadkill Mine trap if someone is tailgating!
      if (e.wreckedTimer <= 0 && tgtObj && distT < 22 && Math.cos(aimErrToTgt) < -0.15) {
        this._tryDropAIMine(e);
      }

      if (e.specialInfo?.style === 'smog' && e.specialAmmo > 0 && e.fireCd <= 0 && e.wreckedTimer <= 0
          && tgtObj && distT < 22 && Math.abs(aimErrToTgt) > 2.1) {
        e.specialAmmo--;
        this.executeUniqueSpecial(e, e, e.specialInfo, e.target, 1);
        e.fireCd = 2.4;
      }

      // Free-For-All Combat Firing (range-smart weapon selection + LoS check + accurate stationary fire!)
      e.fireCd -= dt;
      if (e.wreckedTimer <= 0 && tgtObj && e.fireCd <= 0) {
        if (distT < 138) {
          const curAimErr = wrapAngle(Math.atan2(tgtObj.x - e.x, tgtObj.z - e.z) - e.yaw);
          const jammed = e.target === "player" ? this.player.jammerTimer > 0 : Boolean(e.target?.jammerTimer > 0);
          const dmgMult = (e.doubleTimer > 0 ? 1.5 : 1.0) * (e.target === "player" ? 0.58 : 0.95);
          const spStyle = e.specialInfo?.style;
          const isIndirectSpecial = spStyle === 'disruptor' || spStyle === 'railgun' || spStyle === 'tomahawk';
          const indirectReady = isIndirectSpecial && e.specialAmmo > 0 && !assist.recovering
            && ((spStyle === 'disruptor' && distT >= 15 && distT < 98)
              || ((spStyle === 'railgun' || spStyle === 'tomahawk') && distT >= 28 && distT < 120 && tgtSpd < 15))
            && this.canActivateSpecial(e.specialInfo, e, jammed ? null : e.target);

          if (indirectReady && Math.random() < 0.55) {
            e.specialAmmo--;
            this.executeUniqueSpecial(e, e, e.specialInfo, jammed ? null : e.target, dmgMult);
            e.fireCd = 2.8;
          } else if (Math.abs(curAimErr) < 0.44) {
            const clearLoS = this._hasLineOfSight(e.x, e.y, e.z, tgtObj.x, tgtObj.y, tgtObj.z, meta);
            const mortarSlot = e.slots.find((s) => s && s.id === "mortar" && s.ammo > 0);

            // Fire Unique Special if holding Green Crate Special ammo & clear LoS!
            if (clearLoS && e.specialAmmo > 0 && distT >= driver.specialMinRange && distT < driver.specialMaxRange && !assist.recovering && this.canActivateSpecial(e.specialInfo, e, jammed ? null : e.target) && Math.random() < 0.65) {
              e.specialAmmo--;
              this.executeUniqueSpecial(e, e, e.specialInfo, jammed ? null : e.target, dmgMult);
              e.fireCd = 2.4;
            } else if (clearLoS || (mortarSlot && distT > 24)) {
              // Range-smart weapon selection (Flamer close, Cannon/Rockets mid, Homing/Mortar med-long)
              let pickSlot = null;
              if (!clearLoS && mortarSlot) {
                pickSlot = mortarSlot;
              } else {
                const armedSlots = e.slots.filter((s) => s && s.ammo > 0 && s.id !== "mines");
                if (armedSlots.length > 0 && Math.random() < (e.aiState === "standoff" ? 0.62 : 0.54)) {
                  const flamerS = armedSlots.find((s) => s.id === "flamer");
                  if (distT < 23 && flamerS) {
                    pickSlot = flamerS;
                  } else {
                    const ranged = armedSlots.filter((s) => s.id !== "flamer" && (s.id !== "mortar" || distT > 22));
                    if (ranged.length > 0) {
                      pickSlot = ranged[Math.floor(Math.random() * ranged.length)];
                    } else if (distT < 25) {
                      pickSlot = armedSlots[0];
                    }
                  }
                }
              }

              const wep = pickSlot ? WEAPONS_DB[pickSlot.id] : WEAPONS_DB.mg;
              const mount = pickSlot ? pickSlot.mount : e.mgMount;
              this._triggerMountFire(mount, wep.id);
              const muzzle = this._getMountMuzzleWorld(mount, e);

              const baseSpread = jammed ? 0.44 : tgtSpd < 3.5 ? 0.04 : 0.085;
              const jitter = (Math.random() - 0.5) * baseSpread;
              const muzzleAimYaw = Math.atan2(tgtObj.x - muzzle.x, tgtObj.z - muzzle.z);
              const aim = this._computeAutoAimAngles(muzzle.x, muzzle.y, muzzle.z, muzzleAimYaw + jitter, e.pitch, jammed ? null : e.target, wep);
              const homingT = (wep.homing && !jammed) ? e.target : null;
              this.spawnProjectile(e, wep, muzzle.x, muzzle.y, muzzle.z, aim.yaw + jitter, aim.pitch, homingT, dmgMult, aim.vx, aim.vy, aim.vz);
              if (isHDVfx) {
                this.nextGenVfx.spawnMuzzleFlash(muzzle.x, muzzle.y, muzzle.z, aim.yaw, aim.pitch, wep.id === "mg" ? 0.75 : 1.15, wep.id === "mg" ? 0xffe08a : 0xffaa44);
                if (wep.id !== "mg") this.nextGenVfx.flashLight(muzzle.x, muzzle.y, muzzle.z, 0xff9b35, 24, 30, 18, true);
              } else {
                this.spawnFlipbook(wep.id === "mg" ? "muzzle_mg" : "muzzle_rocket", muzzle.x, muzzle.y, muzzle.z, wep.id === "mg" ? 0.65 : 0.8);
              }
              this.audio?.playWeaponFire(wep.id, muzzle.x, muzzle.y, muzzle.z, false, false);

              if (pickSlot) {
                pickSlot.ammo--;
                if (pickSlot.ammo <= 0) {
                  if (pickSlot.mount?.node) e.pivot.remove(pickSlot.mount.node);
                  if (pickSlot.mount) this._disposeMountResources(pickSlot.mount);
                  const si = e.slots.indexOf(pickSlot);
                  if (si >= 0) e.slots[si] = null;
                }
              }
              e.fireCd = pickSlot
                ? (wep.id === "flamer" ? 0.24 : 1.75)
                : (e.aiState === "standoff" ? 0.30 : 0.38);
            }
          }
        }
      }

      this.syncEnemyTransform(e);
    }
  }

  resolveVehicleCollisions() {
    const pc = this.getPlayerCar();

    // 1) Player <-> AI collisions
    if (this.player.deadTimer <= 0) {
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const pMass = this.player.vehStats?.collisionMass ?? this.player.vehStats?.mass ?? 1;
        const eMass = e.mass ?? e.vehStats?.mass ?? 1;
        const contact = pc.nativeControl || e.nativeControl ? null : resolveVehicleContact(pc, e, { massA: pMass, massB: eMass });
        if (contact) {
          const { impact, closingA: playerClosing, closingB: enemyClosing } = contact;
          if (impact > 4.0) {
            const pShare = eMass / (pMass + eMass);
            this.audio?.playCarImpact(contact.x, pc.y + 1, contact.z, impact);

            // If AI just completed a Ram Charge pass, cleanly break off instead of sticking nose-to-nose!
            if (e.aiState === "ram_charge") {
              this._tryDropAIMine(e);
              e.aiState = "disengage";
              e.aiStateTimer = 2.0 + Math.random() * 0.7;
            }

            const enemyWasAggressor = enemyClosing > playerClosing + 2.5;
            const massRatio = Math.max(0.55, Math.min(1.85, pMass / eMass));
            const ramDmg = Math.round(impact * (enemyWasAggressor ? 0.38 : 0.80) * massRatio);
            const playerRamTaken = Math.round(impact * (enemyWasAggressor ? 0.52 : 0.34) * (eMass / pMass));
            if (ramDmg >= 6 || playerRamTaken >= 6) {
              this.player.shake = Math.min(1.1, this.player.shake + 0.25 + pShare * 0.28);
              this.onCameraKick?.(0.60, 0.14, (Math.random() - 0.5) * 0.5, -1.8);
              this.spawnFlipbook("sparks", 0.5 * (pc.x + e.x), pc.y + 1.2, 0.5 * (pc.z + e.z), 0.72);
              this.nextGenVfx?.spawnSparkBurst(0.5 * (pc.x + e.x), pc.y + 1.1, 0.5 * (pc.z + e.z), Math.min(26, Math.round(impact * 1.4)), 14);
              if (!enemyWasAggressor && ramDmg >= 14 && e.hp > ramDmg) this.onPopup("RAM WHAMMY!", "#ff8c2b");
              if (ramDmg >= 6) {
                this._applyDamageToEnemy(e, ramDmg, pc.x, pc.z, "player", "ram", (!enemyWasAggressor && ramDmg >= 16) || e.wreckedTimer > 0, { skipKnockback: true });
              }
              if (playerRamTaken >= 6 && (enemyWasAggressor || pShare > 0.52)) {
                this.damagePlayer(playerRamTaken, e.x, e.z, { skipKnockback: true });
              }
            }
          } else {
            const relTang = Math.hypot((pc.vx || 0) - e.vx, (pc.vz || 0) - e.vz);
            if (relTang > 6.5) {
              this.audio?.playCarScrape(0.5 * (pc.x + e.x), pc.y + 0.9, 0.5 * (pc.z + e.z), Math.min(0.7, relTang / 24));
            }
          }
        }
      }
    }

    // 2) True Free-For-All AI <-> AI collisions!
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        if (!b.alive) continue;
        const mA = a.mass ?? a.vehStats?.mass ?? 1;
        const mB = b.mass ?? b.vehStats?.mass ?? 1;
        const contact = a.nativeControl || b.nativeControl ? null : resolveVehicleContact(a, b, { massA: mA, massB: mB });
        if (contact) {
          const { impact } = contact;
          if (impact > 4.5) {
            this.audio?.playCarImpact(contact.x, a.y + 1, contact.z, impact);
            if (a.aiState === "ram_charge") {
              this._tryDropAIMine(a);
              a.aiState = "disengage";
              a.aiStateTimer = 2.0 + Math.random() * 0.7;
            }
            if (b.aiState === "ram_charge") {
              this._tryDropAIMine(b);
              b.aiState = "disengage";
              b.aiStateTimer = 2.0 + Math.random() * 0.7;
            }
            const ramDmgB = Math.round(impact * 0.65 * Math.max(0.55, Math.min(1.75, mA / mB)));
            const ramDmgA = Math.round(impact * 0.45 * Math.max(0.55, Math.min(1.75, mB / mA)));
            if (ramDmgB >= 7 || ramDmgA >= 7) {
              this.spawnFlipbook("sparks", 0.5 * (a.x + b.x), a.y + 1.2, 0.5 * (a.z + b.z), 0.65);
              this.nextGenVfx?.spawnSparkBurst(0.5 * (a.x + b.x), a.y + 1.1, 0.5 * (a.z + b.z), Math.min(20, Math.round(impact * 1.2)), 13);
              if (ramDmgB >= 7) this._applyDamageToEnemy(b, ramDmgB, a.x, a.z, a, "ram", ramDmgB >= 16, { skipKnockback: true });
              if (ramDmgA >= 7) this._applyDamageToEnemy(a, ramDmgA, b.x, b.z, b, "ram", false, { skipKnockback: true });
            }
          }
        }
      }
    }
  }

  updateProjectiles(dt, meta) {
    const pc = this.getPlayerCar();

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (p.nativeControl) continue;
      p.life -= dt;
      if (p.life <= 0) {
        this.combatGroup.remove(p.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }

      // True 3D Heat-Seeking Homing Guidance (works for BOTH player AND AI targets; breaks if Radar Jammer active!)
      if (p.weapon.homing && p.target && this._isTargetLockable(p.target)) {
        const tgt = p.target === "player" ? pc : p.target;
        const dx = tgt.x - p.x;
        const dy = tgt.y + 1.3 - p.y;
        const dz = tgt.z - p.z;
        const d = Math.hypot(dx, dy, dz) || 1;
        const spd = p.weapon.speed;
        const tgtAvd =
          p.target === "player"
            ? Math.min(1, (this.player.vehStats?.avdNorm ?? 0.4) + (this.player.salvageBonuses?.avoid || 0) * 0.08)
            : (p.target.vehStats?.avdNorm ?? 0.4);
        const k = Math.min(1, dt * (8.4 - tgtAvd * 2.5));
        p.vx += ((dx / d) * spd - p.vx) * k;
        p.vy += ((dy / d) * spd - p.vy) * k;
        p.vz += ((dz / d) * spd - p.vz) * k;
      }

      if (p.extra.velocityDecay) {
        const decay = Math.exp(-p.extra.velocityDecay * dt);
        p.vx *= decay; p.vy *= decay; p.vz *= decay;
      }
      if (p.extra.scaleGrowth) {
        p.growthAge = (p.growthAge || 0) + dt;
        p.initialScale ??= p.mesh.scale.x;
        p.mesh.scale.setScalar(p.initialScale * (1 + p.extra.scaleGrowth * p.growthAge));
      }
      p.vy -= p.weapon.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz);

      // Trail FX (Volumetric sun-lit smoke & fiery exhaust trails in HD, PS1 flipbooks in PS1!)
      const isHDVfx = Boolean(this.nextGenVfx && this.nextGenVfx.group.visible);
      p.trailCd -= dt;
      if (p.weapon.isFlame && p.trailCd <= 0) {
        p.trailCd = 0.045;
        if (isHDVfx) {
          this.nextGenVfx.spawnSmokePlume(p.x, p.y, p.z, {
            vy: 1.8, size: 0.9, grow: 1.8, life: 0.45, opacity: 0.78, fire: 1.0, color: 0xff9438,
          });
          this.nextGenVfx.spawnEmberBurst(p.x, p.y, p.z, 1, 0.3);
        } else {
          this.spawnFlipbook("fireball", p.x, p.y, p.z, 0.36, { vy: 1.5, fps: 24 });
        }
      } else if (p.weapon.id !== "mg" && !p.weapon.noTrail && p.trailCd <= 0) {
        p.trailCd = 0.036;
        if (isHDVfx) {
          this.nextGenVfx.spawnSmokePlume(p.x, p.y, p.z, {
            vy: 0.7,
            size: p.weapon.id === "mortar" ? 0.95 : 0.72,
            grow: 2.1,
            life: 0.85,
            opacity: 0.56,
            fire: p.weapon.id === "cannon" ? 0.35 : 0.55,
            color: p.weapon.id === "homing" ? 0x8ef7f0 : 0xdccbb8,
          });
        } else {
          this.spawnFlipbook("smoke_puff", p.x, p.y, p.z, 0.42, {
            vy: 0.6,
            color: p.weapon.id === "homing" ? 0x8ef7f0 : 0xdccbb8,
            opacity: 0.62,
            fps: 20,
          });
        }
      }

      let hit = false;
      let hitTarget = null;

      const gy = this.sampleHeight(p.x, p.z);
      if (p.y <= gy + 0.15) hit = true;

      // Shoot Crates open (both Brown '?' & Green 'U.S. ARMY' crates!)
      if (!hit) {
        for (const cr of this.crates) {
          if (cr.state !== "intact") continue;
          const dx = p.x - cr.x, dz = p.z - cr.z;
          if (dx * dx + dz * dz < 1.9 * 1.9 && p.y >= cr.y - 0.2 && p.y <= cr.y + 2.6) {
            hit = true;
            cr.hp -= p.damage;
            if (cr.hp <= 0) {
              this.smashCrateOpen(cr, null);
              if (p.owner === "player") {
                this.onPopup(
                  cr.kind === "green_special"
                    ? "CAIXA VERDE ABERTA: ARMA ESPECIAL!"
                    : `CAIXA ABERTA: ${WEAPONS_DB[cr.wepId].name}!`,
                  cr.kind === "green_special" ? "#39ff88" : WEAPONS_DB[cr.wepId].color
                );
              }
            }
            break;
          }
        }
      }

      // Shoot Interactive Giant Rockets, Crater Meteorite & 66 Drive-In Screen!
      if (!hit) {
        for (const ip of this.interactiveProps) {
          if (ip.state !== "intact") continue;
          const rad = ip.kind === "meteor_ant" ? 11.5 : ip.kind === "theatre" ? 13.0 : 4.2;
          if (Math.hypot(p.x - ip.x, p.z - ip.z) < rad && p.y < ip.y + 22) {
            hit = true;
            this._damageInteractiveProp(ip, p.damage, p.owner);
            break;
          }
        }
      }

      // Shoot Destructible Service Station Gas Pumps (Chain-Reaction Blast!)
      if (!hit && this.livingWorld?.checkProjectileHitGasPump(p)) {
        hit = true;
      }

      // Shoot Giant Alien Ant, Highway Patrol Police Cruisers & Destructible Buildings / Smashable Props!
      if (!hit && this.events.checkProjectileHit(p)) {
        hit = true;
      }

      // Exact 3D height-aware PS1 building/OBB/convex colliders (shots pass cleanly UNDER Billboards & through alleys!)
      let hitBuilding = false;
      if (!hit) {
        const colHit = pointHitsArenaColliders(p.x, p.y, p.z, meta, this.disabledColliderNodes, 0.22);
        if (colHit.hit) {
          hit = true;
          hitBuilding = true;
          if (colHit.breakable && colHit.propNode) {
            this.damageBreakableDoor(colHit.propNode, p.damage, p.owner === "player");
          }
        }
      }

      // Enemy hit (Player OR another AI enemy!)
      if (!hit) {
        for (const e of this.enemies) {
          if (!e.alive || p.owner === e) continue;
          const dx = p.x - e.x, dz = p.z - e.z;
          if (dx * dx + dz * dz < (e.radius + 0.85) ** 2 && Math.abs(p.y - (e.y + 1.25)) < 2.4) {
            hit = true;
            hitTarget = e;
            break;
          }
        }
      }

      // Player hit
      if (!hit && p.owner !== "player" && this.player.deadTimer <= 0) {
        const dx = p.x - pc.x, dz = p.z - pc.z;
        if (dx * dx + dz * dz < 2.8 ** 2 && Math.abs(p.y - (pc.y + 1.25)) < 2.4) {
          hit = true;
          hitTarget = "player";
        }
      }

      if (hit) {
        if (p.weapon.id === 'wheel_fortune') {
          this.audio?.playWheelFortuneImpact?.(p.extra.wheelFortuneRare, p.x, p.y, p.z);
        }
        // Bruiser Ricochet Combo: bounce cleanly across ground/walls before final detonation!
        if (!hitTarget && p.extra.bouncesLeft > 0) {
          p.extra.bouncesLeft--;
          if (hitBuilding) {
            p.vx = -p.vx * 0.85;
            p.vz = -p.vz * 0.85;
          } else {
            p.y = gy + 0.45;
            p.vy = Math.max(12.5, Math.abs(p.vy) * 0.72);
          }
          this.audio?.playMortarImpact(p.x, p.y, p.z);
          this.nextGenVfx?.spawnSparkBurst(p.x, p.y, p.z, 12, 11);
          continue;
        }

        const wepTag = p.extra.specialTag || p.weapon.id;
        const opts = { ...p.extra, ignite: Boolean(p.weapon.isFlame || p.extra.ignite) };
        const blastR = p.extra.blastOverride || p.weapon.blast;
        if (blastR > 0) {
          if (p.weapon.id === "mortar") {
            this.audio?.playMortarImpact(p.x, Math.max(p.y, gy + 0.2), p.z);
          }
          const expKind = p.weapon.isFlame ? "fire" : "normal";
          this.spawnExplosion(p.x, Math.max(p.y, gy + 0.4), p.z, blastR / 7.5, false, 0xffaa33, expKind);
          this.applySplashDamage(p.x, p.y, p.z, blastR, p.damage, p.owner, hitTarget, wepTag, Boolean(p.extra.isHeavyFinisher), opts);
          if (hitTarget && hitTarget !== "player" && p.owner === "player") {
            this.audio?.playHitConfirm();
          }
        } else {
          this.spawnFlipbook("sparks", p.x, p.y, p.z, 0.38, { fps: 28 });
          this.nextGenVfx?.spawnSparkBurst(p.x, p.y, p.z, hitTarget ? 9 : 5, hitTarget ? 12 : 8);
          const isShielded = hitTarget === "player" ? this.player.shield > 0.5 : Boolean(hitTarget && hitTarget.shield > 0.5);
          this.audio?.playProjectileHit(p.x, p.y, p.z, {
            hitTarget: Boolean(hitTarget),
            shielded: isShielded,
            isPlayerShooter: p.owner === "player",
            hitBuilding,
          });
          if (hitTarget === "player") {
            this.damagePlayer(p.damage, p.x, p.z, opts);
          } else if (hitTarget) {
            this._applyDamageToEnemy(hitTarget, p.damage, p.x, p.z, p.owner, wepTag, Boolean(p.extra.isHeavyFinisher), opts);
          }
        }
        this.combatGroup.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  updateMines(dt) {
    const pc = this.getPlayerCar();
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.age += dt;
      m.life -= dt;
      m.armed = Math.max(0, m.armed - dt);
      m.mesh.rotation.y += dt * 2.5;

      if (m.blinkFrames.length >= 2) {
        const fi = Math.floor(m.age * (m.armed <= 0 ? 6 : 2)) % m.blinkFrames.length;
        for (let k = 0; k < m.blinkFrames.length; k++) if (m.blinkFrames[k]) m.blinkFrames[k].visible = k === fi;
      }

      // Magnetic Mine / Bear Hug: chase nearby enemies along the desert floor!
      if (m.magnetic && m.armed <= 0) {
        let near = null, bestD = 26;
        for (const e of this.enemies) {
          if (!e.alive || m.owner === e) continue;
          const d = Math.hypot(e.x - m.x, e.z - m.z);
          if (d < bestD) { bestD = d; near = e; }
        }
        if (m.owner !== "player" && this.player.deadTimer <= 0) {
          const dp = Math.hypot(pc.x - m.x, pc.z - m.z);
          if (dp < bestD) { bestD = dp; near = pc; }
        }
        if (near && bestD > 0.5) {
          const pullSpd = m.bearHug ? 16.5 : 13.5;
          m.x += ((near.x - m.x) / bestD) * pullSpd * dt;
          m.z += ((near.z - m.z) / bestD) * pullSpd * dt;
          m.y = this.sampleHeight(m.x, m.z, m.y) + 0.1;
          m.mesh.position.set(m.x, m.y, m.z);
        }
      }

      let detonate = m.life <= 0;
      if (!detonate && m.armed <= 0) {
        for (const e of this.enemies) {
          if (e.alive && m.owner !== e && Math.hypot(e.x - m.x, e.z - m.z) < 4.2) { detonate = true; break; }
        }
        if (!detonate && m.owner !== "player" && Math.hypot(pc.x - m.x, pc.z - m.z) < 3.8) detonate = true;
      }

      if (detonate) {
        if (m.life > 0) {
          this.spawnExplosion(m.x, m.y + 0.5, m.z, m.bearHug ? 1.85 : 1.55, false, m.bearHug ? 0xff9f43 : 0xffaa33);
          this.applySplashDamage(m.x, m.y, m.z, m.blast, m.damage, m.owner, null, "mines", true, m.bearHug ? { flipTarget: true, slowTarget: true, extraKnockback: 2.0 } : {});
        }
        this.combatGroup.remove(m.mesh);
        this.mines.splice(i, 1);
      }
    }
  }

  updateVFX(dt, elapsed = 0) {
    this.nativeControllers?.update(dt);
    for (const e of this.enemies || []) if (e.nativeControl) this.syncEnemyTransform(e);

    if (this.blastLightDecay > 0) {
      this.blastLightDecay = Math.max(0, this.blastLightDecay - dt);
      this.blastLight.intensity = Math.max(0, this.blastLight.intensity * Math.exp(-8.5 * dt));
      if (this.blastLightDecay <= 0) this.blastLight.visible = false;
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.age += dt;
      if (b.age >= b.life) {
        this.combatGroup.remove(b.mesh);
        b.mesh.geometry.dispose();
        b.mesh.material.dispose();
        this.beams.splice(i, 1);
        continue;
      }
      b.mesh.material.opacity = 0.95 * (1 - b.age / b.life);
    }

    // Process deterministic cadenced events (Tantrum Gun, Rolling Thunder, Air Strike, Disruptor Rings, etc.)
    for (let i = this.scheduledEvents.length - 1; i >= 0; i--) {
      const ev = this.scheduledEvents[i];
      ev.t -= dt;
      if (ev.t <= 0) {
        this.scheduledEvents.splice(i, 1);
        try { ev.fn(); } catch (error) { console.error("Falha em evento de combate", error); }
      }
    }

    // Process persistent PS1 Special & Combo 3D Fields (Steel Hook, Tractor Beam, Zero-G Dome, Hard Time, Hazard Pools, Halo Decoy!)
    const pc = this.getPlayerCar();
    for (let i = this.activeSpecialFX.length - 1; i >= 0; i--) {
      const fx = this.activeSpecialFX[i];
      fx.age += dt;
      const done = fx.age >= fx.life;

      if (fx.kind === 'native_disco_ball') {
        fx.vy = Math.max(0, fx.vy - 18 * dt);
        fx.y += fx.vy * dt;
        fx.mesh.position.set(fx.x, fx.y, fx.z);
        fx.mesh.rotation.y += dt * 8.38;
        fx.mesh.rotation.x += dt * 6.26;
        while (fx.age + 1e-9 >= fx.nextEmission && fx.nextEmission <= fx.life + 1e-9) {
          fx.emittedCount++;
          fx.nextEmission = (fx.emittedCount + 1) * NATIVE_DISCO_TOPOLOGY.emissionTicks / 60;
          const random = this.specialRandom || Math.random;
          const color = Math.min(2, Math.floor(random() * 3));
          const target = this._isTargetLockable(fx.targetRef) ? fx.targetRef : null;
          const obj = target === 'player' ? pc : target;
          const yaw = obj ? Math.atan2(obj.x - fx.x, obj.z - fx.z) : random() * Math.PI * 2;
          const horizontal = obj ? Math.hypot(obj.x - fx.x, obj.z - fx.z) : 20;
          const pitch = obj ? -Math.atan2(obj.y + 1.3 - fx.y, horizontal) : 0.4;
          const weapon = { id: 'disco_ray', projKey: `disco_ray_${color}_${fx.bank}`, speed: 65,
            damage: 9, blast: 0, gravity: 0, homing: Boolean(target), noTrail: true, life: 2, projectileScale: 1 };
          this.spawnProjectile(fx.owner, weapon, fx.x, fx.y, fx.z, yaw, pitch, target, fx.dmgMult);
        }
      } else if (fx.kind === "tractor_beam") {
        const tgt = fx.targetRef === "player" ? pc : fx.targetRef;
        if (tgt && (fx.targetRef === "player" ? this.player.deadTimer <= 0 : tgt.alive)) {
          fx.mesh.position.set(tgt.x, tgt.y + 10.5, tgt.z);
          fx.mesh.rotation.y += dt * 4.2;
          if (fx.age < fx.life * 0.72) {
            // Levitate smoothly up to +11m above ground while spinning!
            const gy = this.sampleHeight(tgt.x, tgt.z);
            const targetH = gy + 11.0;
            tgt.vy = Math.max(6.0, (targetH - tgt.y) * 3.2);
            tgt.vx *= Math.exp(-3.0 * dt);
            tgt.vz *= Math.exp(-3.0 * dt);
            tgt.yaw += dt * 3.8;
            if (tgt.flipRoll !== undefined) tgt.flipRoll += dt * 4.0;
          } else if (!fx.slammed) {
            fx.slammed = true;
            tgt.vy = -34.0;
            this.spawnExplosion(tgt.x, this.sampleHeight(tgt.x, tgt.z) + 0.8, tgt.z, 1.45, false, 0x39ff88);
            if (fx.targetRef === "player") {
              this.damagePlayer(46 * fx.dmgMult, tgt.x, tgt.z, { extraKnockback: 1.5 });
            } else {
              this._applyDamageToEnemy(tgt, 58 * fx.dmgMult, tgt.x, tgt.z, fx.owner, "special", true, { flipTarget: true });
            }
          }
        }
      } else if (fx.kind === "hazard_pool") {
        fx.tickCd -= dt;
        fx.mesh.material.opacity = (fx.poolType === "oil" ? 0.72 : 0.45) * Math.min(1, (fx.life - fx.age) * 0.8);
        if (fx.tickCd <= 0) {
          fx.tickCd = 0.25;
          const affectCar = (ref, obj) => {
            if (Math.hypot(obj.x - fx.x, obj.z - fx.z) >= fx.radius) return;
            if (fx.poolType === "oil") {
              // Oil Slick: spin out rival uncontrollably!
              obj.yaw += (Math.random() < 0.5 ? -1 : 1) * 1.15;
              if (ref !== "player") obj.slowTimer = Math.max(obj.slowTimer || 0, 1.4);
            } else {
              // Smog / Fire hazard: burn & slow!
              if (ref === "player") this.damagePlayer(5 * fx.dmgMult, fx.x, fx.z, { ignite: true });
              else this._applyDamageToEnemy(obj, 7 * fx.dmgMult, fx.x, fx.z, fx.owner, "hazard", false, { ignite: true, slowTarget: true });
            }
          };
          for (const e of this.enemies) {
            if (!e.alive || e === fx.owner) continue;
            affectCar(e, e);
          }
          if (fx.owner !== "player" && this.player.deadTimer <= 0) affectCar("player", pc);
        }
      } else if (fx.kind === "halo_decoy") {
        // Interceptor Halo Decoy: glowing flare orbiting above car that diverts incoming homing missiles!
        const src = fx.owner === "player" ? pc : fx.car;
        const ang = fx.age * 7.5;
        fx.x = src.x + Math.cos(ang) * 4.2;
        fx.y = src.y + 4.4 + Math.sin(fx.age * 5) * 0.4;
        fx.z = src.z + Math.sin(ang) * 4.2;
        fx.mesh.position.set(fx.x, fx.y, fx.z);
        for (const p of this.projectiles) {
          if (p.weapon.homing && p.owner !== fx.owner && p.target === fx.owner) {
            p.target = fx; // Divert incoming homing missile into the glowing flare!
          }
        }
      }

      if (done) {
        if (fx.mesh) {
          this.combatGroup.remove(fx.mesh);
          if (!fx.sharedAsset) fx.mesh.traverse?.((o) => {
            if (o.geometry) o.geometry.dispose();
            if (o.material && o.material !== this.matTracer) o.material.dispose();
          });
        }
        this.activeSpecialFX.splice(i, 1);
      }
    }

    for (let i = this.flipbooks.length - 1; i >= 0; i--) {
      const f = this.flipbooks[i];
      f.age += dt;
      if (f.age >= f.life) {
        this.combatGroup.remove(f.sprite);
        f.sprite.material.dispose();
        this.flipbooks.splice(i, 1);
        continue;
      }
      const n = f.bank.frames.length;
      const fi = Math.min(n - 1, Math.floor(f.age * f.fps));
      if (f.sprite.material.map !== f.bank.frames[fi]) f.sprite.material.map = f.bank.frames[fi];
      f.sprite.position.x += f.vx * dt;
      f.sprite.position.y += f.vy * dt;
      f.sprite.position.z += f.vz * dt;
      const growMult = 1 + f.grow * f.age;
      f.sprite.scale.set(f.baseW * growMult, f.baseH * growMult, 1);
      if (f.fadeOut) {
        const t = f.age / f.life;
        f.sprite.material.opacity = f.maxOpacity * (t > 0.65 ? (1 - (t - 0.65) / 0.35) : 1.0);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      if (pt.age >= pt.life) {
        this.combatGroup.remove(pt.sprite);
        pt.sprite.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const t = pt.age / pt.life;
      pt.sprite.position.x += pt.vx * dt;
      pt.sprite.position.y += pt.vy * dt;
      pt.sprite.position.z += pt.vz * dt;
      const sc = Math.max(0.05, pt.size + pt.grow * pt.age);
      pt.sprite.scale.set(sc, sc, 1);
      pt.sprite.material.opacity = pt.maxOpacity * (1 - t);
    }

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.combatGroup.remove(d.mesh);
        this.debris.splice(i, 1);
        continue;
      }
      d.vy -= 24.0 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.y += d.ry * dt;
      d.mesh.rotation.z += d.rz * dt;
      const gy = this.sampleHeight(d.mesh.position.x, d.mesh.position.z);
      if (d.mesh.position.y < gy + 0.1) {
        d.mesh.position.y = gy + 0.1;
        d.vy = Math.abs(d.vy) * 0.38;
        d.vx *= 0.65;
        d.vz *= 0.65;
      }
      if (d.flaming) {
        d.smokeCd -= dt;
        if (d.smokeCd <= 0) {
          d.smokeCd = 0.09;
          this.spawnFlipbook("smoke_puff", d.mesh.position.x, d.mesh.position.y, d.mesh.position.z, 0.38, {
            color: 0x4a3d33, opacity: 0.55, fps: 18,
          });
        }
      }
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      if (sw.age >= sw.life) {
        this.combatGroup.remove(sw.mesh);
        sw.mesh.material.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const t = sw.age / sw.life;
      const sc = 1 + (sw.maxScale - 1) * (1 - (1 - t) * (1 - t));
      sw.mesh.scale.set(sc, 1, sc);
      sw.mesh.material.opacity = 0.85 * (1 - t);
    }
  }

  // -------------------------------------------------------------------------
  // 9. Modern HD Tactical Vector Radar (2x HiDPI, Live Route 40 Roads, Crater
  //    Contours, Building Footprints, Rotating Compass, Sweep & Directional Icons)
  // -------------------------------------------------------------------------
  drawRadar(canvas) {
    const meta = this.getArenaMeta();
    if (!canvas || !meta) return;
    const ctx = canvas.getContext("2d");
    const S = canvas.width; // 368px (2x HiDPI rendered at 184x184px)
    const half = S * 0.5;
    const outerR = half - 4;
    const mapR = outerR - 18; // leave crisp ring for degree ticks & N/E/S/W compass!
    const pc = this.getPlayerCar();
    const now = performance.now() * 0.001;
    const isPS1 = this.getRenderMode && this.getRenderMode() === "ps1";

    ctx.clearRect(0, 0, S, S);
    ctx.save();

    // 1) Deep tactical radial backdrop clipped to outer circle
    ctx.beginPath();
    ctx.arc(half, half, outerR, 0, Math.PI * 2);
    ctx.clip();

    const bgGrad = ctx.createRadialGradient(half, half, 12, half, half, outerR);
    if (isPS1) {
      bgGrad.addColorStop(0.0, "#0b2416");
      bgGrad.addColorStop(0.75, "#06150d");
      bgGrad.addColorStop(1.0, "#030b06");
    } else {
      bgGrad.addColorStop(0.0, "#102830");
      bgGrad.addColorStop(0.65, "#09181f");
      bgGrad.addColorStop(1.0, "#050c12");
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, S, S);

    const range = 250.0;
    const scale = mapR / range;
    const sinY = Math.sin(pc.yaw);
    const cosY = Math.cos(pc.yaw);

    const worldToRadar = (wx, wz) => {
      const dx = wx - pc.x;
      const dz = wz - pc.z;
      const fwd = dx * sinY + dz * cosY;
      const right = -(dx * cosY - dz * sinY);
      return [half + right * scale, half - fwd * scale];
    };

    // Clip map geometry cleanly inside inner tactical map disc (leaving compass ring clear)
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, mapR, 0, Math.PI * 2);
    ctx.clip();

    // 2) Live Rotating Meteor Crater Topographic Contours
    const [crX, crY] = worldToRadar(124, -48);
    ctx.fillStyle = isPS1 ? "rgba(65, 195, 110, 0.07)" : "rgba(255, 148, 66, 0.07)";
    ctx.beginPath();
    ctx.arc(crX, crY, 84 * scale, 0, Math.PI * 2);
    ctx.fill();
    for (const [radM, alpha] of [[84, 0.34], [58, 0.22], [30, 0.16]]) {
      ctx.strokeStyle = isPS1 ? `rgba(80, 230, 130, ${alpha})` : `rgba(255, 166, 84, ${alpha})`;
      ctx.lineWidth = radM === 84 ? 2.2 : 1.4;
      ctx.beginPath();
      ctx.arc(crX, crY, radM * scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3) Live Rotating Native ROUTE66 Bezier Highway & Desert Trail Network!
    const roads = meta.minimap_roads || [];
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const rd of roads) {
      const pts = rd.pts;
      if (!pts || pts.length < 2) continue;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const [rx, ry] = worldToRadar(pts[i][0], pts[i][1]);
        if (i === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      if (rd.type === 0) {
        // Paved Route 40 highway: crisp warm road ribbon + subtle center stripe
        ctx.strokeStyle = isPS1 ? "rgba(110, 235, 150, 0.30)" : "rgba(222, 186, 136, 0.36)";
        ctx.lineWidth = 7.0;
        ctx.stroke();
        ctx.strokeStyle = isPS1 ? "rgba(160, 255, 180, 0.22)" : "rgba(255, 224, 155, 0.28)";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else {
        // Desert dirt trails
        ctx.strokeStyle = isPS1 ? "rgba(80, 195, 120, 0.22)" : "rgba(182, 146, 108, 0.26)";
        ctx.lineWidth = 4.2;
        ctx.stroke();
      }
    }

    // 4) Major Building Silhouettes (Observatory, Drive-In, Service Stations, Donut Shops, Platforms)
    ctx.fillStyle = isPS1 ? "rgba(110, 230, 150, 0.16)" : "rgba(155, 200, 220, 0.18)";
    ctx.strokeStyle = isPS1 ? "rgba(130, 255, 170, 0.30)" : "rgba(180, 225, 240, 0.32)";
    ctx.lineWidth = 1.2;
    for (const b of meta.minimap_buildings || []) {
      const corners = [
        [-b.hx, -b.hz],
        [ b.hx, -b.hz],
        [ b.hx,  b.hz],
        [-b.hx,  b.hz],
      ];
      ctx.beginPath();
      for (let k = 0; k < 4; k++) {
        const lx = corners[k][0];
        const lz = corners[k][1];
        const wx = b.cx + lx * b.m00 + lz * b.m02;
        const wz = b.cz + lx * b.m20 + lz * b.m22;
        const [bx, by] = worldToRadar(wx, wz);
        if (k === 0) ctx.moveTo(bx, by);
        else ctx.lineTo(bx, by);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 5) Crisp Range Rings & Hairline Crosshairs
    const gridCol = isPS1 ? "rgba(75, 230, 125, 0.18)" : "rgba(110, 215, 230, 0.15)";
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1.2;
    for (const frac of [0.33, 0.66]) {
      ctx.beginPath();
      ctx.arc(half, half, mapR * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(half, half - mapR); ctx.lineTo(half, half + mapR);
    ctx.moveTo(half - mapR, half); ctx.lineTo(half + mapR, half);
    ctx.stroke();

    // 6) Smooth Tactical Radar Sweep Wedge + Player Forward FOV Beam
    const sweepAng = (now * 1.45) % (Math.PI * 2) - Math.PI * 0.5;
    for (let s = 0; s < 5; s++) {
      const a0 = sweepAng - (s + 1) * 0.10;
      const a1 = sweepAng - s * 0.10;
      ctx.fillStyle = isPS1
        ? `rgba(60, 255, 130, ${(0.09 * (5 - s)) / 5})`
        : `rgba(56, 226, 255, ${(0.08 * (5 - s)) / 5})`;
      ctx.beginPath();
      ctx.moveTo(half, half);
      ctx.arc(half, half, mapR, a0, a1);
      ctx.closePath();
      ctx.fill();
    }
    // Subtle forward FOV cone
    const fovGrad = ctx.createRadialGradient(half, half, 4, half, half, mapR * 0.72);
    fovGrad.addColorStop(0.0, "rgba(255, 240, 200, 0.16)");
    fovGrad.addColorStop(1.0, "rgba(255, 240, 200, 0.0)");
    ctx.fillStyle = fovGrad;
    ctx.beginPath();
    ctx.moveTo(half, half);
    ctx.arc(half, half, mapR * 0.72, -Math.PI * 0.5 - 0.44, -Math.PI * 0.5 + 0.44);
    ctx.closePath();
    ctx.fill();

    // 7) Authentic Portals (Mine Tunnels & Observatory Garage Bays)
    for (const pt of this.portals) {
      const [px, py] = worldToRadar(pt.x, pt.z);
      if (Math.hypot(px - half, py - half) > mapR + 4) continue;
      ctx.fillStyle = "#05090d";
      ctx.strokeStyle = pt.kind === "garage" ? "#ffd166" : "#38e2ff";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(px, py, 6.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 8) Service Station Repair Bays (Crisp Emerald Medical/Repair Cross — hidden when destroyed!)
    for (const st of this.serviceStations) {
      if (this._isServiceStationDestroyed(st)) continue;
      const [sx, sy] = worldToRadar(st.x, st.z);
      if (Math.hypot(sx - half, sy - half) > mapR + 4) continue;
      ctx.fillStyle = "rgba(10, 32, 22, 0.85)";
      ctx.strokeStyle = "#39ff88";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(sx, sy, 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#eafff2";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(sx - 4, sy); ctx.lineTo(sx + 4, sy);
      ctx.moveTo(sx, sy - 4); ctx.lineTo(sx, sy + 4);
      ctx.stroke();
    }

    const pulse = 0.5 + 0.5 * Math.sin(now * 6.0);

    // 9b) Active Quest Mode Objectives (4x Q_GasCan gold diamonds & 6x Q_Bomb red-orange diamonds, clamped to radar rim!)
    if (this.quest.active) {
      for (const q of this.quest.items) {
        if (q.collected) continue;
        let [qx, qy] = worldToRadar(q.x, q.z);
        const distR = Math.hypot(qx - half, qy - half);
        if (distR > mapR - 10) {
          qx = half + ((qx - half) / distR) * (mapR - 10);
          qy = half + ((qy - half) / distR) * (mapR - 10);
        }
        const col = q.kind === "gas" ? "#ffd369" : "#ff4757";
        const r = 6.2 + pulse * 2.0;
        ctx.save();
        ctx.shadowColor = col;
        ctx.shadowBlur = 9;
        ctx.fillStyle = col;
        ctx.strokeStyle = "#180a02";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(qx, qy - r);
        ctx.lineTo(qx + r * 0.8, qy);
        ctx.lineTo(qx, qy + r);
        ctx.lineTo(qx - r * 0.8, qy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 9) Authentic ROUTE66.EXP Crates, Open 3D Weapons & Powerups
    for (const cr of this.crates) {
      if (cr.state === "respawning") continue;
      let [px, py] = worldToRadar(cr.x, cr.z);
      const distR = Math.hypot(px - half, py - half);

      if (cr.kind === "green_special") {
        // Rare Green 'U.S. ARMY' Special Crate: glowing emerald 4-point star (clamped to inner rim!)
        if (distR > mapR - 10) {
          px = half + ((px - half) / distR) * (mapR - 10);
          py = half + ((py - half) / distR) * (mapR - 10);
        }
        const r = 7.2 + pulse * 2.2;
        ctx.save();
        ctx.shadowColor = "#39ff88";
        ctx.shadowBlur = 10;
        ctx.fillStyle = "#39ff88";
        ctx.strokeStyle = "#062111";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(px, py - r);
        ctx.lineTo(px + r * 0.72, py);
        ctx.lineTo(px, py + r);
        ctx.lineTo(px - r * 0.72, py);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else if (distR <= mapR - 4) {
        if (cr.kind === "brown_crate") {
          ctx.fillStyle = cr.state === "open" ? "#ffe066" : "#f5b041";
          ctx.strokeStyle = "#181007";
          ctx.lineWidth = 1.5;
          ctx.fillRect(px - 4.0, py - 4.0, 8.0, 8.0);
          ctx.strokeRect(px - 4.0, py - 4.0, 8.0, 8.0);
        } else if (cr.kind === "wep_pickup") {
          ctx.fillStyle = "#ff8c2b";
          ctx.strokeStyle = "#1a0e05";
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(px, py - 4.8); ctx.lineTo(px + 4.8, py); ctx.lineTo(px, py + 4.8); ctx.lineTo(px - 4.8, py);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (cr.kind === "wrench") {
          ctx.strokeStyle = "#39ff88";
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(px - 3.6, py); ctx.lineTo(px + 3.6, py);
          ctx.moveTo(px, py - 3.6); ctx.lineTo(px, py + 3.6);
          ctx.stroke();
        } else {
          ctx.fillStyle =
            cr.kind === "double" ? "#38e2ff" :
            cr.kind === "jammer" ? "#ffd32a" :
            cr.kind === "hover"  ? "#a882ff" :
            "#51ff9a";
          ctx.beginPath();
          ctx.arc(px, py, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 10) Free-for-All Rivals: Crisp Directional Chevrons + Animated Gold Target-Lock Ring!
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.jammerTimer > 0 && Math.floor(now * 6) % 2 === 0) continue;
      let [ex, ey] = worldToRadar(e.x, e.z);
      const distR = Math.hypot(ex - half, ey - half);
      const clamped = distR > mapR - 11;
      if (clamped) {
        ex = half + ((ex - half) / distR) * (mapR - 11);
        ey = half + ((ey - half) / distR) * (mapR - 11);
      }
      const isLocked = e === this.lockedEnemy;
      const col = isLocked ? "#ffe066" : e.wreckedTimer > 0 ? "#ff9f43" : "#ff4757";
      // Rival relative heading angle on radar (0 = up)
      const relAng = clamped ? Math.atan2(ex - half, -(ey - half)) : -(e.yaw - pc.yaw);

      ctx.save();
      ctx.translate(ex, ey);
      if (isLocked) {
        ctx.strokeStyle = `rgba(255, 224, 102, ${0.65 + pulse * 0.35})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, 11.5 + pulse * 2.0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.rotate(relAng);
      ctx.shadowColor = col;
      ctx.shadowBlur = isLocked ? 12 : 7;
      ctx.fillStyle = col;
      ctx.strokeStyle = "#180608";
      ctx.lineWidth = 1.8;
      const sz = isLocked ? 9.5 : 8.0;
      ctx.beginPath();
      ctx.moveTo(0, -sz);
      ctx.lineTo(sz * 0.72, sz * 0.78);
      ctx.lineTo(0, sz * 0.32);
      ctx.lineTo(-sz * 0.72, sz * 0.78);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 10b) Active ROUTE66 Stage Hazards on Radar (Giant Alien Ant, Rolling Giant Donuts & Chasing Police Cruisers!)
    if (this.events) {
      const ant = this.events.giantAnt;
      if (ant && ant.alive) {
        let [ax, ay] = worldToRadar(ant.x, ant.z);
        const dr = Math.hypot(ax - half, ay - half);
        if (dr > mapR - 10) {
          ax = half + ((ax - half) / dr) * (mapR - 10);
          ay = half + ((ay - half) / dr) * (mapR - 10);
        }
        ctx.save();
        ctx.shadowColor = "#39ff66";
        ctx.shadowBlur = 12;
        ctx.fillStyle = "#39ff66";
        ctx.strokeStyle = "#04200c";
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(ax, ay, 7.5 + pulse * 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      for (const rd of this.events.rollingDonuts || []) {
        const [dx, dy] = worldToRadar(rd.x, rd.z);
        if (Math.hypot(dx - half, dy - half) <= mapR - 4) {
          ctx.strokeStyle = "#ffbe55";
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.arc(dx, dy, 6.2, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      for (const pol of this.events.policeUnits || []) {
        if (pol.state !== "chasing") continue;
        let [px, py] = worldToRadar(pol.x, pol.z);
        const dr = Math.hypot(px - half, py - half);
        if (dr > mapR - 10) {
          px = half + ((px - half) / dr) * (mapR - 10);
          py = half + ((py - half) / dr) * (mapR - 10);
        }
        const strobe = Math.floor(now * 9.0) % 2 === 0;
        ctx.save();
        ctx.shadowColor = strobe ? "#38a3ff" : "#ff2e44";
        ctx.shadowBlur = 10;
        ctx.fillStyle = strobe ? "#38a3ff" : "#ff2e44";
        ctx.beginPath();
        ctx.arc(px, py, 5.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 11) Center Player Arrow (Crisp Luminous White-Gold Chevron)
    ctx.save();
    ctx.translate(half, half);
    ctx.shadowColor = "rgba(255, 220, 120, 0.85)";
    ctx.shadowBlur = 10;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#081218";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -12.5);
    ctx.lineTo(9.0, 9.5);
    ctx.lineTo(0, 4.5);
    ctx.lineTo(-9.0, 9.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore(); // end inner mapR clip

    // 12) Outer Tactical Ring, Degree Ticks & Rotating Cardinal Compass (N / E / S / W)
    ctx.strokeStyle = isPS1 ? "rgba(80, 230, 130, 0.45)" : "rgba(120, 215, 235, 0.42)";
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(half, half, mapR, 0, Math.PI * 2);
    ctx.stroke();

    // Fine compass tick marks every 15 deg rotating smoothly with yaw
    const headingRot = pc.yaw;
    for (let deg = 0; deg < 360; deg += 15) {
      const a = (deg * Math.PI) / 180 + headingRot - Math.PI * 0.5;
      const isMajor = deg % 90 === 0;
      if (isMajor) continue; // cardinal letter goes here!
      const isMed = deg % 45 === 0;
      const r0 = mapR + 2;
      const r1 = mapR + (isMed ? 9 : 5);
      ctx.strokeStyle = isMed
        ? (isPS1 ? "rgba(120, 255, 160, 0.55)" : "rgba(170, 225, 240, 0.55)")
        : "rgba(150, 200, 215, 0.28)";
      ctx.lineWidth = isMed ? 1.8 : 1.2;
      ctx.beginPath();
      ctx.moveTo(half + Math.cos(a) * r0, half + Math.sin(a) * r0);
      ctx.lineTo(half + Math.cos(a) * r1, half + Math.sin(a) * r1);
      ctx.stroke();
    }

    // Crisp rotating N / E / S / W cardinal letters
    ctx.font = "900 15px 'Segoe UI', system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const cardinals = [
      { lbl: "N", ang: Math.PI,          col: "#ff6b6b" }, // -Z is North (Observatory/Mine #1)
      { lbl: "E", ang: Math.PI * 1.5,    col: "#b8dbe6" }, // +X is East (Crater/Mine #2)
      { lbl: "S", ang: 0,                col: "#b8dbe6" }, // +Z is South (Mesa/Drive-In)
      { lbl: "W", ang: Math.PI * 0.5,    col: "#b8dbe6" }, // -X is West (Mine #3)
    ];
    for (const c of cardinals) {
      const a = c.ang + headingRot - Math.PI * 0.5;
      const tx = half + Math.cos(a) * (mapR + 10);
      const ty = half + Math.sin(a) * (mapR + 10);
      ctx.fillStyle = c.col;
      ctx.fillText(c.lbl, tx, ty);
    }

    ctx.restore();
  }
}
