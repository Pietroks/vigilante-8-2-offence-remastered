import * as THREE from "three";
import { resolveCarAgainstArenaColliders } from "./arenaCollision.js";

// ---------------------------------------------------------------------------
// Vigilante 8: 2nd Offense — Authentic ROUTE66.DLL Stage Events & Destruction
//   1) Giant Alien Ant Boss (Ant @ 0x221C) crawling out of shattered Meteor_Ant
//   2) Giant Rolling Rooftop Donut (DonutShop @ 0x4DE8, p[195])
//   3) Highway Patrol Speed-Trap Police Pursuit (Sign_SpeedLimit @ 0x43DC + Police @ 0x3BDC)
//   4) 3-Frame Animated Billboards (Billboard @ 0x4500: Mutant Ants / Chaos! Comics / Wood)
//   5) Live 66 Drive-In Film Countdown Screen (Projectionbooth @ 0x4F54 -> Theatre)
//   6) Full Native 0xFxxx Building Collapse Rubble + Ram-Smashable Desert Props
// ---------------------------------------------------------------------------

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class Route66EventsSystem {
  constructor(combat) {
    this.combat = combat;
    this.group = new THREE.Group();
    this.group.name = "route66_events_group";
    combat.arenaGroup.add(this.group);

    this.texLoader = new THREE.TextureLoader();
    this.adTextures = [];
    this.screenTextures = [];
    this.antTemplate = null;
    this.policeTemplate = null;
    this.policeDmgTemplate = null;
    this.loadedQuality = null;

    this.billboards = [];       // { node, mat, frameIdx, timer }
    this.theatreScreenMat = null;
    this.projectorAlive = true;
    this.screenFrameIdx = 0;
    this.screenTimer = 0;

    this.destructibles = [];    // Full 0xFxxx rubble buildings & ram-smashable props
    this.rollingDonuts = [];    // Active physics Giant Rolling Donuts!
    this.policeUnits = [];      // 3x Highway Patrol Cruisers (oid 0x61, 0x62, 0x63)
    this.speedTraps = [];       // 6x Sign_SpeedLimit radar traps
    this.giantAnt = null;       // Active articulated Giant Alien Ant Boss!
  }

  clear() {
    for (const p of this.policeUnits) {
      if (p.root) this.group.remove(p.root);
    }
    if (this.giantAnt?.root) {
      this.group.remove(this.giantAnt.root);
    }
    this.billboards = [];
    this.theatreScreenMat = null;
    this.projectorAlive = true;
    this.destructibles = [];
    this.rollingDonuts = [];
    this.policeUnits = [];
    this.speedTraps = [];
    this.giantAnt = null;
  }

  async loadEventAssets(meta, renderMode) {
    const q = renderMode === "ps1" ? "ps1" : "hd";
    const assets = meta?.assets?.[q];
    if (!assets) return;
    if (this.loadedQuality === q && this.antTemplate && this.policeTemplate) return;

    const isPS1 = q === "ps1";
    const loadTex = (relUrl) =>
      new Promise((resolve) => {
        this.texLoader.load(
          `/${relUrl}`,
          (t) => {
            t.colorSpace = THREE.SRGBColorSpace;
            t.flipY = false;
            t.magFilter = isPS1 ? THREE.NearestFilter : THREE.LinearFilter;
            t.minFilter = isPS1 ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
            t.needsUpdate = true;
            resolve(t);
          },
          undefined,
          () => resolve(null)
        );
      });

    const [antScn, polScn, polDmgScn, ads, scr] = await Promise.all([
      assets.ant ? this.combat.loadGlbClone(`/${assets.ant}`).catch(() => null) : null,
      assets.police ? this.combat.loadGlbClone(`/${assets.police}`).catch(() => null) : null,
      assets.police_dmg ? this.combat.loadGlbClone(`/${assets.police_dmg}`).catch(() => null) : null,
      Promise.all((assets.ads || []).map(loadTex)),
      Promise.all((assets.screen || []).map(loadTex)),
    ]);

    this.antTemplate = antScn;
    this.policeTemplate = polScn;
    this.policeDmgTemplate = polDmgScn;
    this.adTextures = ads.filter(Boolean);
    this.screenTextures = scr.filter(Boolean);
    this.loadedQuality = q;
  }

  async bindToArena(meta, propsScene, renderMode) {
    this.clear();
    if (!meta || !propsScene) return;
    await this.loadEventAssets(meta, renderMode);

    // 1) Hide ALL native 0xFxxx rubble nodes initially (revealed dramatically when buildings collapse!)
    propsScene.traverse((obj) => {
      if (obj.name && obj.name.startsWith("rubble_")) {
        obj.visible = false;
      }
    });

    // 2) Wire 3-Frame Animated Billboards (MUTANT ANTS FROM OUTER SPACE! / CHAOS! COMICS / Weathered Wood)
    for (let bi = 0; bi < (meta.billboard_nodes || []).length; bi++) {
      const bName = meta.billboard_nodes[bi];
      const bNode = propsScene.getObjectByName(bName);
      if (!bNode) continue;
      let adMat = null;
      bNode.traverse((child) => {
        if (!child.isMesh) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (let mi = 0; mi < mats.length; mi++) {
          if (mats[mi]?.name === "billboard_ad_slot" || mats[mi]?.userData?.dynamicSlot === "billboard_ad") {
            const cloned = mats[mi].clone();
            if (Array.isArray(child.material)) child.material[mi] = cloned;
            else child.material = cloned;
            adMat = cloned;
          }
        }
      });
      if (adMat && this.adTextures.length > 0) {
        // Alternate iconic Mutant Ants & Chaos! Comics immediately across the 5 Route 66 billboards!
        const startFrame = bi % Math.min(2, this.adTextures.length);
        adMat.map = this.adTextures[startFrame];
        adMat.needsUpdate = true;
        this.billboards.push({
          node: bNode,
          mat: adMat,
          frameIdx: startFrame,
          timer: 10.0 + bi * 3.5,
        });
      }
    }

    // 3) Wire Live 66 Drive-In Film Countdown Movie Screen (Projectionbooth -> Theatre)
    const thName = meta.theatre_info?.theatre_node;
    if (thName) {
      const thNode = propsScene.getObjectByName(thName);
      if (thNode) {
        thNode.traverse((child) => {
          if (!child.isMesh) return;
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (let mi = 0; mi < mats.length; mi++) {
            if (mats[mi]?.name === "theatre_screen_slot" || mats[mi]?.userData?.dynamicSlot === "theatre_screen") {
              const cloned = mats[mi].clone();
              if (Array.isArray(child.material)) child.material[mi] = cloned;
              else child.material = cloned;
              this.theatreScreenMat = cloned;
            }
          }
        });
      }
    }
    this.projectorAlive = true;
    this.screenFrameIdx = 0;
    this.screenTimer = 0.85;

    // 4) Bind ALL Full Native 0xFxxx Destructible Buildings & Ram-Smashable Props (including DonutShop Rooftop Donuts!)
    for (const dp of meta.destructible_props || []) {
      const node = propsScene.getObjectByName(dp.node_name);
      if (!node) continue;
      node.visible = true;
      const rubbleNode = dp.rubble_node ? propsScene.getObjectByName(dp.rubble_node) : null;
      if (rubbleNode) rubbleNode.visible = false;

      let donutObj = null;
      if (dp.donut?.node_name) {
        const dNode = propsScene.getObjectByName(dp.donut.node_name);
        if (dNode) {
          dNode.visible = true;
          donutObj = {
            node: dNode,
            origPos: dNode.position.clone(),
            origQuat: dNode.quaternion.clone(),
            origYaw: dp.yaw || 0,
            detached: false,
          };
        }
      }

      this.destructibles.push({
        ...dp,
        node,
        rubbleNode,
        donutObj,
        curHp: dp.hp,
        destroyed: false,
        respawnTimer: 0,
      });
    }

    // Also attach native rubble node to Theatre interactive_prop!
    for (const ip of this.combat.interactiveProps || []) {
      if (ip.rubble_node) {
        ip.rubbleObj = propsScene.getObjectByName(ip.rubble_node) || null;
        if (ip.rubbleObj) ip.rubbleObj.visible = false;
      }
    }

    // 5) Spawn all 3 Authentic Highway Patrol Police Cruisers (oid 0x61, 0x62, 0x63) & 6 Speed-Limit Radar Traps!
    this.speedTraps = (meta.speed_traps || []).map((st) => ({ ...st, cd: 0 }));
    for (let pi = 0; pi < (meta.police_spawns || []).length; pi++) {
      this._spawnPoliceCruiser(meta.police_spawns[pi], pi, renderMode);
    }
  }

  // -------------------------------------------------------------------------
  // A. Giant Alien Ant Boss (Ant @ 0x221C — emerges when Meteor_Ant shatters!)
  // -------------------------------------------------------------------------
  spawnGiantAnt(x, z, renderMode) {
    if (this.giantAnt && this.giantAnt.alive) return;
    if (this.giantAnt?.root) this.group.remove(this.giantAnt.root);
    if (!this.antTemplate) return;

    const clone = this.antTemplate.clone(true);
    this.combat.applyMaterials(clone, false);

    // Make Giant Ant eyes glow bright radioactive alien green!
    const legs = [];
    const legBaseRot = [];
    let thorax = null;
    let head = null;
    let mandL = null;
    let mandR = null;
    let antL = null;
    let antR = null;

    clone.traverse((obj) => {
      if (obj.name === "ant_thorax") thorax = obj;
      else if (obj.name === "ant_head") head = obj;
      else if (obj.name === "ant_mandible_l") mandL = obj;
      else if (obj.name === "ant_mandible_r") mandR = obj;
      else if (obj.name === "ant_antenna_l") antL = obj;
      else if (obj.name === "ant_antenna_r") antR = obj;
      else if (obj.name && obj.name.startsWith("ant_leg_")) {
        const idx = Number(obj.name.split("_")[2]) || 0;
        legs[idx] = obj;
        legBaseRot[idx] = obj.rotation.clone();
      } else if ((obj.name === "ant_eye_l" || obj.name === "ant_eye_r") && obj.isMesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m.emissive) { m.emissive.setHex(0x39ff66); m.emissiveIntensity = 1.6; }
        }
      }
    });

    const root = new THREE.Group();
    root.name = "giant_alien_ant";
    // Slightly grander 1.25x scale so the Giant Ant towers menacingly over cars in Meteor Crater!
    clone.scale.setScalar(1.25);
    root.add(clone);

    const shadow = this.combat.createContactShadow();
    shadow.scale.set(11.0, 14.0, 1);
    shadow.position.y = 0.14;
    shadow.visible = renderMode !== "ps1";
    root.add(shadow);

    const gy = this.combat.sampleHeight(x, z);
    root.position.set(x, gy, z);
    this.group.add(root);

    this.giantAnt = {
      root,
      clone,
      thorax,
      head,
      mandL,
      mandR,
      antL,
      antR,
      legs,
      legBaseRot,
      baseThoraxY: thorax ? thorax.position.y : 3.65,
      baseHeadRotX: head ? head.rotation.x : 0,
      baseMandLY: mandL ? mandL.rotation.y : 0,
      baseMandRY: mandR ? mandR.rotation.y : 0,
      shadow,
      name: "GIANT ALIEN ANT",
      x,
      y: gy,
      z,
      vx: 0,
      vz: 0,
      yaw: Math.random() * Math.PI * 2,
      hp: 260,
      maxHp: 260,
      radius: 5.5,
      alive: true,
      jammerTimer: 0,
      wreckedTimer: 0,
      walkPhase: 0,
      attackCd: 2.0,
      stompCd: 0,
      emergeTimer: 1.4,
    };

    this.combat.spawnShockRing(x, gy + 0.5, z, 2.8, 0x39ff66);
    this.combat.audio?.playGiantAntEmerge(x, gy, z);
    this.combat.onPopup("FORMIGA ALIENÍGENA GIGANTE LIBERADA NA CRATERA!", "#39ff88");
    this.combat.onKillFeed("ALERTA: FORMIGA ALIENÍGENA GIGANTE EMERGIU DO METEORITO!", "#39ff88");
  }

  damageGiantAnt(dmg, attacker) {
    const ant = this.giantAnt;
    if (!ant || !ant.alive) return false;
    ant.hp -= dmg;
    this.combat.spawnFlipbook("sparks", ant.x, ant.y + 4.5, ant.z, 0.85, { color: 0x39ff66 });
    if (attacker === "player") this.combat.player.score += Math.round(dmg * 8);

    if (ant.hp <= 0) {
      ant.alive = false;
      this.group.remove(ant.root);
      this.combat.spawnExplosion(ant.x, ant.y + 3.5, ant.z, 2.6, true, 0x39ff66);
      this.combat.spawnSalvageBurst(ant.x, ant.y + 2.5, ant.z, 3);
      // Drop a Rare Green Special Crate where the Giant Alien Ant fell!
      this.combat._addArenaPickupEntity({
        kind: "green_special",
        wepId: null,
        x: ant.x,
        z: ant.z,
        yaw: 0,
        temporary: true,
      }, 9700 + Math.floor(Math.random() * 200));

      if (attacker === "player") {
        this.combat.player.kills++;
        this.combat.player.score += 1500;
        this.combat.onPopup("FORMIGA GIGANTE ELIMINADA! (+1500 • CAIXA VERDE)", "#39ff88", true);
        this.combat.onKillFeed("VOCÊ ELIMINOU A FORMIGA ALIENÍGENA GIGANTE!", "#39ff88");
      } else {
        this.combat.onKillFeed("A FORMIGA ALIENÍGENA GIGANTE FOI ABATIDA!", "#39ff88");
      }
      this.combat.player.hudDirty = true;
      return true;
    }
    return false;
  }

  _updateGiantAnt(dt, elapsed, renderMode) {
    const ant = this.giantAnt;
    if (!ant || !ant.alive) return;
    ant.shadow.visible = renderMode !== "ps1";

    // Dramatic rise out of Meteor Crater ground on first 1.4s!
    if (ant.emergeTimer > 0) {
      ant.emergeTimer = Math.max(0, ant.emergeTimer - dt);
      const t = 1.0 - ant.emergeTimer / 1.4;
      ant.clone.position.y = -4.5 * (1.0 - t);
    } else {
      ant.clone.position.y = 0;
    }

    // Pick closest living vehicle (Player OR AI!)
    const pc = this.combat.getPlayerCar();
    let bestT = null;
    let bestDist = Infinity;
    if (this.combat.player.deadTimer <= 0) {
      const d = Math.hypot(pc.x - ant.x, pc.z - ant.z);
      if (d < bestDist) { bestDist = d; bestT = { ref: "player", x: pc.x, y: pc.y, z: pc.z }; }
    }
    for (const e of this.combat.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - ant.x, e.z - ant.z);
      if (d < bestDist) { bestDist = d; bestT = { ref: e, x: e.x, y: e.y, z: e.z }; }
    }

    // Stalk target across Meteor Crater (keeps mostly near central basin & surrounding Route 40!)
    let desiredYaw = ant.yaw;
    let walkSpeed = 11.5;
    if (bestT) {
      desiredYaw = Math.atan2(bestT.x - ant.x, bestT.z - ant.z);
      if (bestDist < 12) walkSpeed = 7.5;
    }
    const err = wrapAngle(desiredYaw - ant.yaw);
    ant.yaw += Math.max(-1.6, Math.min(1.6, err * 2.2)) * dt;

    const fx = Math.sin(ant.yaw), fz = Math.cos(ant.yaw);
    ant.vx = fx * walkSpeed;
    ant.vz = fz * walkSpeed;
    ant.x += ant.vx * dt;
    ant.z += ant.vz * dt;

    // Keep inside playable desert basin
    const w = this.combat.getArenaMeta()?.world;
    if (w) {
      ant.x = Math.max(w.min_x + 26, Math.min(w.max_x - 26, ant.x));
      ant.z = Math.max(w.min_z + 26, Math.min(w.max_z - 26, ant.z));
    }
    ant.y = this.combat.sampleHeight(ant.x, ant.z);
    ant.root.position.set(ant.x, ant.y, ant.z);
    ant.root.rotation.set(0, ant.yaw, 0);

    // Articulated 6-leg alternating tripod insectoid walk animation + snapping mandibles!
    ant.walkPhase += dt * (walkSpeed * 0.72);
    if (ant.thorax) {
      ant.thorax.position.y = ant.baseThoraxY + Math.sin(ant.walkPhase * 2.0) * 0.22;
      ant.thorax.rotation.z = Math.sin(ant.walkPhase) * 0.06;
    }
    for (let li = 0; li < ant.legs.length; li++) {
      const leg = ant.legs[li];
      const base = ant.legBaseRot[li];
      if (!leg || !base) continue;
      const tripod = (li % 2 === 0) ? 0 : Math.PI;
      const swing = Math.sin(ant.walkPhase + tripod + li * 0.4);
      const lift = Math.max(0, Math.cos(ant.walkPhase + tripod + li * 0.4));
      leg.rotation.set(base.x + swing * 0.28, base.y + swing * 0.22, base.z + lift * 0.22);
    }
    if (ant.mandL && ant.mandR) {
      const chomp = Math.abs(Math.sin(elapsed * 5.5)) * 0.35;
      ant.mandL.rotation.y = ant.baseMandLY + chomp;
      ant.mandR.rotation.y = ant.baseMandRY - chomp;
    }
    if (ant.antL && ant.antR) {
      ant.antL.rotation.x = Math.sin(elapsed * 4.2) * 0.14;
      ant.antR.rotation.x = Math.cos(elapsed * 4.5) * 0.14;
    }

    // Stomp / crush vehicles right under the Giant Ant!
    ant.stompCd = Math.max(0, ant.stompCd - dt);
    if (ant.stompCd <= 0) {
      if (this.combat.player.deadTimer <= 0 && Math.hypot(pc.x - ant.x, pc.z - ant.z) < 7.2) {
        ant.stompCd = 1.25;
        this.combat.damagePlayer(18, ant.x, ant.z);
        pc.vy = Math.max(pc.vy || 0, 9.0);
        pc.grounded = false;
        this.combat.spawnShockRing(ant.x, ant.y + 0.4, ant.z, 1.4, 0x39ff66);
        this.combat.audio?.playGiantAntAttack(ant.x, ant.y + 3.0, ant.z);
        this.combat.onPopup("ATAQUE DA FORMIGA GIGANTE!", "#39ff88");
      }
      for (const e of this.combat.enemies) {
        if (e.alive && Math.hypot(e.x - ant.x, e.z - ant.z) < 7.5) {
          ant.stompCd = 1.1;
          this.combat.audio?.playGiantAntAttack(ant.x, ant.y + 3.0, ant.z);
          this.combat._applyDamageToEnemy(e, 24, ant.x, ant.z, null, "ant", false, { extraKnockback: 1.8 });
        }
      }
    }

    // Authentic PS1 Green Alien Laser Beam Attack from Giant Ant mouth (p[684])!
    ant.attackCd -= dt;
    if (ant.attackCd <= 0 && bestT && bestDist < 115 && Math.abs(err) < 0.55) {
      ant.attackCd = 2.8 + Math.random() * 1.1;
      const sx = ant.x + fx * 6.2;
      const sy = ant.y + 4.8;
      const sz = ant.z + fz * 6.2;
      const tx = bestT.x + (Math.random() - 0.5) * 3.0;
      const ty = bestT.y + 1.1;
      const tz = bestT.z + (Math.random() - 0.5) * 3.0;
      this.combat.audio?.playGiantAntAttack(sx, sy, sz);
      this.combat.audio?.playShared("laser_zap", { mode: "3d", x: sx, y: sy, z: sz, throttleKey: "ant_zap", minGapMs: 250 });
      this.combat.spawnBeamFX(sx, sy, sz, tx, ty, tz, 0x39ff66, 0.36, 0.42);
      this.combat.spawnExplosion(tx, ty, tz, 1.15, false, 0x39ff66);
      this.combat.applySplashDamage(tx, ty, tz, 8.5, 22, null, null, "ant_laser", false, { extraKnockback: 1.3 });
    }
  }

  // -------------------------------------------------------------------------
  // B. Giant Rolling Rooftop Donut (DonutShop @ 0x4DE8, p[195])
  // -------------------------------------------------------------------------
  launchRollingDonut(dp, owner) {
    if (!dp.donutObj || dp.donutObj.detached) return;
    dp.donutObj.detached = true;
    const node = dp.donutObj.node;
    // Initial shove away from shop roof in downhill / forward direction!
    const x0 = node.position.x;
    const y0 = node.position.y;
    const z0 = node.position.z;
    const hPx = this.combat.sampleHeight(x0 + 4, z0);
    const hMx = this.combat.sampleHeight(x0 - 4, z0);
    const hPz = this.combat.sampleHeight(x0, z0 + 4);
    const hMz = this.combat.sampleHeight(x0, z0 - 4);
    let gx = -(hPx - hMx) / 8.0;
    let gz = -(hPz - hMz) / 8.0;
    const gl = Math.hypot(gx, gz);
    if (gl < 0.05) {
      gx = Math.sin(dp.yaw || 0);
      gz = Math.cos(dp.yaw || 0);
    } else {
      gx /= gl;
      gz /= gl;
    }

    this.rollingDonuts.push({
      dp,
      node,
      x: x0,
      y: y0,
      z: z0,
      vx: gx * 16.0,
      vy: 4.5,
      vz: gz * 16.0,
      yaw: Math.atan2(gx, gz),
      spin: 0,
      radius: 4.6,
      life: 28.0,
      owner,
      dustCd: 0,
      hitCd: 0,
    });

    this.combat.audio?.playDonutLaunch(x0, y0, z0);
    this.combat.onKillFeed("DONUT GIGANTE SE SOLTOU E ESTÁ ROLANDO PELA ROUTE 66!", "#ffbe55");
    if (owner === "player") {
      this.combat.onPopup("SUPER DONUT SOLTO! CUIDADO!", "#ffbe55");
    }
  }

  _updateRollingDonuts(dt) {
    const pc = this.combat.getPlayerCar();
    const w = this.combat.getArenaMeta()?.world;

    for (let i = this.rollingDonuts.length - 1; i >= 0; i--) {
      const d = this.rollingDonuts[i];
      d.life -= dt;
      d.hitCd = Math.max(0, d.hitCd - dt);

      // True terrain-gradient gravity rolling physics (rolls downhill faster & bounces!)
      const hPx = this.combat.sampleHeight(d.x + 2.5, d.z);
      const hMx = this.combat.sampleHeight(d.x - 2.5, d.z);
      const hPz = this.combat.sampleHeight(d.x, d.z + 2.5);
      const hMz = this.combat.sampleHeight(d.x, d.z - 2.5);
      const slopeX = (hPx - hMx) / 5.0;
      const slopeZ = (hPz - hMz) / 5.0;

      d.vx += -36.0 * slopeX * dt;
      d.vz += -36.0 * slopeZ * dt;
      // Gentle forward momentum + low rolling friction so the giant donut cruises impressively across the highway!
      const spd = Math.hypot(d.vx, d.vz);
      if (spd > 0.5) {
        const drag = Math.exp(-0.18 * dt);
        d.vx *= drag;
        d.vz *= drag;
        // Keep slight rolling energy until final 5 seconds
        if (spd < 11.0 && d.life > 5.0) {
          d.vx += (d.vx / spd) * 6.0 * dt;
          d.vz += (d.vz / spd) * 6.0 * dt;
        }
      }

      d.vy -= 26.0 * dt;
      d.x += d.vx * dt;
      d.z += d.vz * dt;
      d.y += d.vy * dt;

      const gy = this.combat.sampleHeight(d.x, d.z) + d.radius * 0.92;
      if (d.y <= gy) {
        if (d.vy < -7.0) {
          this.combat.spawnFlipbook("smoke_puff", d.x, gy - d.radius * 0.6, d.z, 1.3, { color: 0xc29e74, opacity: 0.65 });
          this.combat.audio?.playLanding(d.x, d.y, d.z, Math.abs(d.vy) * 1.4);
          this.combat.player.shake = Math.min(1.0, this.combat.player.shake + 0.25);
        }
        d.y = gy;
        d.vy = Math.abs(d.vy) > 5.0 ? Math.abs(d.vy) * 0.35 : 0;
      }

      // Bounce cleanly off canyon borders
      if (w) {
        if (d.x < w.min_x + 22) { d.x = w.min_x + 22; d.vx = Math.abs(d.vx) * 0.8; }
        if (d.x > w.max_x - 22) { d.x = w.max_x - 22; d.vx = -Math.abs(d.vx) * 0.8; }
        if (d.z < w.min_z + 22) { d.z = w.min_z + 22; d.vz = Math.abs(d.vz) * 0.8; }
        if (d.z > w.max_z - 22) { d.z = w.max_z - 22; d.vz = -Math.abs(d.vz) * 0.8; }
      }

      // Update visual rolling transform!
      const curSpd = Math.hypot(d.vx, d.vz);
      if (curSpd > 0.5) {
        d.yaw = Math.atan2(d.vx, d.vz);
        d.spin += (curSpd / d.radius) * dt;
      }
      d.node.position.set(d.x, d.y, d.z);
      d.node.rotation.order = "YXZ";
      d.node.rotation.set(d.spin, d.yaw + Math.PI * 0.5, 0);

      d.dustCd -= dt;
      if (curSpd > 6.0 && d.dustCd <= 0) {
        d.dustCd = 0.14;
        this.combat.spawnParticle({
          x: d.x, y: gy - d.radius * 0.75, z: d.z,
          vx: -d.vx * 0.15, vy: 1.8, vz: -d.vz * 0.15,
          size: 2.6, grow: 3.4, life: 0.65, color: 0xd1ad7e, opacity: 0.42,
        });
      }

      // Crush any vehicle (Player OR AI) in its path!
      if (d.hitCd <= 0 && curSpd > 3.5) {
        if (this.combat.player.deadTimer <= 0 && Math.hypot(pc.x - d.x, pc.z - d.z) < d.radius + 2.1) {
          d.hitCd = 0.9;
          this.combat.damagePlayer(32, d.x, d.z);
          pc.vy = Math.max(pc.vy || 0, 12.0);
          pc.grounded = false;
          this.combat.spawnFlipbook("sparks", pc.x, pc.y + 1.4, pc.z, 1.0);
          this.combat.audio?.playCarImpact(d.x, d.y, d.z, 26);
          this.combat.onPopup("ESMAGADO PELO DONUT GIGANTE!", "#ffbe55");
        }
        for (const e of this.combat.enemies) {
          if (e.alive && Math.hypot(e.x - d.x, e.z - d.z) < d.radius + e.radius) {
            d.hitCd = 0.55;
            this.combat.audio?.playCarImpact(d.x, d.y, d.z, 24);
            this.combat._applyDamageToEnemy(e, 44, d.x, d.z, d.owner, "donut", true, { extraKnockback: 2.3, flipTarget: true });
          }
        }
      }

      if (d.life <= 0) {
        this.combat.spawnExplosion(d.x, d.y, d.z, 1.65, false, 0xffbe55);
        this.combat.spawnWoodSplinters(d.x, d.y, d.z, 12, false, false);
        d.node.visible = false;
        this.rollingDonuts.splice(i, 1);
      }
    }
  }

  // -------------------------------------------------------------------------
  // C. Highway Patrol Police Speed-Trap Pursuit (Sign_SpeedLimit + Police)
  // -------------------------------------------------------------------------
  _spawnPoliceCruiser(sp, idx, renderMode) {
    if (!this.policeTemplate) return;
    const intactScn = this.policeTemplate.clone(true);
    this.combat.applyMaterials(intactScn, false);
    const dmgScn = this.policeDmgTemplate ? this.policeDmgTemplate.clone(true) : null;
    if (dmgScn) {
      this.combat.applyMaterials(dmgScn, false);
      dmgScn.visible = false;
    }

    const wheelNodes = [];
    const frontWheelNodes = [];
    let sirenBlue = null;
    let sirenRed = null;
    intactScn.traverse((obj) => {
      if (obj.name && obj.name.startsWith("wheel_")) {
        wheelNodes.push(obj);
        if (obj.name === "wheel_fl" || obj.name === "wheel_fr") frontWheelNodes.push(obj);
      } else if (obj.name === "siren_blue") {
        sirenBlue = obj;
        obj.visible = false;
      } else if (obj.name === "siren_red") {
        sirenRed = obj;
        obj.visible = false;
      }
    });

    const root = new THREE.Group();
    root.name = `police_unit_${idx}`;
    root.add(intactScn);
    if (dmgScn) root.add(dmgScn);

    // Roof lightbar glowing red & blue HDR domes (dynamic pursuit strobe uses pooled NextGenVfx light!)
    const barRedMat = new THREE.MeshBasicMaterial({ color: 0xff2238 });
    const barBlueMat = new THREE.MeshBasicMaterial({ color: 0x2288ff });
    const barRed = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.18, 0.28), barRedMat);
    barRed.position.set(0.32, 1.88, -0.1);
    barRed.visible = false;
    const barBlue = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.18, 0.28), barBlueMat);
    barBlue.position.set(-0.32, 1.88, -0.1);
    barBlue.visible = false;
    root.add(barRed, barBlue);

    const shadow = this.combat.createContactShadow();
    shadow.scale.set(3.6, 5.4, 1);
    shadow.position.y = 0.08;
    shadow.visible = renderMode !== "ps1";
    root.add(shadow);

    const gy = this.combat.sampleHeight(sp.x, sp.z);
    root.position.set(sp.x, gy, sp.z);
    root.rotation.order = "YXZ";
    root.rotation.set(0, sp.yaw, 0);
    this.group.add(root);

    this.policeUnits.push({
      ...sp,
      idx,
      root,
      intactScn,
      dmgScn,
      wheelNodes,
      frontWheelNodes,
      sirenBlue,
      sirenRed,
      barRed,
      barBlue,
      shadow,
      spawnX: sp.x,
      spawnZ: sp.z,
      spawnYaw: sp.yaw,
      x: sp.x,
      y: gy,
      z: sp.z,
      vx: 0,
      vz: 0,
      vy: 0,
      yaw: sp.yaw,
      steer: 0,
      pitch: 0,
      roll: 0,
      speed: 0,
      radius: 2.25,
      curHp: sp.hp || 120,
      maxHp: sp.hp || 120,
      state: "parked", // "parked" | "chasing" | "destroyed"
      target: null,
      chaseTimer: 0,
      fireCd: 1.0,
      respawnTimer: 0,
      dustCd: 0,
      unstuckTimer: 0,
      stuckCheckTimer: 0,
      stuckCheckX: sp.x,
      stuckCheckZ: sp.z,
      disengageTimer: 0,
    });
  }

  triggerPolicePursuit(oid, targetRef, reason = "RADAR 55 MPH") {
    let woken = null;
    for (const pol of this.policeUnits) {
      if (pol.state === "destroyed") continue;
      if (oid === null || pol.oid === oid) {
        pol.state = "chasing";
        pol.target = targetRef;
        pol.chaseTimer = 26.0;
        woken = pol;
      }
    }
    if (woken) {
      this.combat.audio?.playPoliceAlert(woken.x, woken.y, woken.z);
    }
    if (woken && targetRef === "player") {
      this.combat.onPopup(`${reason}! POLÍCIA EM PERSEGUIÇÃO!`, "#38a3ff");
      this.combat.onKillFeed(`HIGHWAY PATROL ATIVADA (${reason}) — PERSEGUINDO VOCÊ!`, "#38a3ff");
    } else if (woken && targetRef?.name) {
      this.combat.onKillFeed(`POLÍCIA RODOVIÁRIA PERSEGUINDO ${targetRef.name.toUpperCase()}!`, "#38a3ff");
    }
  }

  damagePoliceUnit(pol, dmg, attacker) {
    if (!pol || pol.state === "destroyed") return;
    pol.curHp -= dmg;
    if (pol.state === "parked" && attacker) {
      this.triggerPolicePursuit(pol.oid, attacker, "ATAQUE À VIATURA");
    }
    // Show smashed cruiser mesh when below 45% HP!
    if (pol.curHp < pol.maxHp * 0.45 && pol.dmgScn) {
      pol.intactScn.visible = false;
      pol.dmgScn.visible = true;
    }
    if (pol.curHp <= 0) {
      pol.state = "destroyed";
      pol.respawnTimer = 32.0;
      pol.root.visible = false;
      this.combat.spawnExplosion(pol.x, pol.y + 1.2, pol.z, 1.85, true, 0x38a3ff);
      this.combat.spawnSalvageBurst(pol.x, pol.y + 1.4, pol.z, 2);
      if (attacker === "player") {
        this.combat.player.kills++;
        this.combat.player.score += 800;
        this.combat.onPopup("VIATURA DA POLÍCIA DESTRUÍDA! (+800)", "#38a3ff", true);
        this.combat.onKillFeed("VOCÊ DESTRUIU UMA VIATURA DA HIGHWAY PATROL!", "#38a3ff");
      } else {
        this.combat.onKillFeed("VIATURA DA POLÍCIA DESTRUÍDA EM COMBATE!", "#38a3ff");
      }
      this.combat.player.hudDirty = true;
    }
  }

  _updatePoliceAndSpeedTraps(dt, elapsed, meta, renderMode, nightFactor = 0) {
    const pc = this.combat.getPlayerCar();

    // 1) Monitor all 6 Sign_SpeedLimit (55 MPH) radar traps!
    const SPEED_LIMIT_MS = 24.5; // ~55 MPH!
    for (const trap of this.speedTraps) {
      trap.cd = Math.max(0, trap.cd - dt);
      if (trap.cd > 0) continue;

      if (this.combat.player.deadTimer <= 0) {
        const pSpd = Math.hypot(pc.vx || 0, pc.vz || 0);
        if (pSpd > SPEED_LIMIT_MS && Math.hypot(pc.x - trap.x, pc.z - trap.z) < 15.5) {
          trap.cd = 16.0;
          this.triggerPolicePursuit(trap.oid, "player", `EXCEDEU 55 MPH (${Math.round(pSpd * 2.237)} MPH)`);
          continue;
        }
      }
      for (const e of this.combat.enemies) {
        if (!e.alive) continue;
        const eSpd = Math.hypot(e.vx || 0, e.vz || 0);
        if (eSpd > SPEED_LIMIT_MS && Math.hypot(e.x - trap.x, e.z - trap.z) < 14.5) {
          trap.cd = 16.0;
          this.triggerPolicePursuit(trap.oid, e, "RADAR 55 MPH");
          break;
        }
      }
    }

    // 2) Update all 3 Highway Patrol Police Cruisers!
    const w = meta.world;
    for (const pol of this.policeUnits) {
      pol.shadow.visible = renderMode !== "ps1";
      if (pol.state === "destroyed") {
        pol.respawnTimer -= dt;
        if (pol.respawnTimer <= 0) {
          pol.state = "parked";
          pol.curHp = pol.maxHp;
          pol.x = pol.spawnX;
          pol.z = pol.spawnZ;
          pol.y = this.combat.sampleHeight(pol.x, pol.z);
          pol.vx = 0; pol.vz = 0; pol.vy = 0; pol.speed = 0;
          pol.yaw = pol.spawnYaw;
          pol.intactScn.visible = true;
          if (pol.dmgScn) pol.dmgScn.visible = false;
          pol.root.visible = true;
          pol.root.position.set(pol.x, pol.y, pol.z);
          pol.root.rotation.set(0, pol.yaw, 0);
        }
        continue;
      }

      const chasing = pol.state === "chasing";
      const isHD = renderMode !== "ps1";
      // Alternating RED & BLUE roof siren domes + pooled dynamic flash when chasing near player!
      if (chasing) {
        const strobe = Math.floor(elapsed * 9.5) % 2 === 0;
        if (pol.sirenBlue) pol.sirenBlue.visible = strobe;
        if (pol.sirenRed) pol.sirenRed.visible = !strobe;
        if (pol.barBlue) pol.barBlue.visible = isHD && strobe;
        if (pol.barRed) pol.barRed.visible = isHD && !strobe;
        if (isHD && Math.hypot(pol.x - pc.x, pol.z - pc.z) < 85 && Math.random() < dt * 8.0) {
          this.combat.nextGenVfx?.flashLight(pol.x, pol.y + 2.6, pol.z, strobe ? 0x1878ff : 0xff1c32, 22 + nightFactor * 24, 38, 12, false);
        }
      } else {
        if (pol.sirenBlue) pol.sirenBlue.visible = false;
        if (pol.sirenRed) pol.sirenRed.visible = false;
        // Subtle parked Highway Patrol night strobe along Route 40 speed-trap!
        const nightIdle = isHD && nightFactor > 0.35;
        const slowStrobe = Math.floor(elapsed * 2.6 + pol.idx) % 2 === 0;
        if (pol.barBlue) pol.barBlue.visible = nightIdle && slowStrobe;
        if (pol.barRed) pol.barRed.visible = nightIdle && !slowStrobe;
      }

      if (!chasing) {
        // Check if player rams a parked Police car!
        if (this.combat.player.deadTimer <= 0 && Math.hypot(pc.x - pol.x, pc.z - pol.z) < 4.5) {
          this.triggerPolicePursuit(pol.oid, "player", "COLISÃO COM VIATURA");
        }
        continue;
      }

      pol.chaseTimer -= dt;
      const tgtObj = pol.target === "player"
        ? (this.combat.player.deadTimer <= 0 ? pc : null)
        : (pol.target?.alive ? pol.target : null);

      if (!tgtObj || pol.chaseTimer <= 0) {
        pol.state = "parked";
        pol.vx *= 0.4; pol.vz *= 0.4;
        continue;
      }

      // Aggressive Police Pursuit steering, active braking, ram-disengage & reverse unstuck!
      const dx = tgtObj.x - pol.x;
      const dz = tgtObj.z - pol.z;
      const dist = Math.hypot(dx, dz) || 1;
      const tgtSpd = Math.hypot(tgtObj.vx || 0, tgtObj.vz || 0);
      const aimYaw = Math.atan2(dx, dz);
      const err = wrapAngle(aimYaw - pol.yaw);

      pol.unstuckTimer = Math.max(0, (pol.unstuckTimer || 0) - dt);
      pol.disengageTimer = Math.max(0, (pol.disengageTimer || 0) - dt);
      pol.stuckCheckTimer = (pol.stuckCheckTimer || 0) + dt;
      if (pol.stuckCheckTimer >= 0.65) {
        const moved = Math.hypot(pol.x - (pol.stuckCheckX ?? pol.x), pol.z - (pol.stuckCheckZ ?? pol.z));
        pol.stuckCheckX = pol.x;
        pol.stuckCheckZ = pol.z;
        pol.stuckCheckTimer = 0;
        if (pol.unstuckTimer <= 0 && moved < 1.1 && (dist > 26 || Math.abs(err) > 0.4)) {
          pol.unstuckTimer = 0.9;
        }
      }

      const fx = Math.sin(pol.yaw), fz = Math.cos(pol.yaw);
      const fwdSpd = pol.vx * fx + pol.vz * fz;
      let targetSpd = 35.0; // Fast pursuit cruiser (~78 MPH)!
      let desiredSteer = Math.max(-1, Math.min(1, err * 2.3));

      if (pol.unstuckTimer > 0) {
        targetSpd = -11.5;
        desiredSteer = pol.idx % 2 === 0 ? 1 : -1;
      } else if (pol.disengageTimer > 0) {
        const awayErr = wrapAngle(aimYaw + Math.PI + (pol.idx % 2 === 0 ? 0.35 : -0.35) - pol.yaw);
        desiredSteer = Math.max(-1, Math.min(1, awayErr * 2.2));
        targetSpd = 27.0;
      } else if (tgtSpd < 4.5 && dist < 24 && Math.abs(err) < 0.38) {
        // Stationary suspect in range: brake smoothly to open fire or charge if close!
        targetSpd = dist < 14 ? 32.0 : 4.0;
      } else if (Math.abs(err) > 1.25) {
        targetSpd = 14.0;
      }

      pol.steer += (desiredSteer - pol.steer) * Math.min(1, dt * 8.5);
      let acc = 0;
      if (targetSpd >= 0) {
        acc = fwdSpd < targetSpd - 0.8 ? 27.0 : (fwdSpd > targetSpd + 1.5 ? -32.0 : (targetSpd - fwdSpd) * 4.0);
      } else {
        acc = fwdSpd > 1.0 ? -36.0 : (fwdSpd > targetSpd ? -18.5 : 0);
      }
      const newFwd = fwdSpd + (acc - 0.012 * fwdSpd * Math.abs(fwdSpd) - 0.45 * fwdSpd) * dt;
      const rx = Math.cos(pol.yaw), rz = -Math.sin(pol.yaw);
      const lat = (pol.vx * rx + pol.vz * rz) * Math.exp(-5.8 * dt);

      const steerDir = newFwd >= -0.35 ? 1 : -1;
      pol.yaw += pol.steer * steerDir * 2.15 * Math.min(Math.abs(newFwd) / 6.5, 1.0) * dt;
      const nfx = Math.sin(pol.yaw), nfz = Math.cos(pol.yaw);
      const nrx = Math.cos(pol.yaw), nrz = -Math.sin(pol.yaw);
      pol.vx = nfx * newFwd + nrx * lat;
      pol.vz = nfz * newFwd + nrz * lat;
      pol.speed = newFwd;
      pol.x += pol.vx * dt;
      pol.z += pol.vz * dt;

      if (w) {
        pol.x = Math.max(w.min_x + 18, Math.min(w.max_x - 18, pol.x));
        pol.z = Math.max(w.min_z + 18, Math.min(w.max_z - 18, pol.z));
      }
      resolveCarAgainstArenaColliders(pol, pol.radius, 2.0, meta, this.combat.disabledColliderNodes, { isAI: true });

      const gy = this.combat.sampleHeight(pol.x, pol.z);
      const hF = this.combat.sampleHeight(pol.x + nfx * 1.8, pol.z + nfz * 1.8);
      const hB = this.combat.sampleHeight(pol.x - nfx * 1.8, pol.z - nfz * 1.8);
      pol.y = gy;
      pol.pitch += (-Math.atan2(hF - hB, 3.6) - pol.pitch) * Math.min(1, dt * 10);
      pol.root.position.set(pol.x, pol.y, pol.z);
      pol.root.rotation.set(pol.pitch, pol.yaw, pol.roll);

      const wSpin = (pol.speed * dt) / 0.45;
      for (const wn of pol.wheelNodes) wn.rotation.x += wSpin;
      for (const fw of pol.frontWheelNodes) fw.rotation.y = pol.steer * 0.4;

      pol.dustCd -= dt;
      if (Math.abs(pol.speed) > 12 && pol.dustCd <= 0) {
        pol.dustCd = 0.14;
        this.combat.spawnTireDust(pol.x, pol.y, pol.z, pol.yaw, pol.speed, 0.75);
      }

      // Police Cruiser ramming & light pursuit fire!
      if (dist < 4.5) {
        const nx = dx / dist, nz = dz / dist;
        this.combat.audio?.playCarImpact(pol.x, pol.y, pol.z, 18);
        if (pol.target === "player" && this.combat.player.deadTimer <= 0) {
          this.combat.damagePlayer(9, pol.x, pol.z);
          pc.vx = (pc.vx || 0) + nx * 12;
          pc.vz = (pc.vz || 0) + nz * 12;
        } else if (pol.target?.alive) {
          this.combat._applyDamageToEnemy(pol.target, 14, pol.x, pol.z, null, "police", false);
        }
        pol.vx -= nx * 10; pol.vz -= nz * 10;
        pol.disengageTimer = 1.6;
      }

      pol.fireCd -= dt;
      if (pol.fireCd <= 0 && dist < 82 && Math.abs(err) < 0.36) {
        pol.fireCd = 0.55;
        const mgDef = { id: "mg", speed: 165, damage: 4.0, blast: 0, homing: false, gravity: 0 };
        this.combat.spawnProjectile(pol, mgDef, pol.x + nfx * 2.5, pol.y + 1.35, pol.z + nfz * 2.5, pol.yaw, pol.pitch, null, 1.0);
        this.combat.spawnFlipbook("muzzle_mg", pol.x + nfx * 2.5, pol.y + 1.35, pol.z + nfz * 2.5, 0.65, { fps: 30 });
        this.combat.audio?.playWeaponFire("mg", pol.x, pol.y + 1.35, pol.z, false, false);
      }
    }
  }

  // -------------------------------------------------------------------------
  // D. Full Building Collapse (0xFxxx Rubble) & Smashable Desert Props
  // -------------------------------------------------------------------------
  damageDestructibleAt(x, y, z, radius, dmg, owner) {
    for (const dp of this.destructibles) {
      if (dp.destroyed) continue;
      if (Math.hypot(dp.x - x, dp.z - z) < radius + dp.radius) {
        this._damageDestructible(dp, dmg, owner);
      }
    }
    // Check Giant Alien Ant splash!
    if (this.giantAnt && this.giantAnt.alive) {
      if (Math.hypot(this.giantAnt.x - x, this.giantAnt.z - z) < radius + this.giantAnt.radius) {
        this.damageGiantAnt(dmg, owner);
      }
    }
    // Check Police Cruisers splash!
    for (const pol of this.policeUnits) {
      if (pol.state !== "destroyed" && Math.hypot(pol.x - x, pol.z - z) < radius + pol.radius) {
        this.damagePoliceUnit(pol, dmg, owner);
      }
    }
  }

  checkProjectileHit(p) {
    // 1) Giant Alien Ant direct hit!
    const ant = this.giantAnt;
    if (ant && ant.alive) {
      if (Math.hypot(p.x - ant.x, p.z - ant.z) < ant.radius + 1.2 && p.y >= ant.y - 0.5 && p.y <= ant.y + 9.0) {
        this.damageGiantAnt(p.damage, p.owner);
        return true;
      }
    }
    // 2) Police Cruisers direct hit!
    for (const pol of this.policeUnits) {
      if (pol.state === "destroyed" || p.owner === pol) continue;
      if (Math.hypot(p.x - pol.x, p.z - pol.z) < pol.radius + 0.9 && Math.abs(p.y - (pol.y + 1.1)) < 2.2) {
        this.damagePoliceUnit(pol, p.damage, p.owner);
        return true;
      }
    }
    // 3) Destructible Buildings & Smashable Props direct hit!
    for (const dp of this.destructibles) {
      if (dp.destroyed) continue;
      if (Math.hypot(p.x - dp.x, p.z - dp.z) < dp.radius + 0.8 && p.y <= dp.y + Math.max(4.5, dp.radius * 1.4)) {
        this._damageDestructible(dp, p.damage, p.owner);
        return !dp.ram_smash; // heavy buildings stop projectiles; small cacti/signs splinter!
      }
    }
    return false;
  }

  _damageDestructible(dp, dmg, owner) {
    if (dp.destroyed) return;
    dp.curHp -= dmg;
    if (dp.curHp > 0) return;

    dp.destroyed = true;
    dp.respawnTimer = dp.ram_smash ? 48.0 : 95.0;
    dp.node.visible = false;
    if (dp.rubbleNode) dp.rubbleNode.visible = true;
    if (dp.clear_col) this.combat.disabledColliderNodes.add(dp.node_name);

    const isBig = !dp.ram_smash && dp.radius >= 5.5;
    this.combat.audio?.playBuildingCollapse(dp.x, dp.y + 1.5, dp.z, isBig);
    if (dp.kind === "ServiceStation") {
      // Exact ROUTE66.DLL ServiceStation@0x4C80 -> play_3d_2x(SHARED[24])!
      this.combat.audio?.playShared("gas_pump_blast", { mode: "3d_2x", x: dp.x, y: dp.y + 2.0, z: dp.z });
    }
    if (isBig) {
      this.combat.spawnExplosion(dp.x, dp.y + 3.0, dp.z, Math.min(2.4, dp.radius * 0.2), true);
      this.combat.spawnWoodSplinters(dp.x, dp.y + 2.2, dp.z, 12, true);
    } else {
      this.combat.spawnWoodSplinters(dp.x, dp.y + 1.0, dp.z, 7, false, dp.kind.startsWith("Cactus"));
      this.combat.spawnFlipbook("sparks", dp.x, dp.y + 1.1, dp.z, 0.55);
    }

    // Authentic ROUTE66.DLL Stage Event Triggers on specific building destruction!
    if (dp.kind === "DonutShop") {
      this.launchRollingDonut(dp, owner);
      if (owner === "player") this.combat.player.score += 400;
    } else if (dp.kind === "Projectionbooth") {
      this.projectorAlive = false;
      if (this.theatreScreenMat && this.screenTextures[4]) {
        this.theatreScreenMat.map = this.screenTextures[4];
        if (this.theatreScreenMat.emissive) this.theatreScreenMat.emissive.setHex(0x111111);
        this.theatreScreenMat.needsUpdate = true;
      }
      if (owner === "player") {
        this.combat.onPopup("PROJETOR DO DRIVE-IN DESTRUÍDO! (+300)", "#ff9f43");
        this.combat.player.score += 300;
      }
    } else if (dp.kind === "Burger") {
      if (owner === "player") {
        this.combat.onPopup("BURGER GIGANTE DEMOLIDO! (+450)", "#ff9f43");
        this.combat.player.score += 450;
      }
      this.combat.spawnSalvageBurst(dp.x, dp.y + 2.0, dp.z, 2);
    } else if (dp.kind === "Observatory" || dp.kind === "ServiceStation") {
      if (owner === "player") {
        this.combat.onPopup(`${dp.kind.toUpperCase()} EM ESCOMBROS! (+600)`, "#ff8c2b");
        this.combat.player.score += 600;
      }
      this.combat.spawnSalvageBurst(dp.x, dp.y + 2.5, dp.z, 2);
    } else if (owner === "player") {
      this.combat.player.score += dp.ram_smash ? 50 : 175;
    }
  }

  // -------------------------------------------------------------------------
  // E. Per-Frame Master Update
  // -------------------------------------------------------------------------
  update(dt, elapsed, meta, renderMode, nightFactor = 0) {
    // 1) Cycle 3-Frame Animated Route 66 Billboards!
    if (this.adTextures.length >= 2) {
      for (const bb of this.billboards) {
        if (!bb.node.visible) continue;
        bb.timer -= dt;
        if (bb.timer <= 0) {
          bb.timer = 13.5;
          bb.frameIdx = (bb.frameIdx + 1) % this.adTextures.length;
          bb.mat.map = this.adTextures[bb.frameIdx];
          bb.mat.needsUpdate = true;
        }
      }
    }

    // 2) Animate Live 66 Drive-In Movie Countdown Reel (4 -> flash -> 3 -> 2 -> flash)!
    if (this.projectorAlive && this.theatreScreenMat && this.screenTextures.length >= 4) {
      this.screenTimer -= dt;
      if (this.screenTimer <= 0) {
        const order = [0, 1, 2, 1, 3, 1]; // 4, flash, 3, flash, 2, flash!
        this.screenFrameIdx = (this.screenFrameIdx + 1) % order.length;
        const fi = order[this.screenFrameIdx];
        this.screenTimer = fi === 1 ? 0.14 : 0.92;
        this.theatreScreenMat.map = this.screenTextures[fi];
        if (this.theatreScreenMat.emissiveMap) this.theatreScreenMat.emissiveMap = this.screenTextures[fi];
        this.theatreScreenMat.needsUpdate = true;
      }
    }

    // 3) Ram-smashable desert props (Cacti, Fruit Stands, Road Signs, Speakers, Poles, Railings) + respawn!
    const pc = this.combat.getPlayerCar();
    const pSpd = Math.hypot(pc.vx || 0, pc.vz || 0);
    for (const dp of this.destructibles) {
      if (dp.destroyed) {
        // Mission landmarks stay destroyed until a fresh arena is built.
        if (this.combat.quest.active && !dp.ram_smash) continue;
        dp.respawnTimer -= dt;
        if (dp.respawnTimer <= 0) {
          dp.destroyed = false;
          dp.curHp = dp.hp;
          dp.node.visible = true;
          if (dp.rubbleNode) dp.rubbleNode.visible = false;
          if (dp.clear_col) this.combat.disabledColliderNodes.delete(dp.node_name);
          if (dp.kind === "Projectionbooth") this.projectorAlive = true;
          if (dp.donutObj && dp.donutObj.detached) {
            // Re-seat Giant Donut atop rebuilt DonutShop if not still actively rolling!
            const stillRolling = this.rollingDonuts.some((rd) => rd.dp === dp);
            if (!stillRolling) {
              dp.donutObj.detached = false;
              dp.donutObj.node.position.copy(dp.donutObj.origPos);
              dp.donutObj.node.quaternion.copy(dp.donutObj.origQuat);
              dp.donutObj.node.visible = true;
            }
          }
        }
        continue;
      }
      if (dp.ram_smash) {
        if (this.combat.player.deadTimer <= 0 && pSpd > 6.5 && Math.hypot(pc.x - dp.x, pc.z - dp.z) < dp.radius + 1.5) {
          this._damageDestructible(dp, 999, "player");
          continue;
        }
        for (const e of this.combat.enemies) {
          if (e.alive && Math.hypot(e.x - dp.x, e.z - dp.z) < dp.radius + 1.4) {
            this._damageDestructible(dp, 999, e);
            break;
          }
        }
      }
    }

    // 4) Update Giant Alien Ant, Giant Rolling Donuts & Highway Patrol Police Pursuit!
    this._updateGiantAnt(dt, elapsed, renderMode);
    this._updateRollingDonuts(dt);
    this._updatePoliceAndSpeedTraps(dt, elapsed, meta, renderMode, nightFactor);
  }
}
