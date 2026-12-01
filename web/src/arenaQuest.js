import * as THREE from "three";

export class ArenaQuestSystem {
  constructor(combat) {
    this.combat = combat;
    this.state = { active: false, completed: false, failed: false, elapsed: 0, items: [] };
  }

  clearItems() {
    for (const item of this.state.items) {
      this.combat.combatGroup.remove(item.group);
      item.group.traverse((node) => {
        if (!node.userData?.ownedDispose) return;
        node.geometry?.dispose();
        node.material?.dispose();
      });
    }
    this.state.items = [];
  }

  setMode(mode) {
    const c = this.combat;
    c.audio?.stopOutcomeVoice?.();
    const meta = c.getArenaMeta();
    const active = mode === 'quest';
    const factionIndex = Math.floor(c.getPlayerVehicleIndex() / 6);
    const definition = meta?.quest_definitions?.factions[factionIndex];
    const records = [...(meta?.quest_objects?.gas_cans || []), ...(meta?.quest_objects?.bombs || [])];
    if (active && (!definition || definition.object_ids.some((id) => !records.some((r) => r.oid === id)))) {
      throw new Error('Dados da Quest incompletos. Execute tools/extract_quests.py.');
    }
    this.clearItems();
    c.gameMode = active ? 'quest' : 'ffa';
    this.state = {
      active, completed: false, failed: false, failureReason: '', elapsed: 0, items: [],
      faction: definition?.name, kind: definition?.kind, collected: 0, required: definition?.required || 0,
      enemiesDefeated: 0, enemiesTotal: c.enemies.length,
      observatoryAlive: true, stationsDestroyed: 0, stationsTotal: 2,
      destroyedStations: new Set(),
      policeClear: false, meteorCd: 5.5,
      briefing: meta?.quest_definitions?.pilots[c.getPlayerVehicleIndex()]?.briefing || 'Este piloto não possui briefing no QUEST.BIN.',
      objectives: definition?.objectives || '',
    };
    c.resetPlayerLoadout();
    const pc = c.getPlayerCar();
    const spawn = meta?.spawns?.[0];
    if (spawn) Object.assign(pc, { x: spawn.x, y: c.sampleHeight(spawn.x, spawn.z), z: spawn.z,
      yaw: spawn.yaw || 0, vx: 0, vy: 0, vz: 0, speed: 0 });
    if (active) {
      c.player.kills = 0;
      c.player.score = 0;
      for (const id of definition.object_ids) this.spawnBeacon(definition.kind, records.find((r) => r.oid === id));
      c.onPopup(`★ QUEST ${definition.name.toUpperCase()} INICIADA ★`, '#ffd369');
      c.onKillFeed('COLETE OS ITENS, CUMPRA O OBJETIVO DA FACÇÃO E ELIMINE OS RIVAIS.', '#ffd369');
    } else {
      for (const enemy of c.enemies) if (!enemy.alive) enemy.respawnTimer = 2;
      c.onPopup('MODO FREE-FOR-ALL ATIVADO!', '#27d3c6');
    }
    c.player.hudDirty = true;
  }

  finish(success, reason = '') {
    const q = this.state;
    if (!q.active || q.completed || q.failed) return;
    q.completed = success;
    q.failed = !success;
    q.failureReason = reason;
    const c = this.combat;
    if (success) {
      c.player.score += 5000;
      c.progressStore?.completeQuest(c.getPlayerVehicleIndex(), q.elapsed);
      c.audio?.playWhammy();
      c.onPopup('★ QUEST COMPLETA! +5000 PTS ★', '#51ff9a');
    } else {
      c.onPopup(`QUEST ENCERRADA: ${reason}`, '#ff4757', true);
    }
    c.audio?.stopAllArenaLoops();
    c.audio?.playOutcomeVoice?.(c.getPlayerVehicleIndex(), success);
    c.player.hudDirty = true;
  }

