import * as THREE from "three";

// ---------------------------------------------------------------------------
// Vigilante 8: 2nd Offense — Persistent Ground Decals Engine (Next-Gen Remake)
//   1) Single-Draw-Call Continuous Tire Skidmarks & Drift Burnout Ribbons
//   2) Terrain-Conforming Scorched Blast Craters with Cooling Molten Embers
// ---------------------------------------------------------------------------

const MAX_SKID_SEGS = 900;
const MAX_CRATERS = 44;

function createSkidTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 64, 64);

  // Dual tire tread grooves with feathered alpha edges
  const grad = ctx.createLinearGradient(0, 0, 64, 0);
  grad.addColorStop(0.0, "rgba(18, 15, 13, 0.0)");
  grad.addColorStop(0.18, "rgba(18, 15, 13, 0.85)");
  grad.addColorStop(0.36, "rgba(24, 20, 17, 0.45)");
  grad.addColorStop(0.50, "rgba(18, 15, 13, 0.90)");
  grad.addColorStop(0.64, "rgba(24, 20, 17, 0.45)");
  grad.addColorStop(0.82, "rgba(18, 15, 13, 0.85)");
  grad.addColorStop(1.0, "rgba(18, 15, 13, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  // Subtle horizontal rubber tread blocks
  ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
  for (let y = 0; y < 64; y += 8) {
    ctx.fillRect(10, y, 44, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBlastCraterTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 256, 256);

  // Outer soot ring + deep scorched blast center
  const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 122);
  g.addColorStop(0.0, "rgba(8, 7, 6, 0.96)");
  g.addColorStop(0.32, "rgba(16, 13, 10, 0.88)");
  g.addColorStop(0.62, "rgba(32, 24, 18, 0.48)");
  g.addColorStop(0.86, "rgba(44, 32, 22, 0.14)");
  g.addColorStop(1.0, "rgba(44, 32, 22, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  // Organic radial char streaks & jagged blast cracks
  ctx.save();
  ctx.translate(128, 128);
  for (let i = 0; i < 34; i++) {
    const ang = (i / 34) * Math.PI * 2 + (Math.sin(i * 17.3) * 0.12);
    const len = 58 + ((i * 37) % 58);
    ctx.strokeStyle = i % 3 === 0 ? "rgba(6, 5, 4, 0.72)" : "rgba(28, 21, 15, 0.36)";
    ctx.lineWidth = 2 + (i % 4);
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * 14, Math.sin(ang) * 14);
    ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createEmberRingTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 56);
  g.addColorStop(0.0, "rgba(255, 210, 90, 0.95)");
  g.addColorStop(0.35, "rgba(255, 110, 20, 0.72)");
  g.addColorStop(0.70, "rgba(180, 40, 5, 0.22)");
  g.addColorStop(1.0, "rgba(120, 20, 0, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ArenaDecalSystem {
  constructor(parentGroup, sampleHeight) {
    this.sampleHeight = sampleHeight;
    this.group = new THREE.Group();
    this.group.name = "arena_decals_group";
    parentGroup.add(this.group);

    // 1) Ring-buffered Tire Skidmark Ribbon Mesh (1 draw call for up to 900 quads!)
    this.skidPositions = new Float32Array(MAX_SKID_SEGS * 6 * 3);
    this.skidUvs = new Float32Array(MAX_SKID_SEGS * 6 * 2);
    this.skidColors = new Float32Array(MAX_SKID_SEGS * 6 * 4);
    this.skidGeo = new THREE.BufferGeometry();
    this.skidGeo.setAttribute("position", new THREE.BufferAttribute(this.skidPositions, 3));
    this.skidGeo.setAttribute("uv", new THREE.BufferAttribute(this.skidUvs, 2));
    this.skidGeo.setAttribute("color", new THREE.BufferAttribute(this.skidColors, 4));

    this.skidMat = new THREE.MeshBasicMaterial({
      map: createSkidTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      side: THREE.DoubleSide,
    });
    this.skidMesh = new THREE.Mesh(this.skidGeo, this.skidMat);
    this.skidMesh.frustumCulled = false;
    this.skidMesh.userData.noGTAO = true;
    this.group.add(this.skidMesh);

    this.skidCursor = 0;
    this.skidDirty = false;
    this.prevWheelPos = new Map(); // wheelKey -> { x, y, z, rx, rz }

    // 2) Persistent Scorched Blast Craters Pool
    this.craterTex = createBlastCraterTexture();
    this.emberTex = createEmberRingTexture();
    this.craters = [];
  }

  clear() {
    this.skidPositions.fill(0);
    this.skidColors.fill(0);
    this.skidGeo.attributes.position.needsUpdate = true;
    this.skidGeo.attributes.color.needsUpdate = true;
    this.skidCursor = 0;
    this.prevWheelPos.clear();

    for (const cr of this.craters) {
      this.group.remove(cr.mesh);
      cr.mesh.geometry.dispose();
      cr.mesh.material.dispose();
      if (cr.emberMesh) {
        this.group.remove(cr.emberMesh);
        cr.emberMesh.geometry.dispose();
        cr.emberMesh.material.dispose();
      }
    }
    this.craters = [];
  }

  setVisible(visible) {
    this.group.visible = visible;
  }

  /**
   * Lay continuous terrain-hugging tire skidmarks beneath rear left & right tires.
   */
  updateCarSkids(entityKey, car, active, intensity = 0.75, halfTrack = 1.05, rearOffset = 1.38) {
    if (!active || !this.group.visible) {
      this.prevWheelPos.delete(`${entityKey}_L`);
      this.prevWheelPos.delete(`${entityKey}_R`);
      return;
    }

    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    const rx = Math.cos(car.yaw);
    const rz = -Math.sin(car.yaw);

    for (const side of [-1, 1]) {
      const k = `${entityKey}_${side < 0 ? "R" : "L"}`;
      const wx = car.x - fx * rearOffset + rx * side * halfTrack;
      const wz = car.z - fz * rearOffset + rz * side * halfTrack;
      const wy = this.sampleHeight(wx, wz, car.y) + 0.055;

      const prev = this.prevWheelPos.get(k);
      if (!prev) {
        this.prevWheelPos.set(k, { x: wx, y: wy, z: wz, rx, rz });
        continue;
      }

      const dist = Math.hypot(wx - prev.x, wz - prev.z);
      if (dist < 0.45) continue;
      if (dist > 6.5) {
        // Teleported / jumped — break ribbon cleanly
        this.prevWheelPos.set(k, { x: wx, y: wy, z: wz, rx, rz });
        continue;
      }

      this._emitSkidQuad(prev.x, prev.y, prev.z, prev.rx, prev.rz, wx, wy, wz, rx, rz, Math.min(0.82, intensity));
      this.prevWheelPos.set(k, { x: wx, y: wy, z: wz, rx, rz });
    }
  }

  _emitSkidQuad(x0, y0, z0, rx0, rz0, x1, y1, z1, rx1, rz1, alpha) {
    const hw = 0.24;
    const baseV = this.skidCursor * 6;
    const p = this.skidPositions;
    const u = this.skidUvs;
    const c = this.skidColors;

    const a0x = x0 - rx0 * hw, a0z = z0 - rz0 * hw;
    const b0x = x0 + rx0 * hw, b0z = z0 + rz0 * hw;
    const a1x = x1 - rx1 * hw, a1z = z1 - rz1 * hw;
    const b1x = x1 + rx1 * hw, b1z = z1 + rz1 * hw;

    const verts = [
      [a0x, y0, a0z, 0, 0],
      [b0x, y0, b0z, 1, 0],
      [a1x, y1, a1z, 0, 1],
      [b0x, y0, b0z, 1, 0],
      [b1x, y1, b1z, 1, 1],
      [a1x, y1, a1z, 0, 1],
    ];
    for (let i = 0; i < 6; i++) {
      const vi = baseV + i;
      p[vi * 3 + 0] = verts[i][0];
      p[vi * 3 + 1] = verts[i][1];
      p[vi * 3 + 2] = verts[i][2];
      u[vi * 2 + 0] = verts[i][3];
      u[vi * 2 + 1] = verts[i][4];
      c[vi * 4 + 0] = 0.08;
      c[vi * 4 + 1] = 0.07;
      c[vi * 4 + 2] = 0.06;
      c[vi * 4 + 3] = alpha;
    }

    this.skidCursor = (this.skidCursor + 1) % MAX_SKID_SEGS;
    this.skidDirty = true;
  }

  /**
   * Project a terrain-conforming scorched blast crater + cooling molten ember ring onto hills & roads!
   */
  spawnBlastCrater(x, z, radius = 4.2, emberColorHex = 0xff6a1a) {
    if (!this.group.visible) return;
    const rad = Math.max(2.2, Math.min(13.5, radius));
    const segs = 4;
    const yaw = Math.random() * Math.PI * 2;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    const buildConformingPlane = (r, lift) => {
      const geo = new THREE.PlaneGeometry(r * 2, r * 2, segs, segs);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const lx = pos.getX(i);
        const lz = pos.getZ(i);
        const wx = x + lx * cosY - lz * sinY;
        const wz = z + lx * sinY + lz * cosY;
        const wy = this.sampleHeight(wx, wz) + lift;
        pos.setXYZ(i, wx, wy, wz);
      }
      pos.needsUpdate = true;
      geo.computeBoundingSphere();
      return geo;
    };

    const mat = new THREE.MeshBasicMaterial({
      map: this.craterTex,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(buildConformingPlane(rad, 0.065), mat);
    mesh.userData.noGTAO = true;
    this.group.add(mesh);

    // Incandescent molten ember glow inside the fresh crater that cools over 4.5s!
    const eMat = new THREE.MeshBasicMaterial({
      map: this.emberTex,
      color: emberColorHex,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    const emberMesh = new THREE.Mesh(buildConformingPlane(rad * 0.72, 0.09), eMat);
    emberMesh.userData.noGTAO = true;
    this.group.add(emberMesh);

    this.craters.push({ mesh, emberMesh, age: 0, emberLife: 4.8 });

    // Recycle oldest crater when pool exceeds MAX_CRATERS
    while (this.craters.length > MAX_CRATERS) {
      const old = this.craters.shift();
      this.group.remove(old.mesh);
      old.mesh.geometry.dispose();
      old.mesh.material.dispose();
      if (old.emberMesh) {
        this.group.remove(old.emberMesh);
        old.emberMesh.geometry.dispose();
        old.emberMesh.material.dispose();
      }
    }
  }

  update(dt) {
    if (this.skidDirty) {
      this.skidGeo.attributes.position.needsUpdate = true;
      this.skidGeo.attributes.uv.needsUpdate = true;
      this.skidGeo.attributes.color.needsUpdate = true;
      this.skidDirty = false;
    }

    for (let i = 0; i < this.craters.length; i++) {
      const cr = this.craters[i];
      cr.age += dt;
      if (cr.emberMesh) {
        const t = cr.age / cr.emberLife;
        if (t >= 1.0) {
          this.group.remove(cr.emberMesh);
          cr.emberMesh.geometry.dispose();
          cr.emberMesh.material.dispose();
          cr.emberMesh = null;
        } else {
          cr.emberMesh.material.opacity = 0.88 * (1 - t) * (1 - t);
        }
      }
    }
  }
}
