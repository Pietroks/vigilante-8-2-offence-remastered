import * as THREE from "three";

// ---------------------------------------------------------------------------
// Vigilante 8: 2nd Offense — Authentic PS1 Combat, Mounted 3D Weapons,
// Destructible Crates, 3-Slot Hardpoints, 3D Projectiles & Flipbook VFX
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
    speed: 172,
    damage: 5.5,
    blast: 0,
    homing: false,
    gravity: 0,
    projKey: null,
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
    cooldown: 0.40,
    speed: 98,
    damage: 24,
    blast: 7.5,
    homing: false,
    gravity: 0,
    projKey: "rocket",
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
    cooldown: 0.62,
    speed: 84,
    damage: 28,
    blast: 8.5,
    homing: true,
    gravity: 0,
    projKey: "homing",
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
    cooldown: 0.78,
    speed: 118,
    damage: 36,
    blast: 10.0,
    homing: false,
    gravity: 15,
    projKey: "cannon",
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
    cooldown: 0.94,
    speed: 62,
    damage: 44,
    blast: 13.5,
    homing: false,
    gravity: 38,
    projKey: "mortar",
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
    cooldown: 0.55,
    speed: 0,
    damage: 40,
    blast: 10.0,
    homing: false,
    gravity: 0,
    projKey: "mine",
    icon: "/assets/combat/hud/icon_mines.png",
  },
};

export const CRATE_WEAPON_POOL = ["rockets", "homing", "cannon", "mortar", "mines"];
export const MAX_WEAPON_SLOTS = 3;

const AI_ROSTER_PREFERRED = [1, 7, 16, 13, 14, 6, 3, 17]; // Thunderbolt, El Guerrero, Goliath, Grubb, Stinger, Palomino, Samson, Wapiti