  update(dt, elapsed, meta) {
    const c = this.combat;
    const q = this.state;
    if (!q.active || q.completed || q.failed) return;
    q.elapsed += dt;
    const pc = c.getPlayerCar();
    const observatory = c.events.destructibles.find((d) => d.kind === 'Observatory');
    // A missing landmark must never silently satisfy a protection objective.
    q.observatoryAlive = Boolean(observatory && !observatory.destroyed);
    const stations = c.events.destructibles.filter((d) => d.kind === 'ServiceStation');
    for (const station of stations) if (station.destroyed) q.destroyedStations.add(station.node_name || station);
    q.stationsDestroyed = q.destroyedStations.size;
    q.policeClear = !c.events.policeUnits.some((p) => p.state === 'chasing' && p.target === 'player');
    if (c.player.hp <= 0 || c.player.deadTimer > 0) {
      this.finish(false, 'VEÍCULO DESTRUÍDO');
      return;
    }
    if (q.kind === 'briefcase' && !q.observatoryAlive) {
      this.finish(false, 'OBSERVATÓRIO DESTRUÍDO');
      return;
    }
    for (const item of q.items) {
      if (item.collected) continue;
      item.body.rotation.y += dt * 2.4;
      item.body.position.y = 1.35 + Math.sin(elapsed * 4 + item.x) * 0.25;
      item.ring.rotation.z += dt * 1.8;
      if (Math.hypot(pc.x - item.x, pc.z - item.z) < 5.2 && Math.abs(pc.y - item.y) < 4.8) {
        item.collected = true;
        item.group.visible = false;
        q.collected++;
        c.player.score += 400;
        c.player.hudDirty = true;
        c.audio?.playPickup('green_special');
        c.onPopup(`ITEM COLETADO (${q.collected}/${q.required}) +400`, '#ffd369');
      }
    }
    const meteors = meta.quest_objects?.meteors || [];
    q.meteorCd -= dt;
    if (meteors.length && q.meteorCd <= 0) {
      q.meteorCd = 7.5 + Math.random() * 5;
      const m = meteors[Math.floor(Math.random() * meteors.length)];
      c.spawnBeamFX(m.x + 16, m.y + 68, m.z + 16, m.x, m.y + 0.5, m.z, 0xff7b29, 0.52, 0.55);
      c.spawnExplosion(m.x, m.y + 0.8, m.z, 1.75, false, 0xff7b29, 'fire');
      c.applySplashDamage(m.x, m.y + 0.8, m.z, 13, 26, null, null, 'meteor', false, { extraKnockback: 1.8 });
      if (q.failed) return;
    }
    const factionObjective = q.kind === 'briefcase' ? q.observatoryAlive
      : q.kind === 'bomb' ? stations.length >= q.stationsTotal && q.stationsDestroyed >= q.stationsTotal
      : q.policeClear;
    if (c.player.hp > 0 && factionObjective && q.collected >= q.required &&
        q.enemiesTotal > 0 && q.enemiesDefeated >= q.enemiesTotal) this.finish(true);
  }

  spawnBeacon(kind, rec) {
    const group = new THREE.Group();
    const isGas = kind === "gas";
    const isBrief = kind === "briefcase";
    const color = isGas ? 0xffb300 : isBrief ? 0x38e2ff : 0xff3b30;
    // Authentic native PS1 3D Quest Prop from ROUTE66 XOBF[1] (GasCan p[21], Bomb p[22], Briefcase p[20])!
    const tmplKey = isGas ? "gascan" : isBrief ? "briefcase" : "bomb";
    const tmpl = this.combat.questItemTemplates[tmplKey];
    let body;
    if (tmpl) {
      body = tmpl.clone(true);
      body.scale.setScalar(1.55);
    } else {
      body = isGas
        ? new THREE.Mesh(
            new THREE.BoxGeometry(1.15, 1.45, 0.72),
            new THREE.MeshStandardMaterial({ color: 0xe63928, emissive: 0x661a08, roughness: 0.35, metalness: 0.3 })
          )
        : new THREE.Mesh(
            new THREE.OctahedronGeometry(0.95, 1),
            new THREE.MeshStandardMaterial({ color: 0x2a2d34, emissive: 0xff3b30, emissiveIntensity: 0.65, roughness: 0.3, metalness: 0.7 })
          );
      body.userData.ownedDispose = true;
    }
    body.position.y = 1.4;
    group.add(body);

    // Tall vertical light beacon so Quest targets are readable across Meteor Crater!
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.72, 22, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    beam.position.y = 11.2;
    beam.userData.noGTAO = true;
    beam.userData.ownedDispose = true;
    group.add(beam);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.3, 1.9, 24),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.16;
    ring.userData.noGTAO = true;
    ring.userData.ownedDispose = true;
    group.add(ring);

    const gy = Number.isFinite(rec.y) ? rec.y : this.combat.sampleHeight(rec.x, rec.z);
    group.position.set(rec.x, gy, rec.z);
    this.combat.combatGroup.add(group);
    this.state.items.push({ kind, x: rec.x, y: gy, z: rec.z, collected: false, group, body, ring });
  }
}