const FALLBACK_HARDPOINTS = {
  mg:      [0.0, 1.32,  1.25],
  rockets: [0.52, 1.82, 0.10],
  homing:  [0.0, 1.76, -1.05],
  cannon:  [0.0, 1.82,  0.25],
  mortar:  [0.0, 1.25, -1.55],
  mines:   [0.0, 0.72, -2.15],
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

const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();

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

    this.combatGroup = new THREE.Group();
    this.combatGroup.name = "arena_combat_group";
    this.arenaGroup.add(this.combatGroup);

    this.particleTex = createSoftParticleTexture();

    // Shared auxiliary geometries (MG tracer bolt, ground shockwave ring, crate wood splinters)
    this.geoTracer = new THREE.BoxGeometry(0.11, 0.11, 1.9);
    this.matTracer = new THREE.MeshBasicMaterial({ color: 0xfff2a6 });
    this.geoShockRing = new THREE.RingGeometry(0.65, 1.0, 28);
    this.geoShockRing.rotateX(-Math.PI / 2);
    this.geoPlank = new THREE.BoxGeometry(0.85, 0.14, 0.24);
    this.matPlank = new THREE.MeshStandardMaterial({ color: 0x6b5c3e, roughness: 0.85, metalness: 0.1 });
    this.matMetalDebris = new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.45, metalness: 0.75 });
    this.geoBeaconRing = new THREE.RingGeometry(1.1, 1.45, 24);
    this.geoBeaconRing.rotateX(-Math.PI / 2);

    // Pooled dynamic explosion point light
    this.blastLight = new THREE.PointLight(0xff8c2b, 0, 62);
    this.combatGroup.add(this.blastLight);
    this.blastLightDecay = 0;

    // Combat asset templates cache (loaded from /assets/combat/combat_manifest.json)
    this.combatManifest = null;
    this.assetsLoadedQuality = null;
    this.weaponTemplates = {};     // id -> Object3D
    this.projectileTemplates = {}; // key -> Object3D
    this.crateTemplates = {};      // wepId -> Object3D
    this.powerupTemplates = {};    // kind -> Object3D
    this.shieldTemplate = null;    // fx_shield Object3D
    this.vfxBanks = {};            // name -> { frames: Texture[], fps, additive, aspect, scale }

    // Authentic PS1 Player Combat State: starts ONLY with Machine Gun (∞) & 3 EMPTY weapon slots!
    this.player = {
      hp: 100,
      maxHp: 100,
      shield: 0,
      shieldMax: 45,
      kills: 0,
      score: 0,
      specialCharge: 100,
      activeSlot: -1,          // -1 = MG (permanent), 0..2 = 3 mounted secondary slots!
      slots: [null, null, null],
      mgMount: null,           // { node, barrelNode, muzzleLocal, recoil, basePos }
      shieldNode: null,        // 3D Forcefield Shield Dome attached to player car
      shieldFrames: [],
      vehicleRoot: null,
      hardpoints: FALLBACK_HARDPOINTS,
      fireCd: 0,
      deadTimer: 0,
      shake: 0,
      smokeCd: 0,
      flameCd: 0,
      hudDirty: true,
    };

    this.enemies = [];
    this.crates = [];       // Destructible 3D weapon crates & dropped floating 3D weapons & powerups
    this.projectiles = [];
    this.mines = [];
    this.flipbooks = [];    // Animated PS1 VFX flipbook sprites
    this.particles = [];    // Dust & soft trails
    this.debris = [];       // Flying 3D wood splinters & flaming metal chunks
    this.shockwaves = [];
    this.lockedEnemy = null;
    this.spawnSeq = 0;
    this.assetLoadPromise = null;
  }

  // -------------------------------------------------------------------------
  // 1. Preload Authentic PS1 / 4x HD Combat GLBs & Animated Flipbook Sheets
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

    for (const [wid, info] of Object.entries(cm.weapons)) {
      jobs.push(loadT(info[q]).then((scn) => { this.weaponTemplates[wid] = scn; }));
    }
    for (const [pid, info] of Object.entries(cm.projectiles)) {
      jobs.push(loadT(info[q]).then((scn) => { this.projectileTemplates[pid] = scn; }));
    }
    for (const [cid, info] of Object.entries(cm.crates)) {
      jobs.push(loadT(info[q]).then((scn) => { this.crateTemplates[cid] = scn; }));
    }
    for (const [puid, info] of Object.entries(cm.powerups)) {
      jobs.push(loadT(info[q]).then((scn) => { this.powerupTemplates[puid] = scn; }));
    }
    jobs.push(loadT(cm.fx.shield[q]).then((scn) => { this.shieldTemplate = scn; }));

    // Slice all 11 authentic PS1 VFX flipbooks into instant-swap frame Texture arrays!
    for (const [vname, vinfo] of Object.entries(cm.vfx)) {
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
    return hp ? { ...FALLBACK_HARDPOINTS, ...hp } : FALLBACK_HARDPOINTS;
  }

  // -------------------------------------------------------------------------
  // 2. Physical 3D Weapon Hardpoint Mounting & Recoil Rig (Player & AI!)
  // -------------------------------------------------------------------------
  _buildMountedWeaponNode(wepId, hardpoints) {
    const tmpl = this.weaponTemplates[wepId];
    if (!tmpl) return null;
    const clone = tmpl.clone(true);
    this.applyMaterials(clone, false);

    const mountRoot = new THREE.Group();
    mountRoot.name = `mounted_wep_${wepId}`;
    const hp = hardpoints[wepId] || FALLBACK_HARDPOINTS[wepId] || [0, 1.75, 0];
    // Slight +0.03m lift so turret base sits cleanly atop curved roof clearcoat with zero Z-clip
    mountRoot.position.set(hp[0], hp[1] + 0.03, hp[2]);

    const recoilPivot = new THREE.Group();
    recoilPivot.add(clone);
    mountRoot.add(recoilPivot);

    // Find separate recoiling barrel sub-node (Bruiser Cannon / Sky Hammer Mortar!) & muzzle marker
    let barrelNode = null;
    let muzzleMarker = null;
    clone.traverse((obj) => {
      if (obj.name === "barrel") barrelNode = obj;
      if (obj.name === "muzzle") muzzleMarker = obj;
    });

    let muzzleLocal;
    if (wepId === "homing") {
      // Interceptor's PS1 0x8001 socket is the rear thruster vent; launch forward out the nose!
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

    return {
      id: wepId,
      node: mountRoot,
      recoilPivot,
      animTarget,
      basePos,
      muzzleLocal,
      recoil: 0,
    };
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
    // Clean old mounts from previous vehicle root
    if (this.player.vehicleRoot) {
      if (this.player.mgMount?.node) this.player.vehicleRoot.remove(this.player.mgMount.node);
      if (this.player.shieldNode) this.player.vehicleRoot.remove(this.player.shieldNode);
      for (const s of this.player.slots) {
        if (s?.mount?.node) this.player.vehicleRoot.remove(s.mount.node);
      }
    }

    this.player.vehicleRoot = vehicleRoot;
    this.player.hardpoints = this.getVehicleHardpoints(vehIdx, variant, renderMode);

    if (!vehicleRoot || !this.combatManifest) return;

    // 1) Mount permanent Machine Gun turret on native 0x8016 hood socket!
    this.player.mgMount = this._buildMountedWeaponNode("mg", this.player.hardpoints);
    if (this.player.mgMount) {
      vehicleRoot.add(this.player.mgMount.node);
    }

    // 2) Re-mount any currently held secondary weapons (slots 0..2) onto this car's exact PS1 sockets!
    for (let i = 0; i < MAX_WEAPON_SLOTS; i++) {
      const slot = this.player.slots[i];
      if (slot) {
        slot.mount = this._buildMountedWeaponNode(slot.id, this.player.hardpoints);
        if (slot.mount) vehicleRoot.add(slot.mount.node);
      }
    }

    // 3) Attach 3D Animated Green Forcefield Shield Dome (visible whenever player.shield > 0)
    const sh = this._buildShieldDomeNode();
    this.player.shieldNode = sh.node;
    this.player.shieldFrames = sh.frames;
    if (sh.node) {
      sh.node.visible = this.player.shield > 0;
      vehicleRoot.add(sh.node);
    }
    this.player.hudDirty = true;
  }

  resetPlayerLoadout() {
    if (this.player.vehicleRoot) {
      for (const s of this.player.slots) {
        if (s?.mount?.node) this.player.vehicleRoot.remove(s.mount.node);
      }
    }
    this.player.hp = 100;
    this.player.maxHp = 100;
    this.player.shield = 0;
    this.player.specialCharge = 100;
    this.player.activeSlot = -1; // Always start with Machine Gun ONLY!
    this.player.slots = [null, null, null];
    this.player.fireCd = 0;
    this.player.deadTimer = 0;
    this.player.shake = 0;
    if (this.player.shieldNode) this.player.shieldNode.visible = false;
    this.player.hudDirty = true;
  }

  getActivePlayerWeapon() {
    if (this.player.activeSlot >= 0 && this.player.slots[this.player.activeSlot]) {
      return WEAPONS_DB[this.player.slots[this.player.activeSlot].id];
    }
    return WEAPONS_DB.mg;
  }

  selectSlot(slotIdx) {
    if (slotIdx === -1) {
      this.player.activeSlot = -1;
      this.player.hudDirty = true;
      return;
    }
    if (slotIdx >= 0 && slotIdx < MAX_WEAPON_SLOTS && this.player.slots[slotIdx]) {
      this.player.activeSlot = slotIdx;
      this.player.hudDirty = true;
    }
  }

  cycleWeapon(delta) {
    const order = [-1];
    for (let i = 0; i < MAX_WEAPON_SLOTS; i++) {
      if (this.player.slots[i]) order.push(i);
    }
    if (order.length <= 1) {
      this.player.activeSlot = -1;
      return;
    }
    const curPos = Math.max(0, order.indexOf(this.player.activeSlot));
    const nextPos = ((curPos + delta) % order.length + order.length) % order.length;
    this.player.activeSlot = order[nextPos];
    this.player.hudDirty = true;
  }

  equipWeaponOnPlayer(wepId) {
    const def = WEAPONS_DB[wepId];
    if (!def || def.unlimited) return false;

    // 1) Already carrying this weapon? Refill ammo up to maxAmmo!
    const existingIdx = this.player.slots.findIndex((s) => s && s.id === wepId);
    if (existingIdx >= 0) {
      const slot = this.player.slots[existingIdx];
      const before = slot.ammo;
      slot.ammo = Math.min(def.maxAmmo, slot.ammo + def.pickupAmmo);
      const gained = slot.ammo - before;
      this.player.activeSlot = existingIdx;
      this.player.hudDirty = true;
      this.onPopup(`${def.name} +${gained || def.pickupAmmo} AMMO`, def.color);
      return true;
    }

    // 2) Free slot available among the 3 PS1 hardpoint slots? Mount physical 3D weapon!
    let targetSlot = this.player.slots.findIndex((s) => s === null);
    let replacedName = null;
    if (targetSlot < 0) {
      // All 3 slots full: replace currently active secondary slot (or Slot 0 if on MG), just like PS1!
      targetSlot = this.player.activeSlot >= 0 ? this.player.activeSlot : 0;
      const old = this.player.slots[targetSlot];
      if (old) {
        replacedName = WEAPONS_DB[old.id].short;
        if (old.mount?.node && this.player.vehicleRoot) {
          this.player.vehicleRoot.remove(old.mount.node);
        }
      }
    }

    const mount = this._buildMountedWeaponNode(wepId, this.player.hardpoints);
    if (mount && this.player.vehicleRoot) {
      this.player.vehicleRoot.add(mount.node);
    }
    this.player.slots[targetSlot] = {
      id: wepId,
      ammo: def.pickupAmmo,
      maxAmmo: def.maxAmmo,
      mount,
    };
    this.player.activeSlot = targetSlot;
    this.player.hudDirty = true;

    // Celebratory sparks on hardpoint mount!
    const pc = this.getPlayerCar();
    this.spawnFlipbook("sparks", pc.x, pc.y + 1.9, pc.z, 0.55);

    this.onPopup(
      replacedName
        ? `MOUNTED ${def.name} (SLOT ${targetSlot + 1} • REPLACED ${replacedName})`
        : `MOUNTED ${def.name} (SLOT ${targetSlot + 1}/3)`,
      def.color
    );
    return true;
  }

  dropActiveWeapon() {
    const idx = this.player.activeSlot;
    if (idx < 0 || !this.player.slots[idx]) return;
    const old = this.player.slots[idx];
    const def = WEAPONS_DB[old.id];
    if (old.mount?.node && this.player.vehicleRoot) {
      this.player.vehicleRoot.remove(old.mount.node);
    }
    this.player.slots[idx] = null;
    this.player.activeSlot = -1;
    // Switch to another remaining slot if one exists? Stay on MG like PS1!
    this.player.hudDirty = true;
    const pc = this.getPlayerCar();
    this.spawnFlipbook("smoke_puff", pc.x, pc.y + 1.8, pc.z, 0.75);
    this.onPopup(`DROPPED ${def.name}`, "#a5b1c2");
  }

  _consumePlayerSlotAmmo(slotIdx) {
    const slot = this.player.slots[slotIdx];
    if (!slot) return;
    slot.ammo--;
    if (slot.ammo <= 0) {
      const def = WEAPONS_DB[slot.id];
      if (slot.mount?.node && this.player.vehicleRoot) {
        this.player.vehicleRoot.remove(slot.mount.node);
      }
      this.player.slots[slotIdx] = null;
      // Auto-select next available mounted weapon, or return to permanent Machine Gun!
      const nextOcc = this.player.slots.findIndex((s) => s !== null);
      this.player.activeSlot = nextOcc >= 0 ? nextOcc : -1;
      const pc = this.getPlayerCar();
      this.spawnFlipbook("sparks", pc.x, pc.y + 1.75, pc.z, 0.5);
      this.onPopup(`${def.name} EMPTY — DETACHED`, "#ff8c2b");
    }
    this.player.hudDirty = true;
  }

  // -------------------------------------------------------------------------
  // 3. Destructible 3D Weapon Crates & Powerups (from ROUTE66.EXP spawns!)
  // -------------------------------------------------------------------------
  clearCrates() {
    for (const cr of this.crates) {
      this.combatGroup.remove(cr.group);
    }
    this.crates = [];
  }

  spawnArenaCratesAndPickups(renderMode) {
    const meta = this.getArenaMeta();
    if (!meta || !this.combatManifest) return;
    this.clearCrates();

    const rawSpawns = meta.pickup_spawns || [];
    const selected = [];
    const minSpacing = 12.0;

    // 1) Guarantee 3 iconic Weapon Crates + 1 Wrench + 1 Shield right along Route 40 ahead of Spawn 0!
    const sp0 = meta.spawns?.[0] || { x: -97, z: -54, yaw: -1.149 };
    const fx = Math.sin(sp0.yaw);
    const fz = Math.cos(sp0.yaw);
    const rx = Math.cos(sp0.yaw);
    const rz = -Math.sin(sp0.yaw);

    const starterDefs = [
      { kind: "crate",  wepId: "rockets", dist: 22, side:  1.6 },
      { kind: "crate",  wepId: "cannon",  dist: 34, side: -2.4 },
      { kind: "crate",  wepId: "homing",  dist: 48, side:  2.2 },
      { kind: "shield", wepId: null,      dist: 28, side: -7.5 },
      { kind: "wrench", wepId: null,      dist: 42, side:  7.8 },
    ];
    for (const st of starterDefs) {
      const wx = sp0.x + fx * st.dist + rx * st.side;
      const wz = sp0.z + fz * st.dist + rz * st.side;
      selected.push({ kind: st.kind, wepId: st.wepId, x: wx, z: wz, yaw: sp0.yaw });
    }

    // 2) Add authentic ROUTE66.EXP map spawns (deduplicating tight clusters so the arena feels crisp!)
    let crateCounter = 0;
    for (const sp of rawSpawns) {
      const tooClose = selected.some((s) => Math.hypot(s.x - sp.x, s.z - sp.z) < minSpacing);
      if (tooClose) continue;
      if (sp.kind === "crate") {
        const wepId = CRATE_WEAPON_POOL[crateCounter % CRATE_WEAPON_POOL.length];
        crateCounter++;
        selected.push({ kind: "crate", wepId, x: sp.x, z: sp.z, yaw: sp.yaw || 0 });
      } else {
        selected.push({ kind: sp.kind, wepId: null, x: sp.x, z: sp.z, yaw: sp.yaw || 0 });
      }
    }

    // 3) Build 3D Crate / Medallion scene objects
    for (let i = 0; i < selected.length; i++) {
      const item = selected[i];
      const gy = this.sampleHeight(item.x, item.z);
      const group = new THREE.Group();
      group.position.set(item.x, gy, item.z);

      let crateMesh = null;
      let droppedWeaponMesh = null;
      let powerupMesh = null;
      let beaconColor = 0xff8c2b;

      if (item.kind === "crate") {
        const def = WEAPONS_DB[item.wepId];
        beaconColor = new THREE.Color(def.color).getHex();
        const tmpl = this.crateTemplates[item.wepId];
        if (tmpl) {
          crateMesh = tmpl.clone(true);
          crateMesh.rotation.y = item.yaw;
          group.add(crateMesh);
        }
        // Hidden spinning 3D weapon pod revealed when player shoots open the crate!
        const wTmpl = this.weaponTemplates[item.wepId];
        if (wTmpl) {
          droppedWeaponMesh = wTmpl.clone(true);
          droppedWeaponMesh.scale.setScalar(1.45);
          droppedWeaponMesh.position.y = 1.15;
          droppedWeaponMesh.visible = false;
          group.add(droppedWeaponMesh);
        }
      } else {
        beaconColor = item.kind === "wrench" ? 0x2ed573 : item.kind === "shield" ? 0x39ff88 : 0x27d3c6;
        const pTmpl = this.powerupTemplates[item.kind] || this.powerupTemplates.wrench;
        if (pTmpl) {
          powerupMesh = pTmpl.clone(true);
          powerupMesh.position.y = 1.35;
          group.add(powerupMesh);
        }
      }

      // Subtle glowing ground halo ring for crisp arena readability!
      const ringMat = new THREE.MeshBasicMaterial({
        color: beaconColor,
        transparent: true,
        opacity: item.kind === "crate" ? 0.32 : 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(this.geoBeaconRing, ringMat);
      ring.position.y = 0.14;
      group.add(ring);

      this.combatGroup.add(group);
      this.crates.push({
        id: i,
        kind: item.kind,         // "crate" | "wrench" | "shield" | "special"
        wepId: item.wepId,
        x: item.x,
        y: gy,
        z: item.z,
        group,
        crateMesh,
        droppedWeaponMesh,
        powerupMesh,
        ring,
        state: item.kind === "crate" ? "intact" : "pickup", // "intact" -> "open" (dropped 3D weapon) -> "respawning"
        hp: 10,
        respawn: 0,
        phase: i * 1.17,
      });
    }
  }

  smashCrateOpen(cr, instantCollector = null) {
    if (cr.state !== "intact") return;
    // Explode wooden crate into flying 3D splinters + PS1 sparks & dust puff!
    this.spawnWoodSplinters(cr.x, cr.y + 0.85, cr.z, 9);
    this.spawnFlipbook("sparks", cr.x, cr.y + 1.0, cr.z, 0.55);
    this.spawnFlipbook("smoke_puff", cr.x, cr.y + 0.9, cr.z, 0.85);

    if (cr.crateMesh) cr.crateMesh.visible = false;

    if (instantCollector === "player") {
      // Ramming straight through the crate grabs & mounts the weapon immediately!
      cr.state = "respawning";
      cr.respawn = 20.0;
      cr.group.visible = false;
      this.equipWeaponOnPlayer(cr.wepId);
      this.player.score += 150;
    } else if (instantCollector && instantCollector.alive) {
      // AI enemy rammed the crate and mounted the 3D weapon on ITS roof!
      cr.state = "respawning";
      cr.respawn = 20.0;
      cr.group.visible = false;
      this.equipWeaponOnEnemy(instantCollector, cr.wepId);
    } else {
      // Shot open from afar! Reveal the real spinning glowing 3D weapon model waiting to be driven over!
      cr.state = "open";
      if (cr.droppedWeaponMesh) cr.droppedWeaponMesh.visible = true;
      cr.ring.material.opacity = 0.72;
    }
  }

  collectCrateOrPowerupByPlayer(cr) {
    if (cr.state === "respawning") return;
    if (cr.state === "intact") {
      this.smashCrateOpen(cr, "player");
      return;
    }

    cr.state = "respawning";
    cr.respawn = cr.kind === "crate" ? 20.0 : 22.0;
    cr.group.visible = false;
    if (cr.droppedWeaponMesh) cr.droppedWeaponMesh.visible = false;

    if (cr.kind === "crate") {
      this.equipWeaponOnPlayer(cr.wepId);
    } else if (cr.kind === "wrench") {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 45);
      this.onPopup("REPAIR WRENCH +45 ARMOR", "#2ed573");
    } else if (cr.kind === "shield") {
      this.player.shield = this.player.shieldMax;
      if (this.player.shieldNode) this.player.shieldNode.visible = true;
      this.onPopup("FORCEFIELD SHIELD ACTIVE!", "#39ff88");
    } else if (cr.kind === "special") {
      this.player.specialCharge = 100;
      this.player.shield = Math.max(this.player.shield, 25);
      if (this.player.shieldNode) this.player.shieldNode.visible = true;
      this.onPopup("SPECIAL CHARGED + SHIELD!", "#27d3c6");
    }
    this.player.score += 150;
    this.player.hudDirty = true;
  }

  // -------------------------------------------------------------------------
  // 4. AI Enemy Spawning & Authentic 3D Weapon Mounting
  // -------------------------------------------------------------------------
  clearDynamicEntities() {
    for (const p of this.projectiles) this.combatGroup.remove(p.mesh);
    for (const m of this.mines) this.combatGroup.remove(m.mesh);
    for (const f of this.flipbooks) {
      this.combatGroup.remove(f.sprite);
      f.sprite.material.dispose();
    }
    for (const pt of this.particles) {
      this.combatGroup.remove(pt.sprite);
      pt.sprite.material.dispose();
    }
    for (const d of this.debris) this.combatGroup.remove(d.mesh);
    for (const sw of this.shockwaves) {
      this.combatGroup.remove(sw.mesh);
      sw.mesh.material.dispose();
    }
    this.projectiles = [];
    this.mines = [];
    this.flipbooks = [];
    this.particles = [];
    this.debris = [];
    this.shockwaves = [];
  }

  clearEnemies() {
    for (const e of this.enemies) {
      this.combatGroup.remove(e.root);
    }
    this.enemies = [];
    this.lockedEnemy = null;
  }

  equipWeaponOnEnemy(e, wepId) {
    if (!e || !e.alive || wepId === "mines") return;
    const def = WEAPONS_DB[wepId];
    if (!def) return;
    const existing = e.slots.find((s) => s && s.id === wepId);
    if (existing) {
      existing.ammo = Math.min(def.maxAmmo, existing.ammo + def.pickupAmmo);
      return;
    }
    const idx = e.slots.findIndex((s) => s === null);
    const slotIdx = idx >= 0 ? idx : 0;
    if (e.slots[slotIdx]?.mount?.node) {
      e.pivot.remove(e.slots[slotIdx].mount.node);
    }
    const mount = this._buildMountedWeaponNode(wepId, e.hardpoints);
    if (mount) e.pivot.add(mount.node);
    e.slots[slotIdx] = { id: wepId, ammo: def.pickupAmmo, mount };
  }

  async ensureEnemiesSpawned(renderMode) {
    const mySeq = ++this.spawnSeq;
    const meta = this.getArenaMeta();
    const manifest = this.getManifest();
    if (!meta || !manifest) return;

    await this.ensureAssetsLoaded(renderMode);
    if (mySeq !== this.spawnSeq) return;

    this.clearEnemies();
    this.clearDynamicEntities();
    this.spawnArenaCratesAndPickups(renderMode);

    const playerIdx = this.getPlayerVehicleIndex();
    const chosen = AI_ROSTER_PREFERRED.filter((i) => i !== playerIdx).slice(0, 3);
    const spawns = meta.spawns || [];

    const created = await Promise.all(
      chosen.map(async (vehIdx, slot) => {
        const veh = manifest.vehicles[vehIdx];
        const variant = veh.variants.upgraded ? "upgraded" : "stock";
        const q = renderMode === "ps1" ? "ps1" : "hd";
        const varMeta = veh.variants[variant][q];
        const gltfScene = await this.loadGlbClone(`/${varMeta.file}`);
        if (mySeq !== this.spawnSeq) return null;

        const { wheelNodes, frontWheelNodes, animGroups } = this.prepareVehicleRoot(gltfScene);
        const root = new THREE.Group();
        root.name = `enemy_${veh.slug}_${slot}`;
        const pivot = new THREE.Group();
        pivot.add(gltfScene);
        root.add(pivot);

        const hardpoints = this.getVehicleHardpoints(vehIdx, variant, renderMode);
        // Every AI starts with ONLY permanent Machine Gun mounted on its hood (just like PS1!)
        const mgMount = this._buildMountedWeaponNode("mg", hardpoints);
        if (mgMount) pivot.add(mgMount.node);

        const shadow = this.createContactShadow();
        shadow.scale.set(4.0, 5.2, 1);
        shadow.position.y = 0.08;
        shadow.visible = renderMode !== "ps1";
        root.add(shadow);

        const sp = spawns[(slot + 1) % Math.max(spawns.length, 1)] || { x: -150 + slot * 95, z: -40 + slot * 40, yaw: 0 };
        const gy = this.sampleHeight(sp.x, sp.z);

        return {
          slot,
          vehIdx,
          name: veh.name,
          driver: veh.driver,
          rawStats: veh.raw_stats,
          root,
          pivot,
          shadow,
          hardpoints,
          mgMount,
          slots: [null, null, null],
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
          hp: 100,
          maxHp: 100,
          alive: true,
          respawnTimer: 0,
          fireCd: 1.4 + slot * 0.5,
          aiTimer: 0,
          strafeSign: slot % 2 === 0 ? 1 : -1,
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
    e.root.rotation.set(e.pitch, e.yaw, e.roll);
  }

  // -------------------------------------------------------------------------
  // 5. Authentic PS1 Animated Flipbook VFX, Explosions, Fire, Smoke & Splinters
  // -------------------------------------------------------------------------
  spawnFlipbook(bankName, x, y, z, scaleMult = 1.0, opts = {}) {
    const bank = this.vfxBanks[bankName];
    if (!bank || !bank.frames.length) return null;

    if (this.flipbooks.length > 140) {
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

  spawnWoodSplinters(x, y, z, count = 8, isMetal = false) {
    const mat = isMetal ? this.matMetalDebris : this.matPlank;
    for (let i = 0; i < count; i++) {
      if (this.debris.length > 60) {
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
        y: y + 0.35,
        z: pz,
        vx: -fx * speed * 0.12 + (Math.random() - 0.5) * 1.5,
        vy: 1.3 + Math.random() * 1.5,
        vz: -fz * speed * 0.12 + (Math.random() - 0.5) * 1.5,
        size: 1.1 + intensity * 0.65,
        grow: 3.1,
        life: 0.42 + Math.random() * 0.25,
        color: 0xc9a374,
        opacity: Math.min(0.42, 0.20 * intensity),
      });
    }
  }

  spawnExplosion(x, y, z, scale = 1.0, isBigKill = false) {
    const gy = this.sampleHeight(x, z);
    const cy = Math.max(y, gy + 0.6);

    // 1) Dynamic fiery PointLight flash
    this.blastLight.position.set(x, cy + 3.2, z);
    this.blastLight.intensity = Math.max(this.blastLight.intensity, 22 * scale);
    this.blastLightDecay = Math.max(this.blastLightDecay, 0.48);

    // 2) Iconic Vigilante 8 PS1 Mushroom Fireball (tex 118..123, 6 frames!)
    this.spawnFlipbook("explosion_big", x, cy + 2.8 * scale, z, scale * 0.88, {
      vy: 1.8 * scale,
      grow: 0.35,
      fps: isBigKill ? 10 : 13,
      fadeOut: false,
    });

    // 3) Secondary PS1 Concussion Burst / Fireball core (tex 109..117 & 58..67!)
    this.spawnFlipbook(isBigKill ? "explosion_burst" : "fireball", x + (Math.random() - 0.5) * 1.2, cy + 1.4 * scale, z + (Math.random() - 0.5) * 1.2, scale * 0.92, {
      vy: 1.2 * scale,
      fps: 17,
    });

    // 4) Authentic PS1 8-frame Shrapnel Spark Burst (tex 137..144)
    this.spawnFlipbook("sparks", x, cy + 1.5 * scale, z, scale * 1.15, {
      vy: 2.2,
      fps: 18,
    });

    // 5) Authentic PS1 10-frame Billowing Smoke Cloud (tex 126..135)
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

    // 6) Expanding Ground Shockwave Ring + PS1 Smoke Ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffaa33,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(this.geoShockRing, ringMat);
    ring.position.set(x, gy + 0.35, z);
    ring.scale.set(scale, 1, scale);
    this.combatGroup.add(ring);
    this.shockwaves.push({ mesh: ring, age: 0, life: 0.48, maxScale: 11.5 * scale });

    if (isBigKill) {
      this.spawnWoodSplinters(x, cy + 1.0, z, 10, true);
    }

    // Proximity camera shake
    const pc = this.getPlayerCar();
    const dist = Math.hypot(pc.x - x, pc.z - z);
    if (dist < 56) {
      this.player.shake = Math.min(1.5, this.player.shake + (1 - dist / 56) * 0.82 * scale);
    }
  }

  // -------------------------------------------------------------------------
  // 6. Firing Real Mounted Weapons, Recoil Animation & 3D Projectiles!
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

  firePlayerWeapon(isSpecial = false) {
    if (this.player.deadTimer > 0) return;
    const pc = this.getPlayerCar();

    if (isSpecial) {
      if (this.player.specialCharge < 100) return;
      this.player.specialCharge = 0;
      // Special: 3-Interceptor Homing Missile Fan Salvo!
      for (const spread of [-0.17, 0, 0.17]) {
        this.spawnProjectile("player", WEAPONS_DB.homing, pc.x + Math.sin(pc.yaw) * 1.4, pc.y + 2.05, pc.z + Math.cos(pc.yaw) * 1.4, pc.yaw + spread, pc.pitch, this.lockedEnemy, 1.2);
      }
      this.spawnFlipbook("muzzle_rocket", pc.x + Math.sin(pc.yaw) * 2.1, pc.y + 2.05, pc.z + Math.cos(pc.yaw) * 2.1, 1.15);
      this.player.shake = Math.min(1.0, this.player.shake + 0.30);
      this.onPopup("SPECIAL SALVO!", "#27d3c6");
      return;
    }

    if (this.player.fireCd > 0) return;

    const slotIdx = this.player.activeSlot;
    const slot = slotIdx >= 0 ? this.player.slots[slotIdx] : null;
    const wep = slot ? WEAPONS_DB[slot.id] : WEAPONS_DB.mg;
    const mount = slot ? slot.mount : this.player.mgMount;

    this.player.fireCd = wep.cooldown;

    // Trigger authentic physical recoil kick on the mounted 3D weapon!
    if (mount) {
      mount.recoil = 1.0;
    }

    const muzzle = this._getMountMuzzleWorld(mount, pc);

    if (wep.id === "mines") {
      const fx = Math.sin(pc.yaw);
      const fz = Math.cos(pc.yaw);
      const mx = muzzle.x - fx * 0.9;
      const mz = muzzle.z - fz * 0.9;
      this.spawnMine("player", mx, mz, wep);
      this.spawnFlipbook("smoke_puff", muzzle.x, muzzle.y + 0.1, muzzle.z, 0.55);
      this._consumePlayerSlotAmmo(slotIdx);
      return;
    }

    if (wep.id === "mg") {
      // Fire from real hood-mounted triple-barrel MG turret + authentic PS1 star muzzle flash!
      this.spawnProjectile("player", wep, muzzle.x, muzzle.y, muzzle.z, pc.yaw + (Math.random() - 0.5) * 0.022, pc.pitch, null);
      this.spawnFlipbook("muzzle_mg", muzzle.x, muzzle.y, muzzle.z, 0.72, { fps: 34 });
      return;
    }

    // Secondary 3D Projectile Weapons (Bull's Eye, Interceptor, Bruiser Cannon, Sky Hammer Mortar!)
    const target = wep.homing ? this.lockedEnemy : null;
    this.spawnProjectile("player", wep, muzzle.x, muzzle.y, muzzle.z, pc.yaw, pc.pitch, target);
    this.spawnFlipbook("muzzle_rocket", muzzle.x, muzzle.y, muzzle.z, wep.id === "cannon" ? 1.15 : 0.85, { fps: 24 });
    this.player.shake = Math.min(1.0, this.player.shake + (wep.id === "cannon" ? 0.24 : 0.15));
    this._consumePlayerSlotAmmo(slotIdx);
  }

  spawnMine(owner, x, z, weapon) {
    const gy = this.sampleHeight(x, z);
    let mesh;
    let blinkFrames = [];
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
      damage: weapon.damage,
      blast: weapon.blast,
    });
  }

  spawnProjectile(owner, weapon, x, y, z, yaw, pitch, target, dmgMult = 1.0) {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const sx = x + fx * 0.55;
    const sz = z + fz * 0.55;

    let mesh;
    if (weapon.projKey && this.projectileTemplates[weapon.projKey]) {
      mesh = this.projectileTemplates[weapon.projKey].clone(true);
      // Slight scale tune so flying missiles & mortar shells read heroically from chase camera!
      const sc = weapon.id === "cannon" ? 1.15 : weapon.id === "mortar" ? 1.25 : 0.78;
      mesh.scale.setScalar(sc);
    } else {
      mesh = new THREE.Mesh(this.geoTracer, this.matTracer);
    }

    let vy = -Math.sin(pitch) * weapon.speed;
    if (weapon.id === "mortar") vy += 25.0;
    else if (weapon.id === "cannon") vy += 4.8;

    const vx = fx * weapon.speed;
    const vz = fz * weapon.speed;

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
      life: weapon.id === "mg" ? 1.15 : 4.5,
      trailCd: 0,
    });
  }

  applySplashDamage(x, y, z, radius, maxDmg, owner, directTarget = null) {
    const pc = this.getPlayerCar();

    // Smash nearby Weapon Crates caught in blast radius!
    for (const cr of this.crates) {
      if (cr.state === "intact" && Math.hypot(cr.x - x, cr.z - z) < radius + 1.5) {
        this.smashCrateOpen(cr, null);
      }
    }

    // Player splash damage
    if (owner !== "player" && this.player.deadTimer <= 0) {
      const d = Math.hypot(pc.x - x, pc.z - z);
      if (d < radius + 2.4) {
        const falloff = Math.max(0.25, 1 - d / (radius + 2.4));
        this.damagePlayer(maxDmg * falloff, x, z);
      }
    }

    // Enemy splash damage + physics launch!
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (owner === e && e !== directTarget) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d < radius + e.radius) {
        const falloff = e === directTarget ? 1.0 : Math.max(0.25, 1 - d / (radius + e.radius));
        const dmg = maxDmg * falloff;
        e.hp -= dmg;
        const dx = e.x - x;
        const dz = e.z - z;
        const ln = Math.hypot(dx, dz) || 1;
        const push = (radius > 7.5 ? 19 : 11) * falloff;
        e.vx += (dx / ln) * push;
        e.vz += (dz / ln) * push;
        e.vy = Math.max(e.vy, (radius > 7.5 ? 8.0 : 3.8) * falloff);
        e.grounded = false;

        if (owner === "player") {
          this.player.score += Math.round(dmg * 10);
          this.player.specialCharge = Math.min(100, this.player.specialCharge + dmg * 0.65);
          if (dmg >= 28 && e.hp > 0) this.onPopup("WHAMMY!", "#ff8c2b");
        }
        if (e.hp <= 0) {
          this.killEnemy(e, owner === "player");
        }
      }
    }
  }

  damagePlayer(dmg, srcX, srcZ) {
    if (this.player.deadTimer > 0) return;
    if (this.player.shield > 0) {
      this.player.shield = Math.max(0, this.player.shield - dmg);
      if (this.player.shield <= 0 && this.player.shieldNode) {
        this.player.shieldNode.visible = false;
        this.onPopup("SHIELD DEPLETED", "#39ff88");
      }
      this.player.hudDirty = true;
      return;
    }
    this.player.hp = Math.max(0, this.player.hp - dmg);
    this.player.shake = Math.min(1.3, this.player.shake + 0.35);

    const pc = this.getPlayerCar();
    const dx = pc.x - srcX;
    const dz = pc.z - srcZ;
    const ln = Math.hypot(dx, dz) || 1;
    pc.vx = (pc.vx || 0) + (dx / ln) * Math.min(12, dmg * 0.35);
    pc.vz = (pc.vz || 0) + (dz / ln) * Math.min(12, dmg * 0.35);

    if (this.player.hp <= 0) {
      this.player.deadTimer = 3.2;
      this.spawnExplosion(pc.x, pc.y + 1.0, pc.z, 1.9, true);
      this.onPopup("TOTALED! RESPAWNING...", "#ff4757", true);
    }
  }

  killEnemy(e, byPlayer) {
    e.alive = false;
    e.hp = 0;
    e.respawnTimer = 8.0;
    e.root.visible = false;
    // Clear enemy's mounted secondary weapons so they respawn clean like PS1!
    for (let i = 0; i < MAX_WEAPON_SLOTS; i++) {
      if (e.slots[i]?.mount?.node) e.pivot.remove(e.slots[i].mount.node);
      e.slots[i] = null;
    }
    this.spawnExplosion(e.x, e.y + 1.2, e.z, 2.05, true);
    if (byPlayer) {
      this.player.kills++;
      this.player.score += 1000;
      this.player.specialCharge = 100;
      this.onPopup(`TOTALED! ${e.name.toUpperCase()} (+1000)`, "#ff4757", true);
    }
  }

  // -------------------------------------------------------------------------
  // 7. Per-Frame Update Loop
  // -------------------------------------------------------------------------
  _updateMountRecoil(mount, dt) {
    if (!mount || mount.recoil <= 0) return;
    mount.recoil = Math.max(0, mount.recoil - dt * 6.5);
    const k = mount.recoil;
    if (mount.id === "mortar") {
      // Sky Hammer mortar slams downward on launch then springs back!
      mount.animTarget.position.set(mount.basePos.x, mount.basePos.y - k * 0.24, mount.basePos.z);
    } else {
      const kickZ = mount.id === "cannon" ? 0.38 : mount.id === "mg" ? 0.14 : 0.24;
      mount.animTarget.position.set(mount.basePos.x, mount.basePos.y, mount.basePos.z - k * kickZ);
    }
  }

  update(dt, elapsed, isFiring, renderMode) {
    const meta = this.getArenaMeta();
    if (!meta) return;
    const pc = this.getPlayerCar();

    this.player.fireCd = Math.max(0, this.player.fireCd - dt);
    this.player.specialCharge = Math.min(100, this.player.specialCharge + dt * 3.2);
    this.player.shake = Math.max(0, this.player.shake - dt * 2.8);

    // Animate recoil springs on ALL mounted player weapons
    this._updateMountRecoil(this.player.mgMount, dt);
    for (const s of this.player.slots) {
      if (s?.mount) this._updateMountRecoil(s.mount, dt);
    }

    // Animate 3D Green Forcefield Shield Dome (6 PS1 frames tex 214..219!)
    if (this.player.shield > 0) {
      this.player.shield = Math.max(0, this.player.shield - dt * 1.4);
      if (this.player.shieldNode) {
        this.player.shieldNode.visible = this.player.shield > 0;
        this.player.shieldNode.rotation.y += dt * 2.2;
        if (this.player.shieldFrames.length > 0) {
          const fi = Math.floor(elapsed * 12) % this.player.shieldFrames.length;
          for (let i = 0; i < this.player.shieldFrames.length; i++) {
            if (this.player.shieldFrames[i]) this.player.shieldFrames[i].visible = i === fi;
          }
        }
      }
    }

    // Player burning smoke/fire when heavily damaged!
    if (this.player.deadTimer <= 0 && this.player.hp < 50) {
      this.player.smokeCd -= dt;
      if (this.player.smokeCd <= 0) {
        this.player.smokeCd = 0.18;
        this.spawnFlipbook("smoke_puff", pc.x, pc.y + 1.6, pc.z, 0.72, { vy: 2.6, color: 0x3a322c, opacity: 0.65 });
      }
      if (this.player.hp < 28) {
        this.player.flameCd -= dt;
        if (this.player.flameCd <= 0) {
          this.player.flameCd = 0.14;
          this.spawnFlipbook("flame_loop", pc.x + Math.sin(pc.yaw) * 1.0, pc.y + 1.55, pc.z + Math.cos(pc.yaw) * 1.0, 0.65, {
            vy: 1.5, color: 0xff7b1a, fps: 18,
          });
        }
      }
    }

    if (this.player.deadTimer > 0) {
      this.player.deadTimer -= dt;
      if (this.player.deadTimer <= 0) {
        this.resetPlayerLoadout();
        const sp = meta.spawns[0];
        if (sp) {
          pc.x = sp.x; pc.z = sp.z; pc.y = this.sampleHeight(sp.x, sp.z);
          pc.vx = 0; pc.vz = 0; pc.vy = 0; pc.speed = 0; pc.yaw = sp.yaw;
        }
        this.onPopup("BACK IN ACTION! (MG ONLY)", "#27d3c6");
      }
    } else if (isFiring) {
      this.firePlayerWeapon(false);
    }

    // 1) Update Target Lock-On (best enemy in forward cone within 165m)
    const fx = Math.sin(pc.yaw);
    const fz = Math.cos(pc.yaw);
    let bestE = null;
    let bestScore = Infinity;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.x - pc.x;
      const dz = e.z - pc.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 165 || dist < 1) continue;
      const dot = (dx * fx + dz * fz) / dist;
      if (dot > 0.55) {
        const sc = dist * (1.6 - dot);
        if (sc < bestScore) { bestScore = sc; bestE = e; }
      }
    }
    this.lockedEnemy = bestE;

    // 2) Update 3D Weapon Crates, Dropped 3D Weapons & Powerup Medallions
    for (const cr of this.crates) {
      if (cr.state === "respawning") {
        cr.respawn -= dt;
        if (cr.respawn <= 0) {
          cr.state = cr.kind === "crate" ? "intact" : "pickup";
          cr.hp = 10;
          cr.group.visible = true;
          if (cr.crateMesh) cr.crateMesh.visible = true;
          if (cr.droppedWeaponMesh) cr.droppedWeaponMesh.visible = false;
          if (cr.powerupMesh) cr.powerupMesh.visible = true;
          cr.ring.material.opacity = cr.kind === "crate" ? 0.32 : 0.55;
        }
        continue;
      }

      // Spin dropped 3D weapons & floating powerup medallions cleanly!
      if (cr.state === "open" && cr.droppedWeaponMesh) {
        cr.droppedWeaponMesh.rotation.y += dt * 2.6;
        cr.droppedWeaponMesh.position.y = 1.2 + Math.sin(elapsed * 3.8 + cr.phase) * 0.25;
      } else if (cr.powerupMesh) {
        cr.powerupMesh.rotation.y += dt * 2.4;
        cr.powerupMesh.position.y = 1.35 + Math.sin(elapsed * 3.4 + cr.phase) * 0.26;
      }
      cr.ring.scale.setScalar(0.95 + Math.sin(elapsed * 4.0 + cr.phase) * 0.08);

      // Player drives into crate (smashes & equips!) or drives over dropped 3D weapon / powerup!
      if (this.player.deadTimer <= 0) {
        const d = Math.hypot(pc.x - cr.x, pc.z - cr.z);
        if (d < 3.4) {
          this.collectCrateOrPowerupByPlayer(cr);
        }
      }
    }

    // 3) Update AI Combatants (hunt crates to mount 3D weapons, battle player!)
    this.updateEnemies(dt, elapsed, meta, renderMode);

    // 4) Car-to-Car Ramming Collisions
    this.resolveVehicleCollisions();

    // 5) Update 3D Projectiles & Blinking Roadkill Mines
    this.updateProjectiles(dt, meta);
    this.updateMines(dt);

    // 6) Update Animated PS1 Flipbooks, Wood/Metal Debris, Dust & Shockwaves
    this.updateVFX(dt);
  }

  updateEnemies(dt, elapsed, meta, renderMode) {
    const pc = this.getPlayerCar();
    const w = meta.world;

    for (const e of this.enemies) {
      e.shadow.visible = renderMode !== "ps1";
      this._updateMountRecoil(e.mgMount, dt);
      for (const s of e.slots) {
        if (s?.mount) this._updateMountRecoil(s.mount, dt);
      }

      if (!e.alive) {
        e.respawnTimer -= dt;
        if (e.respawnTimer <= 0) {
          const sp = meta.spawns[Math.floor(Math.random() * meta.spawns.length)] || { x: 0, z: 0, yaw: 0 };
          e.x = sp.x; e.z = sp.z; e.y = this.sampleHeight(e.x, e.z);
          e.vx = 0; e.vz = 0; e.vy = 0; e.speed = 0; e.yaw = sp.yaw || 0;
          e.hp = e.maxHp; e.alive = true; e.root.visible = true;
          this.syncEnemyTransform(e);
        }
        continue;
      }

      e.aiTimer -= dt;
      if (e.aiTimer <= 0) {
        e.aiTimer = 2.4 + Math.random() * 2.4;
        e.strafeSign = -e.strafeSign;
      }

      // AI Goal: 1) Wrench if critical HP, 2) Nearby Weapon Crate if unarmed, 3) Hunt Player!
      let tx = pc.x;
      let tz = pc.z;
      let seekingPickup = false;
      const ownedCount = e.slots.filter(Boolean).length;

      if (e.hp < 35) {
        let bestD = 180;
        for (const cr of this.crates) {
          if (cr.kind === "wrench" && cr.state !== "respawning") {
            const d = Math.hypot(cr.x - e.x, cr.z - e.z);
            if (d < bestD) { bestD = d; tx = cr.x; tz = cr.z; seekingPickup = true; }
          }
        }
      } else if (ownedCount === 0) {
        let bestD = 110;
        for (const cr of this.crates) {
          if (cr.kind === "crate" && cr.state !== "respawning") {
            const d = Math.hypot(cr.x - e.x, cr.z - e.z);
            if (d < bestD) { bestD = d; tx = cr.x; tz = cr.z; seekingPickup = true; }
          }
        }
      }

      const dxP = tx - e.x;
      const dzP = tz - e.z;
      const distP = Math.hypot(dxP, dzP) || 1;
      let desiredYaw = Math.atan2(dxP, dzP);
      if (!seekingPickup && distP < 34) {
        desiredYaw += e.strafeSign * 0.72;
      }

      let diff = desiredYaw - e.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      const targetSteer = Math.max(-1, Math.min(1, diff * 1.9));
      e.steer += (targetSteer - e.steer) * Math.min(1, dt * 7.0);

      const fx = Math.sin(e.yaw);
      const fz = Math.cos(e.yaw);
      const hF = this.sampleHeight(e.x + fx * 1.8, e.z + fz * 1.8);
      const hB = this.sampleHeight(e.x - fx * 1.8, e.z - fz * 1.8);
      const slopeSin = Math.max(-0.55, Math.min(0.55, (hF - hB) / 3.6));

      const fwdSpeed = e.vx * fx + e.vz * fz;
      const desiredSpd = distP > 24 ? 29 : 21;
      const driveAcc = fwdSpeed < desiredSpd ? 22.0 : 4.0;
      const dragAcc = 0.014 * fwdSpeed * Math.abs(fwdSpeed) + 0.45 * fwdSpeed;
      const slopeAcc = -24.0 * slopeSin;

      let newFwd = fwdSpeed + (driveAcc - dragAcc + slopeAcc) * dt;
      const rx = Math.cos(e.yaw);
      const rz = -Math.sin(e.yaw);
      const latSpeed = (e.vx * rx + e.vz * rz) * Math.exp(-5.2 * dt);

      e.yaw += e.steer * 1.78 * Math.min(Math.abs(newFwd) / 8.0, 1.0) * dt;
      const nfx = Math.sin(e.yaw);
      const nfz = Math.cos(e.yaw);
      const nrx = Math.cos(e.yaw);
      const nrz = -Math.sin(e.yaw);
      e.vx = nfx * newFwd + nrx * latSpeed;
      e.vz = nfz * newFwd + nrz * latSpeed;
      e.speed = newFwd;

      e.x += e.vx * dt;
      e.z += e.vz * dt;

      const pad = 22;
      if (e.x < w.min_x + pad) { e.x = w.min_x + pad; e.vx = Math.abs(e.vx) * 0.5; }
      if (e.x > w.max_x - pad) { e.x = w.max_x - pad; e.vx = -Math.abs(e.vx) * 0.5; }
      if (e.z < w.min_z + pad) { e.z = w.min_z + pad; e.vz = Math.abs(e.vz) * 0.5; }
      if (e.z > w.max_z - pad) { e.z = w.max_z - pad; e.vz = -Math.abs(e.vz) * 0.5; }

      for (const col of meta.colliders) {
        const cdx = e.x - col.x;
        const cdz = e.z - col.z;
        const minD = col.r + e.radius;
        const d2 = cdx * cdx + cdz * cdz;
        if (d2 < minD * minD && d2 > 1e-4) {
          const dist = Math.sqrt(d2);
          e.x = col.x + (cdx / dist) * minD;
          e.z = col.z + (cdz / dist) * minD;
          e.vx *= 0.45; e.vz *= 0.45;
          e.yaw += e.strafeSign * 0.9 * dt;
        }
      }

      // AI collects crates & wrenches it drives over (physically mounting 3D weapons onto its roof!)
      for (const cr of this.crates) {
        if (cr.state === "respawning") continue;
        if (Math.hypot(cr.x - e.x, cr.z - e.z) < 3.6) {
          if (cr.kind === "crate") {
            if (cr.state === "intact") this.smashCrateOpen(cr, e);
            else {
              cr.state = "respawning"; cr.respawn = 20.0; cr.group.visible = false;
              if (cr.droppedWeaponMesh) cr.droppedWeaponMesh.visible = false;
              this.equipWeaponOnEnemy(e, cr.wepId);
            }
          } else if (cr.kind === "wrench" && e.hp < e.maxHp) {
            cr.state = "respawning"; cr.respawn = 22.0; cr.group.visible = false;
            e.hp = Math.min(e.maxHp, e.hp + 45);
          }
        }
      }

      const gy = this.sampleHeight(e.x, e.z);
      const hL = this.sampleHeight(e.x + nrx * 1.3, e.z + nrz * 1.3);
      const hR = this.sampleHeight(e.x - nrx * 1.3, e.z - nrz * 1.3);
      e.vy -= 26.0 * dt;
      e.y += e.vy * dt;
      if (e.y <= gy) { e.y = gy; e.vy = 0; e.grounded = true; }
      e.pitch += (-Math.atan2(hF - hB, 3.6) - e.pitch) * Math.min(1, dt * 10);
      e.roll += (Math.atan2(hL - hR, 2.6) - e.roll) * Math.min(1, dt * 10);

      const wSpin = (e.speed * dt) / 0.52;
      for (const wn of e.wheelNodes) wn.rotation.x += wSpin;
      for (const fw of e.frontWheelNodes) fw.rotation.y = e.steer * 0.42;

      e.dustCd -= dt;
      if (e.grounded && Math.abs(e.speed) > 12 && e.dustCd <= 0) {
        e.dustCd = 0.14;
        this.spawnTireDust(e.x, e.y, e.z, e.yaw, e.speed, 0.7);
      }

      // Authentic PS1 burning car smoke & 14-frame flame plume when damaged!
      e.smokeCd -= dt;
      if (e.hp < 58 && e.smokeCd <= 0) {
        e.smokeCd = e.hp < 28 ? 0.12 : 0.22;
        this.spawnFlipbook("smoke_puff", e.x + nfx * 0.7, e.y + 1.55, e.z + nfz * 0.7, 0.78, {
          vy: 2.8, color: 0x38302a, opacity: 0.72,
        });
      }
      e.flameCd -= dt;
      if (e.hp < 32 && e.flameCd <= 0) {
        e.flameCd = 0.14;
        this.spawnFlipbook("flame_loop", e.x + nfx * 0.85, e.y + 1.65, e.z + nfz * 0.85, 0.72, {
          vy: 1.6, color: 0xff7b1a, fps: 18,
        });
      }

      // AI Combat Firing (uses its actual mounted 3D weapons & recoils!)
      e.fireCd -= dt;
      const distPlayer = Math.hypot(pc.x - e.x, pc.z - e.z);
      if (this.player.deadTimer <= 0 && e.fireCd <= 0 && distPlayer < 120) {
        const toPlayerYaw = Math.atan2(pc.x - e.x, pc.z - e.z);
        let aimErr = toPlayerYaw - e.yaw;
        while (aimErr > Math.PI) aimErr -= Math.PI * 2;
        while (aimErr < -Math.PI) aimErr += Math.PI * 2;
        if (Math.abs(aimErr) < 0.44) {
          const armedSlots = e.slots.filter((s) => s && s.ammo > 0);
          const pickSlot = armedSlots.length > 0 && distPlayer > 28 && Math.random() < 0.45 ? armedSlots[0] : null;
          const wep = pickSlot ? WEAPONS_DB[pickSlot.id] : WEAPONS_DB.mg;
          const mount = pickSlot ? pickSlot.mount : e.mgMount;
          if (mount) mount.recoil = 1.0;
          const muzzle = this._getMountMuzzleWorld(mount, e);

          this.spawnProjectile(e, wep, muzzle.x, muzzle.y, muzzle.z, toPlayerYaw + (Math.random() - 0.5) * 0.08, e.pitch, null, 0.55);
          this.spawnFlipbook(wep.id === "mg" ? "muzzle_mg" : "muzzle_rocket", muzzle.x, muzzle.y, muzzle.z, wep.id === "mg" ? 0.65 : 0.8);

          if (pickSlot) {
            pickSlot.ammo--;
            if (pickSlot.ammo <= 0) {
              if (pickSlot.mount?.node) e.pivot.remove(pickSlot.mount.node);
              const si = e.slots.indexOf(pickSlot);
              if (si >= 0) e.slots[si] = null;
            }
          }
          e.fireCd = pickSlot ? 2.2 : 0.44;
        }
      }

      this.syncEnemyTransform(e);
    }
  }

  resolveVehicleCollisions() {
    const pc = this.getPlayerCar();
    if (this.player.deadTimer <= 0) {
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const dx = e.x - pc.x;
        const dz = e.z - pc.z;
        const minD = 4.4;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD * minD && d2 > 1e-4) {
          const dist = Math.sqrt(d2);
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = (minD - dist) * 0.52;
          pc.x -= nx * overlap; pc.z -= nz * overlap;
          e.x += nx * overlap; e.z += nz * overlap;

          const relVx = (pc.vx || 0) - e.vx;
          const relVz = (pc.vz || 0) - e.vz;
          const impact = relVx * nx + relVz * nz;
          if (impact > 4.0) {
            const impulse = Math.min(24, impact * 0.75);
            e.vx += nx * impulse;
            e.vz += nz * impulse;
            pc.vx = (pc.vx || 0) - nx * impulse * 0.45;
            pc.vz = (pc.vz || 0) - nz * impulse * 0.45;
            const ramDmg = Math.round(impact * 0.75);
            if (ramDmg >= 6) {
              e.hp -= ramDmg;
              this.player.score += ramDmg * 12;
              this.player.shake = Math.min(1.1, this.player.shake + 0.35);
              this.spawnFlipbook("sparks", 0.5 * (pc.x + e.x), pc.y + 1.2, 0.5 * (pc.z + e.z), 0.72);
              if (ramDmg >= 14 && e.hp > 0) this.onPopup("RAM WHAMMY!", "#ff8c2b");
              if (e.hp <= 0) this.killEnemy(e, true);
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
      p.life -= dt;
      if (p.life <= 0) {
        this.combatGroup.remove(p.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }

      // Heat-seeking Interceptor guidance!
      if (p.weapon.homing && p.target && p.target.alive) {
        const dx = p.target.x - p.x;
        const dy = p.target.y + 1.3 - p.y;
        const dz = p.target.z - p.z;
        const d = Math.hypot(dx, dy, dz) || 1;
        const spd = p.weapon.speed;
        const k = Math.min(1, dt * 6.8);
        p.vx += ((dx / d) * spd - p.vx) * k;
        p.vy += ((dy / d) * spd - p.vy) * k;
        p.vz += ((dz / d) * spd - p.vz) * k;
      }

      p.vy -= p.weapon.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);
      // Align real 3D missile/rocket/shell nose directly along its 3D flight trajectory!
      p.mesh.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz);

      // Authentic PS1 Rocket / Missile exhaust smoke & spark trail!
      p.trailCd -= dt;
      if (p.weapon.id !== "mg" && p.trailCd <= 0) {
        p.trailCd = 0.04;
        this.spawnFlipbook("smoke_puff", p.x, p.y, p.z, 0.42, {
          vy: 0.6,
          color: p.weapon.id === "homing" ? 0x8ef7f0 : 0xdccbb8,
          opacity: 0.62,
          fps: 20,
        });
      }

      let hit = false;
      let hitTarget = null;

      // Ground impact
      const gy = this.sampleHeight(p.x, p.z);
      if (p.y <= gy + 0.15) hit = true;

      // Shoot Weapon Crates open! (100% authentic PS1 gameplay!)
      if (!hit) {
        for (const cr of this.crates) {
          if (cr.state !== "intact") continue;
          const dx = p.x - cr.x;
          const dz = p.z - cr.z;
          if (dx * dx + dz * dz < 1.65 * 1.65 && p.y >= cr.y - 0.2 && p.y <= cr.y + 2.4) {
            hit = true;
            cr.hp -= p.damage;
            if (cr.hp <= 0) {
              this.smashCrateOpen(cr, null);
              if (p.owner === "player") {
                const def = WEAPONS_DB[cr.wepId];
                this.onPopup(`CRATE OPENED: ${def.name}!`, def.color);
              }
            }
            break;
          }
        }
      }

      // Building collider impact
      if (!hit) {
        for (const col of meta.colliders) {
          const dx = p.x - col.x;
          const dz = p.z - col.z;
          if (dx * dx + dz * dz < col.r * col.r && p.y < gy + 14) {
            hit = true;
            break;
          }
        }
      }

      // Enemy hit
      if (!hit) {
        for (const e of this.enemies) {
          if (!e.alive || p.owner === e) continue;
          const dx = p.x - e.x;
          const dz = p.z - e.z;
          if (dx * dx + dz * dz < (e.radius + 0.85) ** 2 && Math.abs(p.y - (e.y + 1.25)) < 2.3) {
            hit = true;
            hitTarget = e;
            break;
          }
        }
      }

      // Player hit
      if (!hit && p.owner !== "player" && this.player.deadTimer <= 0) {
        const dx = p.x - pc.x;
        const dz = p.z - pc.z;
        if (dx * dx + dz * dz < 2.8 ** 2 && Math.abs(p.y - (pc.y + 1.25)) < 2.3) {
          hit = true;
          hitTarget = "player";
        }
      }

      if (hit) {
        if (p.weapon.blast > 0) {
          this.spawnExplosion(p.x, Math.max(p.y, gy + 0.4), p.z, p.weapon.blast / 7.5, false);
          this.applySplashDamage(p.x, p.y, p.z, p.weapon.blast, p.damage, p.owner, hitTarget);
        } else {
          // Machine gun authentic PS1 spark impact!
          this.spawnFlipbook("sparks", p.x, p.y, p.z, 0.36, { fps: 28 });
          if (hitTarget === "player") {
            this.damagePlayer(p.damage, p.x, p.z);
          } else if (hitTarget) {
            hitTarget.hp -= p.damage;
            if (p.owner === "player") {
              this.player.score += Math.round(p.damage * 10);
              this.player.specialCharge = Math.min(100, this.player.specialCharge + 2.5);
            }
            if (hitTarget.hp <= 0) this.killEnemy(hitTarget, p.owner === "player");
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

      // Authentic PS1 blinking Roadkill Mine (olive <-> red armed LED frames!)
      if (m.blinkFrames.length >= 2) {
        const fi = Math.floor(m.age * (m.armed <= 0 ? 6 : 2)) % m.blinkFrames.length;
        for (let k = 0; k < m.blinkFrames.length; k++) {
          if (m.blinkFrames[k]) m.blinkFrames[k].visible = k === fi;
        }
      }

      let detonate = m.life <= 0;
      if (!detonate && m.armed <= 0) {
        for (const e of this.enemies) {
          if (e.alive && Math.hypot(e.x - m.x, e.z - m.z) < 4.1) { detonate = true; break; }
        }
        if (!detonate && m.owner !== "player" && Math.hypot(pc.x - m.x, pc.z - m.z) < 3.8) detonate = true;
      }

      if (detonate) {
        if (m.life > 0) {
          this.spawnExplosion(m.x, m.y + 0.5, m.z, 1.5, false);
          this.applySplashDamage(m.x, m.y, m.z, m.blast, m.damage, m.owner);
        }
        this.combatGroup.remove(m.mesh);
        this.mines.splice(i, 1);
      }
    }
  }

  updateVFX(dt) {
    if (this.blastLightDecay > 0) {
      this.blastLightDecay = Math.max(0, this.blastLightDecay - dt);
      this.blastLight.intensity = Math.max(0, this.blastLight.intensity * Math.exp(-8.5 * dt));
    }

    // 1) Animated PS1 Flipbook Sprites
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
      if (f.sprite.material.map !== f.bank.frames[fi]) {
        f.sprite.material.map = f.bank.frames[fi];
      }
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

    // 2) Tire dust particles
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

    // 3) Flying 3D Crate Wood Splinters & Flaming Metal Wreckage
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

    // 4) Ground Shockwaves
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
  // 8. Topographic Meteor Crater Radar Renderer
  // -------------------------------------------------------------------------
  drawRadar(canvas) {
    const meta = this.getArenaMeta();
    if (!canvas || !meta) return;
    const ctx = canvas.getContext("2d");
    const S = canvas.width;
    const half = S * 0.5;
    const pc = this.getPlayerCar();

    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = "#0b1416";
    ctx.fillRect(0, 0, S, S);

    const range = 220.0;
    const scale = (half - 6) / range;
    const sinY = Math.sin(pc.yaw);
    const cosY = Math.cos(pc.yaw);

    const worldToRadar = (wx, wz) => {
      const dx = wx - pc.x;
      const dz = wz - pc.z;
      const fwd = dx * sinY + dz * cosY;
      const right = -(dx * cosY - dz * sinY);
      return [half + right * scale, half - fwd * scale];
    };

    ctx.strokeStyle = "rgba(39, 211, 198, 0.18)";
    ctx.lineWidth = 1;
    for (const r of [0.35, 0.7]) {
      ctx.beginPath();
      ctx.arc(half, half, (half - 4) * r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Meteor Crater ring
    const [crX, crY] = worldToRadar(128, -48);
    ctx.strokeStyle = "rgba(255, 140, 43, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(crX, crY, 82 * scale, 0, Math.PI * 2);
    ctx.stroke();

    // Active Weapon Crates (amber squares) & Wrenches/Shields (green/cyan dots)
    for (const cr of this.crates) {
      if (cr.state === "respawning") continue;
      const [px, py] = worldToRadar(cr.x, cr.z);
      if (cr.kind === "crate") {
        ctx.fillStyle = cr.state === "open" ? "#ffe066" : "#ff9f43";
        ctx.fillRect(px - 2, py - 2, 4, 4);
      } else {
        ctx.fillStyle = cr.kind === "wrench" ? "#2ed573" : "#27d3c6";
        ctx.beginPath();
        ctx.arc(px, py, 2.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Enemy combatants (pulsing red blips; yellow when locked!)
    for (const e of this.enemies) {
      if (!e.alive) continue;
      let [ex, ey] = worldToRadar(e.x, e.z);
      const d = Math.hypot(ex - half, ey - half);
      if (d > half - 7) {
        ex = half + ((ex - half) / d) * (half - 7);
        ey = half + ((ey - half) / d) * (half - 7);
      }
      ctx.fillStyle = e === this.lockedEnemy ? "#ffe066" : "#ff4757";
      ctx.beginPath();
      ctx.arc(ex, ey, e === this.lockedEnemy ? 4.6 : 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player chevron
    ctx.fillStyle = "#27d3c6";
    ctx.beginPath();
    ctx.moveTo(half, half - 6);
    ctx.lineTo(half + 4.5, half + 5);
    ctx.lineTo(half, half + 2.5);
    ctx.lineTo(half - 4.5, half + 5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
    ctx.strokeStyle = "rgba(39, 211, 198, 0.52)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(half, half, half - 1.5, 0, Math.PI * 2);
    ctx.stroke();
  }
}
