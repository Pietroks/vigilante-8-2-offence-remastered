import * as THREE from "three";
import { createVolumetricBeamMaterial } from "./arenaGraphics.js";

// ---------------------------------------------------------------------------
// Vigilante 8: 2nd Offense — Pillar 4: Living Meteor Crater & High-Poly Landmarks
//   1) Observatory: High-Poly Brushed-Steel Opening Dome + Sliding Twin Shutters +
//      Illuminated Launch Chamber + Elevating Brass/Steel Cannon + Reflective Glass + Radar
//   2) Service Station #1 & #2: Reflective Showroom Glass + Illuminated Interior +
//      Neon Route 66 Canopy + 6 Destructible 1950s Gas Pumps with Chain-Reaction Blasts!
//   3) Super Donuts #1 & #2: Wrap-Around Reflective Diner Glass + Glowing Interior +
//      Pink/Cyan Neon Trim + High-Poly Glossy Glazed Giant Donut w/ 3D Sprinkles!
//   4) 66 Drive-In Theatre & Projection Booth: Art-Deco Chasing Marquee Bulbs +
//      True Booth-to-Screen Multi-Layer Volumetric Projector Shaft, Dust Motes & Cinema SpotLight!
//   5) Living Desert World: GPU-Instanced Wind-Swaying Sagebrush (340), Stratified Boulders (220),
//      Ribbed Saguaro Cacti (64), Rolling Tumbleweeds (14), & Wind-Swaying Highway Signs!
// ---------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createNeonSignTexture(title, subtitle, bgHex, borderHex, textHex, accentHex) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext("2d");

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 128);

  // Retro neon outer border tube
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 8;
  ctx.shadowColor = borderHex;
  ctx.shadowBlur = 18;
  ctx.strokeRect(10, 10, 492, 108);

  // Main neon lettering
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = textHex;
  ctx.shadowColor = textHex;
  ctx.shadowBlur = 16;
  ctx.font = "900 50px 'Impact', 'Arial Black', sans-serif";
  ctx.fillText(title, 256, subtitle ? 52 : 66);

  if (subtitle) {
    ctx.fillStyle = accentHex;
    ctx.shadowColor = accentHex;
    ctx.shadowBlur = 12;
    ctx.font = "700 22px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(subtitle, 256, 96);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createInteriorBackdropTexture(kind) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext("2d");

  if (kind === "diner") {
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0.0, "#3b2316");
    g.addColorStop(0.35, "#784928");
    g.addColorStop(0.68, "#4a2a19");
    g.addColorStop(1.0, "#24140d");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 128);
    // Warm pendant ceiling lamps
    for (const lx of [48, 128, 208]) {
      const lg = ctx.createRadialGradient(lx, 26, 2, lx, 26, 38);
      lg.addColorStop(0, "rgba(255, 240, 190, 0.98)");
      lg.addColorStop(0.45, "rgba(255, 180, 90, 0.45)");
      lg.addColorStop(1, "rgba(255, 140, 50, 0)");
      ctx.fillStyle = lg;
      ctx.fillRect(lx - 40, 0, 80, 72);
    }
    // Red vinyl diner booths & chrome counter
    ctx.fillStyle = "#8a2228";
    ctx.fillRect(14, 78, 56, 46);
    ctx.fillRect(186, 78, 56, 46);
    ctx.fillStyle = "#c8b8a4";
    ctx.fillRect(78, 86, 100, 10);
    ctx.fillStyle = "#3a1d14";
    ctx.fillRect(78, 96, 100, 32);
  } else if (kind === "station") {
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0.0, "#2d2a22");
    g.addColorStop(0.3, "#5d523d");
    g.addColorStop(1.0, "#211d18");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 128);
    // Overhead fluorescent strips
    ctx.fillStyle = "#fff5d8";
    ctx.fillRect(28, 14, 74, 8);
    ctx.fillRect(154, 14, 74, 8);
    // Oil shelves & service counter
    ctx.fillStyle = "#4d3524";
    ctx.fillRect(16, 48, 92, 34);
    ctx.fillStyle = "#c4452b";
    for (let x = 22; x < 100; x += 14) ctx.fillRect(x, 54, 9, 10);
    ctx.fillStyle = "#2b7a9b";
    for (let x = 22; x < 100; x += 14) ctx.fillRect(x, 68, 9, 10);
    ctx.fillStyle = "#8f8574";
    ctx.fillRect(128, 76, 112, 12);
    ctx.fillStyle = "#332c25";
    ctx.fillRect(128, 88, 112, 40);
  } else {
    // Observatory illuminated science control room
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0.0, "#0b1a2a");
    g.addColorStop(0.5, "#15324a");
    g.addColorStop(1.0, "#09131e");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 128);
    // Glowing radar consoles & screens
    ctx.fillStyle = "#32e8ff";
    ctx.fillRect(24, 52, 48, 28);
    ctx.fillStyle = "#39ff88";
    ctx.fillRect(92, 46, 72, 34);
    ctx.fillStyle = "#ffaa33";
    ctx.fillRect(184, 54, 48, 26);
    // Grid lines on central monitor
    ctx.strokeStyle = "rgba(8, 30, 20, 0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(128, 63, 12, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createScrubLeafTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 128, 128);

  // Branching Arizona sagebrush twigs & dry olive-ochre foliage clusters
  ctx.lineCap = "round";
  for (let i = 0; i < 16; i++) {
    const a = -Math.PI * 0.92 + (i / 15) * Math.PI * 0.84;
    const len = 46 + ((i * 29) % 44);
    const x1 = 64 + Math.cos(a) * len;
    const y1 = 118 + Math.sin(a) * len;
    ctx.strokeStyle = i % 2 === 0 ? "#8f7a5b" : "#a48e6c";
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(64, 120);
    ctx.quadraticCurveTo(64 + Math.cos(a) * len * 0.45, 112 + Math.sin(a) * len * 0.55, x1, y1);
    ctx.stroke();

    // Leafy desert scrub tufts along each branch
    for (let k = 0; k < 5; k++) {
      const t = 0.38 + k * 0.16;
      const lx = 64 + (x1 - 64) * t + Math.sin(i * 5 + k * 9) * 8;
      const ly = 118 + (y1 - 118) * t + Math.cos(i * 3 + k * 7) * 6;
      ctx.fillStyle = (i + k) % 3 === 0 ? "#b8b682" : (i + k) % 3 === 1 ? "#c9c496" : "#d4c28e";
      ctx.beginPath();
      ctx.arc(lx, ly, 6.5 + ((i + k) % 4), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCrossedBushGeometry() {
  // 3 intersecting angled quads forming a lush volumetric desert sagebrush cluster!
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const angles = [0, Math.PI / 3, (2 * Math.PI) / 3];
  const w = 0.88;
  const h = 1.25;

  for (let i = 0; i < angles.length; i++) {
    const ca = Math.cos(angles[i]);
    const sa = Math.sin(angles[i]);
    const base = i * 4;
    positions.push(
      -w * ca, 0, -w * sa,
       w * ca, 0,  w * sa,
       w * ca, h,  w * sa,
      -w * ca, h, -w * sa
    );
    for (let k = 0; k < 4; k++) normals.push(0, 1, 0);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function createSaguaroBarkTextures() {
  const sz = 256;
  const colC = document.createElement("canvas");
  colC.width = sz;
  colC.height = sz;
  const colCtx = colC.getContext("2d");

  const nrmC = document.createElement("canvas");
  nrmC.width = sz;
  nrmC.height = sz;
  const nrmCtx = nrmC.getContext("2d");

  const colImg = colCtx.createImageData(sz, sz);
  const nrmImg = nrmCtx.createImageData(sz, sz);
  const cd = colImg.data;
  const nd = nrmImg.data;

  const ribs = 12;
  for (let y = 0; y < sz; y++) {
    const v = y / sz;
    const woodyBase = Math.max(0, 1.0 - v * 4.5);
    for (let x = 0; x < sz; x++) {
      const u = x / sz;
      const ribPhase = u * Math.PI * 2 * ribs;
      const rib = Math.cos(ribPhase); // +1 on ridge crest, -1 in valley
      const dRib = -Math.sin(ribPhase);

      // Deterministic cellular speckles & spine areole dots along ridge crests
      const h1 = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const grain = (h1 - Math.floor(h1)) - 0.5;
      const areoleGridY = (y % 18) < 3;
      const isSpineDot = rib > 0.86 && areoleGridY;

      // Muted desert olive-green Saguaro albedo (multiplied by instance tint!)
      let r = 136 + rib * 24 + grain * 18;
      let g = 152 + rib * 26 + grain * 18;
      let b = 104 + rib * 14 + grain * 12;

      // Woody scarred bark near the root base
      r = r * (1 - woodyBase * 0.45) + 128 * woodyBase * 0.45;
      g = g * (1 - woodyBase * 0.45) + 106 * woodyBase * 0.45;
      b = b * (1 - woodyBase * 0.45) + 78 * woodyBase * 0.45;

      if (isSpineDot) {
        r = 198;
        g = 188;
        b = 156;
      }

      const idx = (y * sz + x) * 4;
      cd[idx + 0] = Math.max(0, Math.min(255, r));
      cd[idx + 1] = Math.max(0, Math.min(255, g));
      cd[idx + 2] = Math.max(0, Math.min(255, b));
      cd[idx + 3] = 255;

      // Normal perturbation matching ribs & spine ridges
      const nx = Math.max(-1, Math.min(1, dRib * 0.62 + grain * 0.16));
      const ny = Math.max(-1, Math.min(1, (isSpineDot ? 0.35 : 0.0) + grain * 0.14));
      const nz = Math.sqrt(Math.max(0.05, 1.0 - nx * nx - ny * ny));
      nd[idx + 0] = Math.round((nx * 0.5 + 0.5) * 255);
      nd[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nd[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nd[idx + 3] = 255;
    }
  }

  colCtx.putImageData(colImg, 0, 0);
  nrmCtx.putImageData(nrmImg, 0, 0);

  const albedo = new THREE.CanvasTexture(colC);
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = 4;

  const normal = new THREE.CanvasTexture(nrmC);
  normal.wrapS = THREE.RepeatWrapping;
  normal.wrapT = THREE.RepeatWrapping;
  normal.anisotropy = 4;

  return { albedo, normal };
}

function createDryGrassTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 128, 128);
  ctx.lineCap = "round";

  const blades = [
    "#cbb87e", "#dcc88e", "#b4ac76", "#e5d29c", "#a99d68", "#d2be84",
  ];
  for (let i = 0; i < 24; i++) {
    const startX = 28 + ((i * 37) % 72);
    const lean = ((i * 53) % 64) - 32;
    const topY = 14 + ((i * 29) % 52);
    ctx.strokeStyle = blades[i % blades.length];
    ctx.lineWidth = 2.2 + (i % 2) * 0.9;
    ctx.beginPath();
    ctx.moveTo(startX, 126);
    ctx.quadraticCurveTo(startX + lean * 0.35, 72 + topY * 0.3, startX + lean, topY);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0.0, "rgba(18, 11, 6, 0.85)");
  g.addColorStop(0.42, "rgba(22, 14, 8, 0.56)");
  g.addColorStop(0.75, "rgba(26, 17, 10, 0.18)");
  g.addColorStop(1.0, "rgba(26, 17, 10, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRoadsideGrassTuftGeometry() {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const angles = [0.15, Math.PI / 3 + 0.1, (2 * Math.PI) / 3 + 0.2];
  const w = 0.64;
  const h = 0.72;

  for (let i = 0; i < angles.length; i++) {
    const ca = Math.cos(angles[i]);
    const sa = Math.sin(angles[i]);
    const base = i * 4;
    positions.push(
      -w * ca, 0, -w * sa,
       w * ca, 0,  w * sa,
       w * ca, h,  w * sa,
      -w * ca, h, -w * sa
    );
    for (let k = 0; k < 4; k++) normals.push(0, 1, 0);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function createSculptedBoulderGeometry() {
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Stratified Arizona sandstone mesa terraces + flat seating
    const n1 = Math.sin(x * 3.1 + y * 5.2) * Math.cos(z * 2.9 - y * 4.1);
    const strata = Math.sin(y * 9.5) * 0.085 + Math.sin(y * 19.0) * 0.032;
    const scale = 0.90 + n1 * 0.19 + strata;
    let ny = y < 0 ? y * 0.56 : y * 0.78;
    // Mesa flat-top bevel on upper rock crowns
    if (ny > 0.58) ny = 0.58 + (ny - 0.58) * 0.25;
    const fx = x * scale * 1.18;
    const fy = ny * scale;
    const fz = z * scale * 1.06;
    pos.setXYZ(i, fx, fy, fz);

    // Continuous tri-projected rock strata UV mapping
    const az = Math.atan2(fz, fx) / (Math.PI * 2) + 0.5;
    uvs[i * 2 + 0] = az * 1.5;
    uvs[i * 2 + 1] = fy * 0.75 + 0.5;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function createMergedGeometry(geos, includeColor = false) {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = includeColor ? new Float32Array(totalVerts * 3) : null;
  const idx = new Uint32Array(totalIdx);
  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    const c = includeColor ? g.attributes.color : null;
    for (let i = 0; i < p.count; i++) {
      pos[(vOff + i) * 3 + 0] = p.getX(i);
      pos[(vOff + i) * 3 + 1] = p.getY(i);
      pos[(vOff + i) * 3 + 2] = p.getZ(i);
      if (n) {
        norm[(vOff + i) * 3 + 0] = n.getX(i);
        norm[(vOff + i) * 3 + 1] = n.getY(i);
        norm[(vOff + i) * 3 + 2] = n.getZ(i);
      }
      if (u) {
        uv[(vOff + i) * 2 + 0] = u.getX(i);
        uv[(vOff + i) * 2 + 1] = u.getY(i);
      }
      if (col) {
        col[(vOff + i) * 3 + 0] = c ? c.getX(i) : 1.0;
        col[(vOff + i) * 3 + 1] = c ? c.getY(i) : 1.0;
        col[(vOff + i) * 3 + 2] = c ? c.getZ(i) : 1.0;
      }
    }
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) idx[iOff + i] = g.index.getX(i) + vOff;
      iOff += g.index.count;
    } else {
      for (let i = 0; i < p.count; i++) idx[iOff + i] = vOff + i;
      iOff += p.count;
    }
    vOff += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(norm, 3));
  out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

function createHighPolySaguaroGeometry() {
  const parts = [];
  const addRibbedCyl = (rBot, rTop, h, segs, x, y, z, rotZ = 0) => {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, segs, 5);
    const p = g.attributes.position;
    const u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i);
      const py = p.getY(i);
      const pz = p.getZ(i);
      const ang = Math.atan2(pz, px);
      const rib = 1.0 + Math.cos(ang * 12.0) * 0.115;
      p.setX(i, px * rib);
      p.setZ(i, pz * rib);
      if (u) {
        u.setXY(i, ang / (Math.PI * 2) + 0.5, (py / h + 0.5));
      }
    }
    g.computeVertexNormals();
    if (rotZ) g.rotateZ(rotZ);
    g.translate(x, y, z);
    parts.push(g);
  };
  const addCap = (r, x, y, z) => {
    const g = new THREE.SphereGeometry(r, 14, 8);
    g.translate(x, y, z);
    parts.push(g);
  };

  // Main deeply-ribbed 12-flute Saguaro trunk
  addRibbedCyl(0.39, 0.34, 4.4, 24, 0, 2.2, 0);
  addCap(0.34, 0, 4.4, 0);
  // Left curved arm
  addRibbedCyl(0.24, 0.23, 0.88, 16, 0.56, 2.15, 0, Math.PI * 0.42);
  addCap(0.24, 0.94, 2.28, 0);
  addRibbedCyl(0.24, 0.21, 1.45, 16, 0.96, 3.0, 0);
  addCap(0.21, 0.96, 3.72, 0);
  // Right curved arm (slightly higher)
  addRibbedCyl(0.23, 0.22, 0.78, 16, -0.52, 2.7, 0, -Math.PI * 0.42);
  addCap(0.23, -0.86, 2.82, 0);
  addRibbedCyl(0.23, 0.20, 1.18, 16, -0.88, 3.42, 0);
  addCap(0.20, -0.88, 4.02, 0);

  return createMergedGeometry(parts);
}

function createGuardRailGeometry() {
  const parts = [];
  // Corrugated W-beam rail (5.2m long, 0.34m tall, 0.14m deep)
  const rail = new THREE.BoxGeometry(0.14, 0.34, 5.2);
  rail.translate(0, 0.68, 0);
  parts.push(rail);
  // Two galvanized H-posts anchored cleanly into the road shoulder
  for (const pz of [-1.75, 1.75]) {
    const post = new THREE.BoxGeometry(0.16, 0.95, 0.16);
    post.translate(0.08, 0.40, pz);
    parts.push(post);
  }
  return createMergedGeometry(parts);
}

function createReflectorMilepostGeometry() {
  const colorBox = (geo, r, g, b) => {
    const cnt = geo.attributes.position.count;
    const cols = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) {
      cols[i * 3 + 0] = r;
      cols[i * 3 + 1] = g;
      cols[i * 3 + 2] = b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    return geo;
  };
  const post = colorBox(new THREE.BoxGeometry(0.16, 1.05, 0.12), 0.84, 0.80, 0.72);
  post.translate(0, 0.48, 0);
  const reflector = colorBox(new THREE.BoxGeometry(0.18, 0.18, 0.14), 1.0, 0.56, 0.10);
  reflector.translate(0, 0.86, 0);
  return createMergedGeometry([post, reflector], true);
}

function createTumbleweedMesh(mat) {
  const parts = [];
  for (let i = 0; i < 9; i++) {
    const t = new THREE.TorusGeometry(0.62 + (i % 3) * 0.14, 0.032, 5, 14);
    t.rotateX(i * 1.17);
    t.rotateY(i * 0.79);
    t.rotateZ(i * 0.53);
    parts.push(t);
  }
  const mesh = new THREE.Mesh(createMergedGeometry(parts), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  return mesh;
}

function mergeStaticTrimGroup(rootGroup, skipNodes = null, trackFn = null) {
  rootGroup.updateMatrixWorld(true);
  const invRoot = rootGroup.matrixWorld.clone().invert();
  const relMat = new THREE.Matrix4();
  const skip = skipNodes instanceof Set ? skipNodes : new Set(skipNodes || []);

  const isSkipped = (obj) => {
    for (let cur = obj; cur && cur !== rootGroup; cur = cur.parent) {
      if (skip.has(cur)) return true;
    }
    return false;
  };

  const buckets = new Map();
  const toVisit = [];
  rootGroup.traverse((obj) => {
    if (obj === rootGroup || !obj.isMesh || obj.isInstancedMesh) return;
    if (isSkipped(obj)) return;
    const m = obj.material;
    if (!m || Array.isArray(m) || m.transparent || m.blending !== THREE.NormalBlending) return;
    toVisit.push(obj);
  });

  for (const mesh of toVisit) {
    const m = mesh.material;
    const key = `${m.uuid}:${mesh.castShadow ? 1 : 0}:${mesh.receiveShadow ? 1 : 0}:${mesh.userData?.noGTAO ? 1 : 0}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(mesh);
  }

  for (const meshes of buckets.values()) {
    if (meshes.length < 2) continue;
    const first = meshes[0];
    const geos = [];
    for (const mesh of meshes) {
      const g = mesh.geometry.clone();
      relMat.multiplyMatrices(invRoot, mesh.matrixWorld);
      g.applyMatrix4(relMat);
      geos.push(g);
      mesh.removeFromParent();
    }
    const mergedGeo = createMergedGeometry(geos);
    if (trackFn) trackFn(mergedGeo);
    const mergedMesh = new THREE.Mesh(mergedGeo, first.material);
    mergedMesh.castShadow = first.castShadow;
    mergedMesh.receiveShadow = first.receiveShadow;
    if (first.userData?.noGTAO) mergedMesh.userData.noGTAO = true;
    rootGroup.add(mergedMesh);
  }
}

function applyFoliageWrapLighting(mat, windTimeUniform, maxHeight, gustSpeed, gustAmp, zFactor, wrapTint, cacheKey) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uWindTime;\nvarying float vFoliageHeight;")
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `
        #include <begin_vertex>
        {
          float swayMask = clamp(position.y / ${maxHeight.toFixed(2)}, 0.0, 1.0);
          vFoliageHeight = swayMask;
          float phase = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.11;
          float gust = sin(uWindTime * ${gustSpeed.toFixed(2)} + phase) * ${gustAmp.toFixed(3)} + sin(uWindTime * ${(gustSpeed * 2.05).toFixed(2)} + phase * 1.7) * ${(gustAmp * 0.32).toFixed(3)};
          transformed.x += gust * swayMask * swayMask;
          transformed.z += gust * ${zFactor.toFixed(2)} * swayMask * swayMask;
        }
        `
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vFoliageHeight;")
      .replace(
        "#include <normal_fragment_begin>",
        /* glsl */ `
        #include <normal_fragment_begin>
        {
          vec3 upView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          normal = normalize(mix(normal, upView, 0.85));
        }
        `
      )
      .replace(
        "#include <lights_fragment_end>",
        /* glsl */ `
        #include <lights_fragment_end>
        {
          float tip = 0.45 + 0.55 * vFoliageHeight;
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(${wrapTint[0]}, ${wrapTint[1]}, ${wrapTint[2]}) * tip;
        }
        `
      );
  };
  mat.customProgramCacheKey = () => cacheKey;
}

const _tmpV = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();
const _tmpM = new THREE.Matrix4();
const _tmpQ = new THREE.Quaternion();
const _tmpS = new THREE.Vector3();
const _tmpC = new THREE.Color();

export class ArenaLivingWorldSystem {
  constructor(parentGroup, sampleHeight, combatSystem) {
    this.parentGroup = parentGroup;
    this.sampleHeight = sampleHeight;
    this.combat = combatSystem;

    this.group = new THREE.Group();
    this.group.name = "arena_living_world";
    parentGroup.add(this.group);

    this.attachedWrappers = []; // { parent, node } for clean teardown on arena reload
    this.replacedNativeNodes = []; // native low-poly submeshes hidden in HD & restored in PS1
    this.neonMaterials = [];    // { mat, baseEmissive, nightBoost }
    this.interiorMaterials = [];// { mat, dayInt, nightInt }
    this.windUniforms = [];     // { value } shader time uniforms
    this.swaySigns = [];        // { node, baseRotZ, baseRotX, phase }
    this.pennants = [];         // { mesh, phase }
    this.tumbleweeds = [];
    this.gasPumps = [];         // Destructible chain-reacting fuel pumps!
    this.observatory = null;
    this.driveIn = null;
    this.marquees = [];
    this.stationLights = [];
    this._ownedDisposables = [];
    this._floraShadowEntries = [];
    this._bushWindUniform = null;
  }

  _track(res) {
    if (res && typeof res.dispose === "function") this._ownedDisposables.push(res);
    return res;
  }

  clear() {
    for (const w of this.attachedWrappers) {
      if (w.parent && w.node) w.parent.remove(w.node);
    }
    for (const rn of this.replacedNativeNodes) {
      if (rn) rn.visible = true;
    }
    this.attachedWrappers = [];
    this.replacedNativeNodes = [];
    while (this.group.children.length) {
      this.group.remove(this.group.children[0]);
    }
    for (const d of this._ownedDisposables) {
      try {
        d.dispose();
      } catch {}
    }
    this._ownedDisposables = [];
    this._floraShadowEntries = [];
    this._bushWindUniform = null;
    this.neonMaterials = [];
    this.interiorMaterials = [];
    this.windUniforms = [];
    this.swaySigns = [];
    this.pennants = [];
    this.tumbleweeds = [];
    this.gasPumps = [];
    this.observatory = null;
    this.driveIn = null;
    this.marquees = [];
    this.stationLights = [];
  }

  setVisible(visible) {
    this.group.visible = visible;
    for (const w of this.attachedWrappers) {
      if (w.node) w.node.visible = visible;
    }
    for (const rn of this.replacedNativeNodes) {
      if (rn) rn.visible = !visible;
    }
  }

  _attachTo(parentNode, childNode) {
    parentNode.add(childNode);
    this.attachedWrappers.push({ parent: parentNode, node: childNode });
  }

  _makeNeonMat(colorHex, baseEmissive = 0.45, nightBoost = 2.4) {
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: new THREE.Color(colorHex),
      emissiveIntensity: baseEmissive,
      roughness: 0.2,
      metalness: 0.1,
    });
    this.neonMaterials.push({ mat, baseEmissive, nightBoost });
    return mat;
  }

  _makeGlassMat(tintHex = 0x2a455e, opacity = 0.52) {
    const mat = new THREE.MeshStandardMaterial({
      color: tintHex,
      roughness: 0.04,
      metalness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      ior: 1.52,
      reflectivity: 1.0,
      transparent: true,
      opacity,
      envMapIntensity: 1.85,
      side: THREE.DoubleSide,
    });
    return mat;
  }

  _makeInteriorMat(kind) {
    const tex = createInteriorBackdropTexture(kind);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color(kind === "observatory" ? 0x6cecff : 0xffd298),
      emissiveMap: tex,
      emissiveIntensity: 0.45,
      roughness: 0.85,
      metalness: 0.05,
    });
    this.interiorMaterials.push({ mat, dayInt: 0.35, nightInt: 1.85 });
    return mat;
  }

  // -------------------------------------------------------------------------
  // Master Bind (Called right after propsScene loads in Remaster HD!)
  // -------------------------------------------------------------------------
  buildForArena(meta, propsScene, isPS1, detailTextures = null) {
    this.clear();
    if (!meta || !propsScene) return;
    propsScene.updateMatrixWorld(true);

    this._buildObservatoryHighPoly(propsScene);
    this._buildServiceStationsHighPoly(propsScene);
    this._buildDonutShopsHighPoly(propsScene);
    this._buildDriveInHighPoly(propsScene);
    this._buildBurgerHighPoly(propsScene);
    this._enhanceMajorLandmarks(propsScene, detailTextures);
    this._buildDesertFloraAndRocks(meta, detailTextures);
    this._buildRoadsideGroundClutter(meta);
    this._buildHighwayShoulderDetails(meta);
    this._buildGroundContactShadows(meta, propsScene);
    this._bindWindSwaySigns(propsScene);

    this.setVisible(!isPS1);
  }

  // -------------------------------------------------------------------------
  // 1. High-Poly Observatory: Opening Segmented Brushed-Steel Dome +
  //    Elevating Telescope Cannon + Reflective Glass + Control Room + Radar!
  // -------------------------------------------------------------------------
  _buildObservatoryHighPoly(propsScene) {
    const obsNode = propsScene.getObjectByName("obj_Observatory_3");
    if (!obsNode) return;

    const wrap = new THREE.Group();
    wrap.name = "hp_observatory_upgrade";

    const domeSteelMat = new THREE.MeshStandardMaterial({
      color: 0xd0d8e2,
      metalness: 0.82,
      roughness: 0.28,
      clearcoat: 0.48,
      clearcoatRoughness: 0.16,
      envMapIntensity: 1.45,
    });
    const darkChamberMat = new THREE.MeshStandardMaterial({
      color: 0x101722,
      metalness: 0.55,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a448,
      metalness: 0.88,
      roughness: 0.24,
      clearcoat: 0.5,
    });
    const trimDarkMat = new THREE.MeshStandardMaterial({
      color: 0x2c3442,
      metalness: 0.75,
      roughness: 0.38,
    });

    // Exact dome center derived from props_hd.glb vertices: (+20.70, +19.35, +0.66)
    // Outer brushed-steel shell R=8.45m, dark interior launch chamber R=7.88m (fully masks closed PS1 cap!)
    const domeGroup = new THREE.Group();
    domeGroup.position.set(20.70, 19.35, 0.66);
    wrap.add(domeGroup);

    const R = 8.45;
    // Brushed-steel circular base collar ring + exterior bolts/ribs
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.22, R + 0.35, 1.45, 36), trimDarkMat);
    collar.position.y = 0.20;
    collar.castShadow = true;
    collar.receiveShadow = true;
    domeGroup.add(collar);

    // Dark recessed interior launch chamber sphere (revealed cleanly when shutters slide open!)
    const interiorChamber = new THREE.Mesh(
      new THREE.SphereGeometry(7.88, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.52),
      darkChamberMat
    );
    domeGroup.add(interiorChamber);

    // Fixed side dome hemispheres (leaving central meridian launch slit facing +Z!)
    // Phi=0 is +X, Phi=PI/2 is +Z, Phi=PI is -X, Phi=3PI/2 is -Z
    // Open slit around +Z (Phi from PI/2 - 0.34 to PI/2 + 0.34)
    const slitHalf = 0.34;
    const shellGeo = new THREE.SphereGeometry(
      R,
      36,
      18,
      Math.PI * 0.5 + slitHalf,
      Math.PI * 2 - slitHalf * 2,
      0,
      Math.PI * 0.50
    );
    const fixedShell = new THREE.Mesh(shellGeo, domeSteelMat);
    fixedShell.castShadow = true;
    fixedShell.receiveShadow = true;
    domeGroup.add(fixedShell);

    // Architectural arch ribs framing the launch slit
    for (const sgn of [-1, 1]) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(R + 0.08, 0.24, 10, 28, Math.PI * 0.52), trimDarkMat);
      rib.rotation.y = Math.PI * 0.5 + sgn * slitHalf;
      domeGroup.add(rib);
    }

    // TWO Mechanical Curved Sliding Shutter Doors (pivot smoothly apart around Y!)
    const shutterMat = new THREE.MeshStandardMaterial({
      color: 0xaab6c6,
      metalness: 0.85,
      roughness: 0.24,
      clearcoat: 0.55,
      envMapIntensity: 1.5,
      side: THREE.DoubleSide,
    });
    const makeShutter = (phiStart, phiLen) => {
      const piv = new THREE.Group();
      const shMesh = new THREE.Mesh(
        new THREE.SphereGeometry(R + 0.14, 16, 16, phiStart, phiLen, 0.03, Math.PI * 0.49),
        shutterMat
      );
      shMesh.castShadow = true;
      piv.add(shMesh);
      // Hazard amber stripe on shutter lip
      const lipMat = this._makeNeonMat(0xffaa22, 0.35, 1.6);
      const lip = new THREE.Mesh(
        new THREE.TorusGeometry(R + 0.22, 0.08, 8, 22, Math.PI * 0.48),
        lipMat
      );
      lip.rotation.y = phiStart + (phiLen > 0 ? 0.02 : 0);
      piv.add(lip);
      domeGroup.add(piv);
      return piv;
    };
    const shutterL = makeShutter(Math.PI * 0.5 - slitHalf - 0.02, slitHalf + 0.04);
    const shutterR = makeShutter(Math.PI * 0.5 - 0.02, slitHalf + 0.04);

    // High-Poly Elevating Astronomical Telescope / Vehicle Launch Cannon inside the Dome!
    const cannonPivot = new THREE.Group();
    cannonPivot.position.set(0, 1.2, 0);
    const barrelOuter = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.38, 8.8, 20), brassMat);
    barrelOuter.rotation.x = Math.PI * 0.5;
    barrelOuter.position.z = 3.2;
    cannonPivot.add(barrelOuter);
    const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.16, 10, 20), this._makeNeonMat(0x38e2ff, 0.6, 2.6));
    muzzleRing.position.z = 7.6;
    cannonPivot.add(muzzleRing);
    cannonPivot.rotation.x = -0.58; // Resting elevation inside dome
    domeGroup.add(cannonPivot);

    // Dual flashing rooftop warning beacons flanking the slit
    const beaconMat = this._makeNeonMat(0xff9911, 0.35, 2.2);
    const beaconL = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), beaconMat);
    const beaconR = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), beaconMat);
    beaconL.position.set(3.2, 1.35, 7.6);
    beaconR.position.set(-3.2, 1.35, 7.6);
    domeGroup.add(beaconL, beaconR);

    // Spinning High-Poly Rooftop Dish Antenna mounted solidly on the West wing flat roof (y = -4.55)
    const radarPivot = new THREE.Group();
    radarPivot.position.set(-15.0, -4.55, -2.0);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 5.2, 12), trimDarkMat);
    mast.position.y = 2.6;
    radarPivot.add(mast);
    const dish = new THREE.Mesh(
      new THREE.SphereGeometry(2.8, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.36),
      domeSteelMat
    );
    dish.position.set(0, 5.2, 0.3);
    dish.rotation.x = Math.PI * 0.68;
    radarPivot.add(dish);
    const feed = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), this._makeNeonMat(0x38e2ff, 0.8, 2.8));
    feed.position.set(0, 5.9, 1.85);
    radarPivot.add(feed);
    wrap.add(radarPivot);

    // Reflective Architectural Glass Windows + Glowing Control Room Interior FLUSH on Observatory Tower Walls!
    const glassMat = this._makeGlassMat(0x214460, 0.48);
    const ctrlMat = this._makeInteriorMat("observatory");
    const addWindowBay = (x, y, z, w, h, rotY = 0) => {
      const bay = new THREE.Group();
      bay.position.set(x, y, z);
      bay.rotation.y = rotY;
      const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), ctrlMat);
      back.position.z = -0.14;
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glassMat);
      pane.userData.noGTAO = true;
      const frameT = new THREE.Mesh(new THREE.BoxGeometry(w + 0.35, 0.24, 0.32), trimDarkMat);
      frameT.position.y = h * 0.5;
      const frameB = frameT.clone();
      frameB.position.y = -h * 0.5;
      bay.add(back, pane, frameT, frameB);
      wrap.add(bay);
    };
    // Recessed flush on main middle wing front wall (x in [4..24], z=8.58) & upper tower wall (x in [10.5..28.5], z=8.12)
    addWindowBay(14.0, 0.2, 8.64, 13.0, 3.6, 0);
    addWindowBay(20.6, 9.0, 8.18, 9.6, 3.2, 0);

    // Glowing Cyan "OBSERVATORY" Neon Header mounted flush across the stone tower parapet!
    const obsSignTex = createNeonSignTexture("OBSERVATORY", "METEOR CRATER RESEARCH", "#071422", "#38e2ff", "#d4fbff", "#39ff88");
    const obsSignMat = new THREE.MeshStandardMaterial({
      map: obsSignTex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: obsSignTex,
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });
    this.neonMaterials.push({ mat: obsSignMat, baseEmissive: 0.65, nightBoost: 1.55 });
    const obsSign = new THREE.Mesh(new THREE.BoxGeometry(12.8, 2.8, 0.55), obsSignMat);
    obsSign.position.set(20.6, 15.6, 8.32);
    wrap.add(obsSign);

    mergeStaticTrimGroup(wrap, [domeGroup, radarPivot], (g) => this._track(g));
    this._attachTo(obsNode, wrap);
    this.observatory = {
      obsNode,
      wrap,
      domeGroup,
      shutterL,
      shutterR,
      cannonPivot,
      beaconMat,
      radarPivot,
      openAmt: 0.0,    // 0 = sealed, 1 = wide open!
      openHold: 0.0,   // seconds remaining to hold open
      smokeCd: 0.0,
    };
  }

  /**
   * Open the High-Poly Observatory Dome mechanically (on cannon launch, portal entry, or landmark showcase!).
   */
  triggerObservatoryDomeOpen(duration = 6.2) {
    if (!this.observatory) return;
    this.observatory.openHold = Math.max(this.observatory.openHold, duration);
  }

  // -------------------------------------------------------------------------
  // 2. High-Poly Service Stations #1 & #2: Reflective Showroom + Neon Canopy +
  //    6 Destructible 1950s Gas Pumps with Chain-Reaction Explosions!
  // -------------------------------------------------------------------------
  _buildServiceStationsHighPoly(propsScene) {
    const stationNames = ["obj_ServiceStation_42", "obj_ServiceStation_44"];
    const redEnamelMat = new THREE.MeshStandardMaterial({
      color: 0xcc2020,
      metalness: 0.35,
      roughness: 0.22,
      clearcoat: 0.92,
      clearcoatRoughness: 0.08,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xe6edf5,
      metalness: 0.92,
      roughness: 0.14,
      clearcoat: 0.8,
    });
    const hoseMat = new THREE.MeshStandardMaterial({ color: 0x181818, roughness: 0.85, metalness: 0.1 });
    const charredMat = new THREE.MeshStandardMaterial({ color: 0x1c1816, roughness: 0.92, metalness: 0.35 });
    const dialMat = this._makeNeonMat(0xffeec4, 0.45, 1.35);
    const globeMat = this._makeNeonMat(0xffd278, 0.55, 2.2);
    const neonRedMat = this._makeNeonMat(0xff4222, 0.55, 2.4);
    const neonAmberMat = this._makeNeonMat(0xffae34, 0.50, 2.2);
    const glassMat = this._makeGlassMat(0x283a48, 0.46);
    const interiorMat = this._makeInteriorMat("station");
    const signTex = createNeonSignTexture("ROUTE 66 GAS", "REPAIR & SERVICE BAY", "#1c0a08", "#ff5522", "#ffe8b0", "#39ff88");
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: signTex,
      emissiveIntensity: 0.72,
      roughness: 0.28,
    });
    this.neonMaterials.push({ mat: signMat, baseEmissive: 0.60, nightBoost: 1.55 });

    for (let si = 0; si < stationNames.length; si++) {
      const stNode = propsScene.getObjectByName(stationNames[si]);
      if (!stNode) continue;

      // Hide the blocky native PS1 gas-pump sub-mesh in Remaster HD so our 3 high-poly
      // destructible 1950s gas pumps replace them cleanly with zero overlap!
      stNode.traverse((ch) => {
        if (!ch.isMesh || !ch.geometry) return;
        ch.geometry.computeBoundingBox();
        const bb = ch.geometry.boundingBox;
        if (
          bb &&
          bb.min.x > 1.5 && bb.max.x < 10.5 &&
          bb.min.z > -12.4 && bb.max.z < -10.2 &&
          bb.max.y < -0.5
        ) {
          this.replacedNativeNodes.push(ch);
        }
      });

      const wrap = new THREE.Group();
      wrap.name = `hp_station_upgrade_${si}`;

      // 1) Recessed Illuminated Showroom Interior + Reflective Glass Front facing the pump island (z = -0.74)
      const backPlane = new THREE.Mesh(new THREE.PlaneGeometry(11.4, 5.2), interiorMat);
      backPlane.position.set(6.0, -1.65, -0.58);
      backPlane.rotation.y = Math.PI;
      const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 5.3), glassMat);
      glassPane.position.set(6.0, -1.65, -0.82);
      glassPane.userData.noGTAO = true;
      wrap.add(backPlane, glassPane);

      // Chrome window mullions
      for (const mx of [0.3, 4.1, 7.9, 11.7]) {
        const mull = new THREE.Mesh(new THREE.BoxGeometry(0.14, 5.4, 0.18), chromeMat);
        mull.position.set(mx, -1.65, -0.84);
        wrap.add(mull);
      }

      // 2) Glowing Retro Route 66 Neon Trim snapped cleanly to the exact two-tier roofline:
      //    - Main Garage Wing Roof (higher parapet, y = 3.65): x in [-16.0, 12.0], z in [-0.78, +11.97]
      //    - "Ed's Rocketfuel" Pump Canopy Lip (lower roof, y = 2.38): x in [0.0, 12.0], z in [-12.69, -0.78]
      const addTube = (w, h, d, x, y, z, mat) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x, y, z);
        wrap.add(m);
      };
      // Lower pump canopy perimeter lip (flush at y = 2.38 directly below "Ed's Rocketfuel" fin!)
      addTube(12.08, 0.14, 0.16, 6.0, 2.38, -12.70, neonRedMat);
      addTube(0.16, 0.14, 11.96, -0.02, 2.38, -6.74, neonAmberMat);
      addTube(0.16, 0.14, 11.96, 12.02, 2.38, -6.74, neonAmberMat);
      // Higher main garage parapet perimeter (flush at y = 3.68!)
      addTube(28.08, 0.16, 0.18, -2.0, 3.68, -0.80, neonRedMat);
      addTube(28.08, 0.12, 0.16, -2.0, 2.68, -0.80, neonAmberMat);
      addTube(0.18, 0.16, 12.82, 12.02, 3.68, 5.60, neonRedMat);
      addTube(0.18, 0.16, 12.82, -16.02, 3.68, 5.60, neonRedMat);

      // Rooftop Double-Sided "ROUTE 66 GAS" Neon Sign seated solidly on the main garage roof!
      const roofSign = new THREE.Mesh(new THREE.BoxGeometry(10.8, 2.75, 0.55), signMat);
      roofSign.position.set(-5.8, 6.25, 1.4);
      wrap.add(roofSign);
      for (const sx of [-9.4, -2.2]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.9, 8), chromeMat);
        pole.position.set(sx, 5.1, 1.4);
        wrap.add(pole);
      }

      // Glowing Ceiling Canopy Fluorescent Downlights + Night Bay Light!
      for (const lx of [2.5, 6.0, 9.5]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 0.52), dialMat);
        lamp.position.set(lx, 1.54, -10.8);
        wrap.add(lamp);
      }

      // Wind-fluttering retro triangular pennant string hanging neatly along canopy front edge!
      const penColors = [0xff4757, 0xffd32a, 0x2ed573, 0x38a3ff, 0xff8c2b];
      const penGeo = new THREE.ConeGeometry(0.26, 0.58, 3);
      penGeo.rotateX(Math.PI);
      for (let pi = 0; pi < 7; pi++) {
        const pm = new THREE.Mesh(
          penGeo,
          new THREE.MeshStandardMaterial({ color: penColors[pi % penColors.length], roughness: 0.6, side: THREE.DoubleSide })
        );
        pm.position.set(0.9 + pi * 1.7, 1.36, -12.55);
        wrap.add(pm);
        this.pennants.push({ mesh: pm, phase: pi * 0.72 + si * 2.1 });
      }

      // 3) THREE High-Poly Destructible 1950s Red & Chrome Gas Pumps on the Pump Island!
      //    Exact pump island local coordinates: x in [3.2, 6.0, 8.8], y = -4.03, z = -11.37
      const islandPumps = [];
      for (let pk = 0; pk < 3; pk++) {
        const px = 3.2 + pk * 2.8;
        const py = -4.03;
        const pz = -11.37;

        const pumpGroup = new THREE.Group();
        pumpGroup.position.set(px, py, pz);

        // Intact high-poly vintage 1950s gas pump
        const intact = new THREE.Group();
        const base = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.24, 0.84), chromeMat);
        base.position.y = 0.12;
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.88, 2.18, 0.68), redEnamelMat);
        body.position.y = 1.32;
        body.castShadow = true;
        body.receiveShadow = true;
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.24, 16), chromeMat);
        cap.position.y = 2.52;
        const dialF = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.56), dialMat);
        dialF.position.set(0, 1.72, -0.35);
        dialF.rotation.y = Math.PI;
        const dialB = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.56), dialMat);
        dialB.position.set(0, 1.72, 0.35);
        // Illuminated retro glass "66" globe topper!
        const globe = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), globeMat);
        globe.scale.set(1.0, 1.0, 0.58);
        globe.position.y = 2.94;
        // Curved hose & chrome nozzle on side
        const hose = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 8, 16, Math.PI * 1.15), hoseMat);
        hose.position.set(0.46, 1.45, 0);
        hose.rotation.z = -Math.PI * 0.55;
        intact.add(base, body, cap, dialF, dialB, globe, hose);
        pumpGroup.add(intact);

        // Charred ruined pump stump after explosion
        const stump = new THREE.Group();
        const sBase = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.48, 0.65, 10), charredMat);
        sBase.position.y = 0.32;
        const sPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 0.95, 8), charredMat);
        sPipe.position.set(0.12, 0.72, 0.05);
        sPipe.rotation.z = 0.32;
        stump.add(sBase, sPipe);
        stump.visible = false;
        pumpGroup.add(stump);

        wrap.add(pumpGroup);

        // Compute exact world coordinates for hit detection & chain-reaction blast!
        stNode.updateMatrixWorld(true);
        _tmpV.set(px, py + 1.3, pz).applyMatrix4(stNode.matrixWorld);
        const pumpObj = {
          stationIdx: si,
          stationNode: stNode,
          islandPumps,
          group: pumpGroup,
          intact,
          stump,
          wx: _tmpV.x,
          wy: _tmpV.y,
          wz: _tmpV.z,
          hp: 22,
          maxHp: 22,
          destroyed: false,
          chainTimer: -1, // >= 0 means armed for staggered chain detonation!
          chainOwner: null,
          burnTimer: 0,
          smokeCd: 0,
          respawnTimer: 0,
        };
        islandPumps.push(pumpObj);
        this.gasPumps.push(pumpObj);
      }

      const skipDynamic = new Set();
      for (const pen of this.pennants) skipDynamic.add(pen.mesh);
      for (const p of islandPumps) skipDynamic.add(p.group);
      mergeStaticTrimGroup(wrap, skipDynamic, (g) => this._track(g));
      this._attachTo(stNode, wrap);
    }
  }

  _detonateGasPump(pump, owner, triggerChain = true) {
    if (pump.destroyed) return;
    pump.destroyed = true;
    pump.chainTimer = -1;
    pump.burnTimer = 7.5;
    pump.respawnTimer = 46.0;
    pump.intact.visible = false;
    pump.stump.visible = true;

    this.combat.audio?.playShared("gas_pump_blast", {
      mode: "3d_2x",
      x: pump.wx,
      y: pump.wy,
      z: pump.wz,
    });
    this.combat.spawnExplosion(pump.wx, pump.wy + 0.6, pump.wz, 1.85, true, 0xff6a1a);
    this.combat.spawnWoodSplinters(pump.wx, pump.wy + 0.8, pump.wz, 10, true);
    this.combat.applySplashDamage(pump.wx, pump.wy, pump.wz, 13.5, 44, owner, null, "gas_pump", true, {
      extraKnockback: 1.8,
      ignite: true,
    });

    if (owner === "player") {
      this.combat.player.score += 300;
      this.combat.player.hudDirty = true;
    }

    // Trigger dramatic staggered CHAIN REACTION across neighboring intact pumps on this island!
    if (triggerChain) {
      let step = 1;
      for (const other of pump.islandPumps) {
        if (other === pump || other.destroyed || other.chainTimer >= 0) continue;
        other.chainTimer = step * 0.34;
        other.chainOwner = owner;
        step++;
      }
      if (step > 1) {
        if (owner === "player") {
          this.combat.onPopup("REAÇÃO EM CADEIA — BOMBAS DO POSTO 66!", "#ff6a1a");
        }
        this.combat.onKillFeed("BOMBAS DO POSTO 66 EXPLODIRAM EM REAÇÃO EM CADEIA!", "#ff6a1a");
      }
    }
  }

  damageGasPumpsAt(x, y, z, radius, dmg, owner) {
    for (const p of this.gasPumps) {
      if (p.destroyed || !p.stationNode.visible) continue;
      if (Math.hypot(p.wx - x, p.wz - z) < radius + 1.65 && Math.abs(p.wy - y) < 6.0) {
        p.hp -= dmg;
        if (p.hp <= 0) this._detonateGasPump(p, owner, true);
      }
    }
  }

  checkProjectileHitGasPump(proj) {
    for (const p of this.gasPumps) {
      if (p.destroyed || !p.stationNode.visible) continue;
      if (Math.hypot(proj.x - p.wx, proj.z - p.wz) < 1.75 && Math.abs(proj.y - p.wy) < 2.6) {
        p.hp -= proj.damage;
        this.combat.nextGenVfx?.spawnSparkBurst(proj.x, proj.y, proj.z, 12, 13);
        if (p.hp <= 0) this._detonateGasPump(p, proj.owner, true);
        return true;
      }
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // 3. High-Poly Donut Shops #1 & #2: Reflective Diner Glass + Glowing Interior +
  //    Pink/Cyan Neon Cornice + High-Poly Glazed Giant Donut w/ 3D Sprinkles!
  // -------------------------------------------------------------------------
  _buildDonutShopsHighPoly(propsScene) {
    const shops = [
      { shop: "obj_DonutShop_12", donut: "obj_DonutShop_Donut_12" },
      { shop: "obj_DonutShop_53", donut: "obj_DonutShop_Donut_53" },
    ];
    const glassMat = this._makeGlassMat(0x3a2a3e, 0.44);
    const dinerInteriorMat = this._makeInteriorMat("diner");
    const pinkNeon = this._makeNeonMat(0xff42a6, 0.65, 2.6);
    const cyanNeon = this._makeNeonMat(0x28f2e8, 0.55, 2.4);
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe6eef5, metalness: 0.9, roughness: 0.16, clearcoat: 0.8 });
    const signTex = createNeonSignTexture("SUPER DONUTS", "OPEN 24 HOURS • ROUTE 66", "#22081c", "#ff42a6", "#fff2fa", "#28f2e8");
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: signTex,
      emissiveIntensity: 0.72,
      roughness: 0.25,
    });
    this.neonMaterials.push({ mat: signMat, baseEmissive: 0.62, nightBoost: 1.65 });

    // Glazed High-Poly Donut Materials
    const doughMat = new THREE.MeshStandardMaterial({ color: 0xd99b4e, roughness: 0.68, metalness: 0.04 });
    const glazeMat = new THREE.MeshStandardMaterial({
      color: 0xff5fa2,
      roughness: 0.14,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.45,
    });

    for (let si = 0; si < shops.length; si++) {
      const shopNode = propsScene.getObjectByName(shops[si].shop);
      if (shopNode) {
        const wrap = new THREE.Group();
        wrap.name = `hp_donutshop_upgrade_${si}`;

        // 4 Wrap-around reflective diner glass windows with glowing interior behind them!
        const sides = [
          { x: 0, z: 6.82, ry: 0 },
          { x: 0, z: -6.82, ry: Math.PI },
          { x: 6.82, z: 0, ry: Math.PI * 0.5 },
          { x: -6.82, z: 0, ry: -Math.PI * 0.5 },
        ];
        for (const sd of sides) {
          const wg = new THREE.Group();
          wg.position.set(sd.x, -0.55, sd.z);
          wg.rotation.y = sd.ry;
          const back = new THREE.Mesh(new THREE.PlaneGeometry(11.4, 3.8), dinerInteriorMat);
          back.position.z = -0.18;
          const pane = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 3.9), glassMat);
          pane.userData.noGTAO = true;
          const sill = new THREE.Mesh(new THREE.BoxGeometry(11.8, 0.2, 0.28), chromeMat);
          sill.position.y = -2.0;
          wg.add(back, pane, sill);
          wrap.add(wg);
        }

        // Dual Hot-Pink & Electric-Cyan Neon Roof Trim wrapping the overhanging cornice!
        const r = 9.90;
        const addEdge = (w, d, x, y, z, mat) => {
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.17, d), mat);
          m.position.set(x, y, z);
          wrap.add(m);
        };
        for (const [y, mat] of [[3.42, pinkNeon], [2.56, cyanNeon]]) {
          addEdge(r * 2, 0.18, 0, y, r, mat);
          addEdge(r * 2, 0.18, 0, y, -r, mat);
          addEdge(0.18, r * 2, r, y, 0, mat);
          addEdge(0.18, r * 2, -r, y, 0, mat);
        }

        // Front & Back "SUPER DONUTS" Glowing Neon Sign Boards
        for (const sgn of [-1, 1]) {
          const sb = new THREE.Mesh(new THREE.BoxGeometry(10.6, 2.35, 0.35), signMat);
          sb.position.set(0, 3.8, sgn * 9.95);
          wrap.add(sb);
        }

        mergeStaticTrimGroup(wrap, null, (g) => this._track(g));
        this._attachTo(shopNode, wrap);
      }

      // Attach High-Poly Glossy Glazed Donut Shell + 96 Instanced 3D Sprinkles onto the Rolling Donut Node!
      const donutNode = propsScene.getObjectByName(shops[si].donut);
      if (donutNode) {
        const dWrap = new THREE.Group();
        dWrap.name = `hp_giant_donut_${si}`;

        // Native donut sits in the YZ plane (major R ~ 5.65, tube r ~ 2.28)
        const dough = new THREE.Mesh(new THREE.TorusGeometry(5.62, 2.26, 22, 44), doughMat);
        dough.rotation.y = Math.PI * 0.5;
        dough.castShadow = true;
        dough.receiveShadow = true;
        dWrap.add(dough);

        // Thick glossy strawberry frosting coating both faces + outer rim
        const glaze = new THREE.Mesh(new THREE.TorusGeometry(5.74, 1.98, 20, 44), glazeMat);
        glaze.rotation.y = Math.PI * 0.5;
        glaze.scale.set(1.06, 1.0, 1.0);
        dWrap.add(glaze);

        // 96 Colorful 3D Sugar Sprinkles instanced around both frosted faces!
        const spGeo = new THREE.CapsuleGeometry(0.14, 0.52, 4, 8);
        const spMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.05 });
        const spMesh = new THREE.InstancedMesh(spGeo, spMat, 96);
        const rand = mulberry32(4200 + si * 77);
        const spPalette = [0xffe042, 0x32f5ff, 0xffffff, 0xff7f2a, 0x5eff7a, 0xbd7dff];
        for (let i = 0; i < 96; i++) {
          const u = rand() * Math.PI * 2;
          const v = (rand() - 0.5) * Math.PI * 1.4; // outer half + faces
          const R = 5.74;
          const r = 2.02;
          const px = Math.sin(v) * r * 1.05;
          const py = (R + Math.cos(v) * r) * Math.sin(u);
          const pz = (R + Math.cos(v) * r) * Math.cos(u);
          _tmpV.set(px, py, pz);
          _tmpQ.setFromEuler(new THREE.Euler(rand() * 6, rand() * 6, rand() * 6));
          _tmpS.set(1, 1, 1);
          _tmpM.compose(_tmpV, _tmpQ, _tmpS);
          spMesh.setMatrixAt(i, _tmpM);
          spMesh.setColorAt(i, _tmpC.setHex(spPalette[i % spPalette.length]));
        }
        spMesh.instanceMatrix.needsUpdate = true;
        if (spMesh.instanceColor) spMesh.instanceColor.needsUpdate = true;
        dWrap.add(spMesh);

        this._attachTo(donutNode, dWrap);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. High-Poly 66 Drive-In Theatre + Projection Booth:
  //    Art-Deco Chasing Marquee Bulbs + REAL Booth-to-Screen Volumetric Light Shaft,
  //    Drifting Illuminated Dust Motes & Flickering Cinema SpotLight!
  // -------------------------------------------------------------------------
  _buildDriveInHighPoly(propsScene) {
    const theatreNode = propsScene.getObjectByName("obj_Theatre_7");
    const boothNode = propsScene.getObjectByName("obj_Projectionbooth_8");
    if (!theatreNode) return;

    theatreNode.updateMatrixWorld(true);
    const tWrap = new THREE.Group();
    tWrap.name = "hp_drivein_upgrade";

    const artDecoMetal = new THREE.MeshStandardMaterial({
      color: 0x2a3140,
      metalness: 0.72,
      roughness: 0.34,
      clearcoat: 0.35,
    });
    const signTex = createNeonSignTexture("66 DRIVE-IN", "NOW SHOWING: MUTANT ANTS!", "#0e1222", "#38d8ff", "#ffdf88", "#ff5277");
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: signTex,
      emissiveIntensity: 0.78,
      roughness: 0.25,
    });
    this.neonMaterials.push({ mat: signMat, baseEmissive: 0.65, nightBoost: 1.65 });

    // Art-Deco Top Marquee Header Sign above screen (screen local x: [-14.5, 14.5], y: [-11.8, 16.88], z: +0.09)
    const marqueeSign = new THREE.Mesh(new THREE.BoxGeometry(22.0, 4.4, 0.7), signMat);
    marqueeSign.position.set(0, 19.3, 0.35);
    tWrap.add(marqueeSign);

    // Sleek Art-Deco vertical bezel trims flanking the screen
    for (const sx of [-14.95, 14.95]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.85, 29.4, 0.9), artDecoMetal);
      post.position.set(sx, 2.5, 0.28);
      tWrap.add(post);
    }

    // Chasing Warm Marquee Bulbs framing the 66 Drive-In screen!
    const bulbPositions = [];
    for (let x = -14.2; x <= 14.2; x += 1.9) {
      bulbPositions.push([x, 16.95, 0.55]);
      bulbPositions.push([x, -11.95, 0.55]);
    }
    for (let y = -10.2; y <= 15.2; y += 2.1) {
      bulbPositions.push([-14.95, y, 0.76]);
      bulbPositions.push([14.95, y, 0.76]);
    }
    const bulbGeo = new THREE.SphereGeometry(0.24, 8, 8);
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const bulbMesh = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbPositions.length);
    bulbMesh.userData.noGTAO = true;
    for (let i = 0; i < bulbPositions.length; i++) {
      _tmpM.makeTranslation(bulbPositions[i][0], bulbPositions[i][1], bulbPositions[i][2]);
      bulbMesh.setMatrixAt(i, _tmpM);
      bulbMesh.setColorAt(i, _tmpC.setHex(0xffdfa0));
    }
    bulbMesh.instanceMatrix.needsUpdate = true;
    if (bulbMesh.instanceColor) bulbMesh.instanceColor.needsUpdate = true;
    tWrap.add(bulbMesh);
    this.marquees.push({ mesh: bulbMesh, count: bulbPositions.length, parentNode: theatreNode });

    mergeStaticTrimGroup(tWrap, [bulbMesh], (g) => this._track(g));
    this._attachTo(theatreNode, tWrap);

    // REAL Volumetric Projector Shaft from Projection Booth Lens -> Giant Movie Screen!
    if (boothNode) {
      boothNode.updateMatrixWorld(true);
      const bWrap = new THREE.Group();
      bWrap.name = "hp_projectionbooth_upgrade";
      const boothGlass = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.4), this._makeGlassMat(0x28405a, 0.5));
      boothGlass.position.set(0, 1.52, -3.09);
      boothGlass.userData.noGTAO = true;
      const lensGlow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 16), this._makeNeonMat(0xe8f6ff, 1.2, 3.0));
      lensGlow.position.set(0, 1.52, -3.12);
      lensGlow.rotation.y = Math.PI;
      lensGlow.userData.noGTAO = true;
      bWrap.add(boothGlass, lensGlow);
      this._attachTo(boothNode, bWrap);

      const startW = new THREE.Vector3(0, 1.52, -3.16).applyMatrix4(boothNode.matrixWorld);
      const endW = new THREE.Vector3(0, 2.8, 0.45).applyMatrix4(theatreNode.matrixWorld);
      const beamLen = startW.distanceTo(endW);

      const projGroup = new THREE.Group();
      projGroup.name = "drivein_projector_beam_rig";
      projGroup.position.copy(startW);
      projGroup.lookAt(endW);

      // Outer wide atmospheric dusty cinema beam (Fresnel soft edges, zero hard lines!)
      const outerGeo = new THREE.CylinderGeometry(0.42, 13.8, beamLen, 28, 1, true);
      outerGeo.translate(0, -beamLen * 0.5, 0);
      outerGeo.rotateX(-Math.PI / 2);
      const outerMat = createVolumetricBeamMaterial(0xd8eeff, 0.14);
      const outerBeam = new THREE.Mesh(outerGeo, outerMat);
      outerBeam.userData.noGTAO = true;
      projGroup.add(outerBeam);

      // Brighter inner focused lens beam core
      const innerGeo = new THREE.CylinderGeometry(0.24, 7.6, beamLen, 22, 1, true);
      innerGeo.translate(0, -beamLen * 0.5, 0);
      innerGeo.rotateX(-Math.PI / 2);
      const innerMat = createVolumetricBeamMaterial(0xfff6e5, 0.10);
      const innerBeam = new THREE.Mesh(innerGeo, innerMat);
      innerBeam.userData.noGTAO = true;
      projGroup.add(innerBeam);

      // Animated shimmering dust motes floating inside the projector beam!
      const moteCount = 90;
      const mPos = new Float32Array(moteCount * 3);
      const mSeeds = new Float32Array(moteCount * 3);
      const rand = mulberry32(6600);
      for (let i = 0; i < moteCount; i++) {
        const t = 0.08 + rand() * 0.88;
        const rad = (0.35 + t * 10.5) * Math.sqrt(rand());
        const ang = rand() * Math.PI * 2;
        mSeeds[i * 3 + 0] = t;
        mSeeds[i * 3 + 1] = rad;
        mSeeds[i * 3 + 2] = ang;
        mPos[i * 3 + 0] = Math.cos(ang) * rad;
        mPos[i * 3 + 1] = Math.sin(ang) * rad;
        mPos[i * 3 + 2] = t * beamLen;
      }
      const moteGeo = new THREE.BufferGeometry();
      moteGeo.setAttribute("position", new THREE.BufferAttribute(mPos, 3));
      const moteMat = new THREE.PointsMaterial({
        color: 0xeaf6ff,
        size: 0.42,
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const motes = new THREE.Points(moteGeo, moteMat);
      projGroup.add(motes);

      this.group.add(projGroup);
      this.driveIn = {
        theatreNode,
        boothNode,
        projGroup,
        outerMat,
        innerMat,
        moteGeo,
        moteMat,
        mSeeds,
        beamLen,
      };
    }
  }

  // -------------------------------------------------------------------------
  // 5. Burger Diner Neon Accent (obj_Burger_94)
  // -------------------------------------------------------------------------
  _buildBurgerHighPoly(propsScene) {
    const burgerNode = propsScene.getObjectByName("obj_Burger_94");
    if (!burgerNode) return;
    const wrap = new THREE.Group();
    wrap.name = "hp_burger_upgrade";
    const neonRing = new THREE.Mesh(
      new THREE.TorusGeometry(10.6, 0.16, 10, 36),
      this._makeNeonMat(0xff9a2e, 0.55, 2.3)
    );
    neonRing.rotation.x = Math.PI * 0.5;
    neonRing.position.y = 2.6;
    wrap.add(neonRing);
    this._attachTo(burgerNode, wrap);
  }

  // -------------------------------------------------------------------------
  // 5b. Crisp Structural Trim for Major Landmarks (Rocket Gantry + Billboard Frames)
  // -------------------------------------------------------------------------
  _enhanceMajorLandmarks(propsScene, detailTextures = null) {
    const rustedMetalMat = this._track(
      new THREE.MeshStandardMaterial({
        color: 0x6b4736,
        map: detailTextures?.cliffAlbedo || null,
        normalMap: detailTextures?.asphaltNormal || detailTextures?.cliffNormal || null,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughness: 0.68,
        metalness: 0.52,
      })
    );
    const frameSteelMat = this._track(
      new THREE.MeshStandardMaterial({
        color: 0x3a414c,
        roughness: 0.56,
        metalness: 0.62,
      })
    );
    const hoodGlowMat = this._makeNeonMat(0xffdfa6, 0.35, 1.5);

    const ringGeo = this._track(new THREE.TorusGeometry(3.45, 0.22, 8, 28));
    ringGeo.rotateX(Math.PI * 0.5);
    const bandGeo = this._track(new THREE.TorusGeometry(1.50, 0.08, 8, 24));
    bandGeo.rotateX(Math.PI * 0.5);
    const strutGeo = this._track(new THREE.BoxGeometry(0.24, 3.3, 0.24));

    const postGeo = this._track(new THREE.BoxGeometry(0.26, 8.4, 0.62));
    const barGeo = this._track(new THREE.BoxGeometry(16.4, 0.28, 0.66));
    const lampArmGeo = this._track(new THREE.CylinderGeometry(0.08, 0.08, 1.15, 6));
    lampArmGeo.rotateX(Math.PI * 0.5);
    const lampHoodGeo = this._track(new THREE.ConeGeometry(0.32, 0.36, 8));

    propsScene.traverse((obj) => {
      if (!obj.name) return;
      if (obj.name.startsWith("obj_Rocket_")) {
        const wrap = new THREE.Group();
        wrap.name = `hp_rocket_trim_${obj.name}`;
        const padRing = new THREE.Mesh(ringGeo, rustedMetalMat);
        padRing.position.set(0, -7.58, 0);
        padRing.castShadow = true;
        padRing.receiveShadow = true;
        wrap.add(padRing);

        for (const by of [-1.2, 2.55]) {
          const band = new THREE.Mesh(bandGeo, rustedMetalMat);
          band.position.set(0, by, 0);
          wrap.add(band);
        }
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) * 0.5 + Math.PI * 0.25;
          const strut = new THREE.Mesh(strutGeo, rustedMetalMat);
          strut.position.set(Math.cos(ang) * 2.45, -6.15, Math.sin(ang) * 2.45);
          strut.rotation.y = -ang;
          strut.rotation.z = 0.48;
          wrap.add(strut);
        }
        mergeStaticTrimGroup(wrap, null, (g) => this._track(g));
        this._attachTo(obj, wrap);
      } else if (obj.name.startsWith("obj_Billboard_")) {
        const wrap = new THREE.Group();
        wrap.name = `hp_billboard_trim_${obj.name}`;
        for (const sx of [-8.12, 8.04]) {
          const post = new THREE.Mesh(postGeo, frameSteelMat);
          post.position.set(sx, 2.66, 0.72);
          wrap.add(post);
        }
        for (const sy of [-1.48, 6.84]) {
          const bar = new THREE.Mesh(barGeo, frameSteelMat);
          bar.position.set(-0.04, sy, 0.72);
          wrap.add(bar);
        }
        for (const lx of [-4.2, 4.2]) {
          const arm = new THREE.Mesh(lampArmGeo, frameSteelMat);
          arm.position.set(lx, 7.05, 0.12);
          const hood = new THREE.Mesh(lampHoodGeo, hoodGlowMat);
          hood.position.set(lx, 6.88, -0.35);
          hood.rotation.x = 0.35;
          wrap.add(arm, hood);
        }
        mergeStaticTrimGroup(wrap, null, (g) => this._track(g));
        this._attachTo(obj, wrap);
      }
    });
  }

  // -------------------------------------------------------------------------
  // 6. GPU-Instanced Living Desert Flora, Stratified Boulders, Saguaro Cacti &
  //    Rolling Desert Tumbleweeds (Strict Road/Building/Portal Clearance!)
  // -------------------------------------------------------------------------
  _buildDesertFloraAndRocks(meta, detailTextures = null) {
    const w = meta.world;
    if (!w) return;

    const roads = meta.minimap_roads || [];
    const buildings = meta.minimap_buildings || [];
    const pickups = meta.pickup_spawns || [];
    const portals = meta.portals || [];
    const spawns = meta.spawns || [];

    const isClear = (x, z, extraMargin = 0) => {
      // Keep well inside canyon floor playable margin
      if (x < w.min_x + 22 || x > w.max_x - 22 || z < w.min_z + 22 || z > w.max_z - 22) return false;
      // Keep central Meteor Crater boss arena floor clear
      if (Math.hypot(x - 128, z - -48) < 34 + extraMargin) return false;

      // Reject points on/too close to paved Route 40 highways & dirt roads
      for (let ri = 0; ri < roads.length; ri++) {
        const pts = roads[ri].pts;
        const pad = (roads[ri].type === 0 ? 15.5 : 10.5) + extraMargin;
        const pad2 = pad * pad;
        for (let i = 0; i < pts.length - 1; i++) {
          const ax = pts[i][0], az = pts[i][1];
          const bx = pts[i + 1][0], bz = pts[i + 1][1];
          const vx = bx - ax, vz = bz - az;
          const l2 = vx * vx + vz * vz || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
          const dx = x - (ax + vx * t);
          const dz = z - (az + vz * t);
          if (dx * dx + dz * dz < pad2) return false;
        }
      }

      // Reject building footprints
      for (const b of buildings) {
        const r = Math.hypot(b.hx, b.hz) + 7.5 + extraMargin;
        if (Math.hypot(x - b.cx, z - b.cz) < r) return false;
      }
      // Reject portals, spawns & pickup crates
      for (const p of portals) {
        if (Math.hypot(x - p.x, z - p.z) < 16 + extraMargin) return false;
      }
      for (const s of spawns) {
        if (Math.hypot(x - s.x, z - s.z) < 12 + extraMargin) return false;
      }
      for (const pk of pickups) {
        if (Math.hypot(x - pk.x, z - pk.z) < 6.5 + extraMargin) return false;
      }
      return true;
    };

    const sampleSlope = (x, z) => {
      const hx = this.sampleHeight(x + 2.0, z) - this.sampleHeight(x - 2.0, z);
      const hz = this.sampleHeight(x, z + 2.0) - this.sampleHeight(x, z - 2.0);
      return Math.hypot(hx, hz) / 4.0;
    };

    const rand = mulberry32(1999066);

    // A) 340 GPU-Instanced Wind-Swaying Arizona Sagebrush & Dry Desert Scrub!
    const bushCount = 340;
    const bushGeo = this._track(createCrossedBushGeometry());
    const bushTex = this._track(createScrubLeafTexture());
    const bushMat = this._track(
      new THREE.MeshStandardMaterial({
        map: bushTex,
        alphaTest: 0.42,
        roughness: 0.88,
        metalness: 0.02,
        side: THREE.DoubleSide,
      })
    );
    const windTimeUniform = { value: 0.0 };
    this.windUniforms.push(windTimeUniform);
    this._bushWindUniform = windTimeUniform;
    applyFoliageWrapLighting(
      bushMat,
      windTimeUniform,
      1.2,
      2.1,
      0.14,
      0.45,
      [0.48, 0.43, 0.30],
      "v8_desert_bush_wind_v2"
    );

    const bushMesh = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
    bushMesh.castShadow = false;
    bushMesh.receiveShadow = true;
    const bushPalette = [0xf0ead4, 0xe4dec4, 0xf2e3c2, 0xd8d8b6, 0xead8b8];
    let placed = 0;
    for (let tries = 0; tries < 4200 && placed < bushCount; tries++) {
      const x = w.min_x + 24 + rand() * (w.max_x - w.min_x - 48);
      const z = w.min_z + 24 + rand() * (w.max_z - w.min_z - 48);
      if (!isClear(x, z, 0) || sampleSlope(x, z) > 0.58) continue;
      const y = this.sampleHeight(x, z) - 0.05;
      const sc = 0.72 + rand() * 1.05;
      _tmpV.set(x, y, z);
      _tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      _tmpS.set(sc * (0.85 + rand() * 0.35), sc, sc * (0.85 + rand() * 0.35));
      _tmpM.compose(_tmpV, _tmpQ, _tmpS);
      bushMesh.setMatrixAt(placed, _tmpM);
      bushMesh.setColorAt(placed, _tmpC.setHex(bushPalette[placed % bushPalette.length]));
      placed++;
    }
    bushMesh.count = placed;
    bushMesh.instanceMatrix.needsUpdate = true;
    if (bushMesh.instanceColor) bushMesh.instanceColor.needsUpdate = true;
    this.group.add(bushMesh);

    // B) 220 GPU-Instanced Sculpted Arizona Stratified Sandstone Boulders & Pebbles!
    const rockCount = 220;
    const rockGeo = this._track(createSculptedBoulderGeometry());
    const rockMat = this._track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: detailTextures?.cliffAlbedo || null,
        normalMap: detailTextures?.cliffNormal || null,
        normalScale: new THREE.Vector2(1.35, 1.35),
        roughness: 0.94,
        metalness: 0.03,
      })
    );
    const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rockMesh.castShadow = false;
    rockMesh.receiveShadow = true;
    const rockPalette = [0xeee4d6, 0xe4d6c4, 0xf2eadc, 0xd8c8b4, 0xe8dac8];
    let rPlaced = 0;
    for (let tries = 0; tries < 3600 && rPlaced < rockCount; tries++) {
      const x = w.min_x + 24 + rand() * (w.max_x - w.min_x - 48);
      const z = w.min_z + 24 + rand() * (w.max_z - w.min_z - 48);
      if (!isClear(x, z, 1.2) || sampleSlope(x, z) > 0.72) continue;
      const sc = 0.42 + Math.pow(rand(), 1.8) * 1.65;
      const sx = sc * (0.85 + rand() * 0.45);
      const sy = sc * (0.55 + rand() * 0.45);
      const sz = sc * (0.85 + rand() * 0.45);
      const yaw = rand() * Math.PI * 2;
      const y = this.sampleHeight(x, z) + sc * 0.22;
      _tmpV.set(x, y, z);
      _tmpQ.setFromEuler(new THREE.Euler((rand() - 0.5) * 0.30, yaw, (rand() - 0.5) * 0.30));
      _tmpS.set(sx, sy, sz);
      _tmpM.compose(_tmpV, _tmpQ, _tmpS);
      rockMesh.setMatrixAt(rPlaced, _tmpM);
      rockMesh.setColorAt(rPlaced, _tmpC.setHex(rockPalette[rPlaced % rockPalette.length]));
      if (sc > 0.65) {
        this._floraShadowEntries.push({ x, z, sx: sx * 2.45, sz: sz * 2.45, yaw });
      }
      rPlaced++;
    }
    rockMesh.count = rPlaced;
    rockMesh.instanceMatrix.needsUpdate = true;
    if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
    this.group.add(rockMesh);

    // C) 64 High-Poly 12-Ribbed Desert-Olive Saguaro Cacti with Bark + Normal Relief!
    const cacCount = 64;
    const cacGeo = this._track(createHighPolySaguaroGeometry());
    const cacBark = createSaguaroBarkTextures();
    this._track(cacBark.albedo);
    this._track(cacBark.normal);
    const cacMat = this._track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: cacBark.albedo,
        normalMap: cacBark.normal,
        normalScale: new THREE.Vector2(1.25, 1.25),
        roughness: 0.90,
        metalness: 0.02,
      })
    );
    const cacMesh = new THREE.InstancedMesh(cacGeo, cacMat, cacCount);
    cacMesh.castShadow = false;
    cacMesh.receiveShadow = true;
    const cacPalette = [0xd8dfc8, 0xcfd7be, 0xe2e6d0, 0xc5ceb5];
    let cPlaced = 0;
    for (let tries = 0; tries < 2400 && cPlaced < cacCount; tries++) {
      const x = w.min_x + 28 + rand() * (w.max_x - w.min_x - 56);
      const z = w.min_z + 28 + rand() * (w.max_z - w.min_z - 56);
      if (!isClear(x, z, 3.0) || sampleSlope(x, z) > 0.36) continue;
      const y = this.sampleHeight(x, z) - 0.1;
      const sc = 0.82 + rand() * 0.65;
      const yaw = rand() * Math.PI * 2;
      _tmpV.set(x, y, z);
      _tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      _tmpS.set(sc, sc * (0.9 + rand() * 0.25), sc);
      _tmpM.compose(_tmpV, _tmpQ, _tmpS);
      cacMesh.setMatrixAt(cPlaced, _tmpM);
      cacMesh.setColorAt(cPlaced, _tmpC.setHex(cacPalette[cPlaced % cacPalette.length]));
      this._floraShadowEntries.push({ x, z, sx: 2.3 * sc, sz: 2.3 * sc, yaw });
      cPlaced++;
    }
    cacMesh.count = cPlaced;
    cacMesh.instanceMatrix.needsUpdate = true;
    if (cacMesh.instanceColor) cacMesh.instanceColor.needsUpdate = true;
    this.group.add(cacMesh);

    // D) 14 Live Rolling Desert Tumbleweeds blown gently across Route 40!
    const twMat = this._track(new THREE.MeshStandardMaterial({ color: 0x8f744c, roughness: 0.92, metalness: 0.02 }));
    for (let i = 0; i < 14; i++) {
      const mesh = createTumbleweedMesh(twMat);
      this._track(mesh.geometry);
      const sc = 0.72 + rand() * 0.55;
      mesh.scale.setScalar(sc);
      const x = w.min_x + 40 + rand() * (w.max_x - w.min_x - 80);
      const z = w.min_z + 40 + rand() * (w.max_z - w.min_z - 80);
      const y = this.sampleHeight(x, z) + 0.68 * sc;
      mesh.position.set(x, y, z);
      this.group.add(mesh);
      this.tumbleweeds.push({
        mesh,
        x,
        z,
        sc,
        speed: 3.4 + rand() * 3.8,
        driftZ: (rand() - 0.5) * 1.4,
        bouncePhase: rand() * Math.PI * 2,
      });
    }
  }

  _minDistToRoad(roads, x, z, filterType = null) {
    let minD2 = Infinity;
    for (let ri = 0; ri < roads.length; ri++) {
      if (filterType !== null && roads[ri].type !== filterType) continue;
      const pts = roads[ri].pts;
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = pts[i][0], az = pts[i][1];
        const bx = pts[i + 1][0], bz = pts[i + 1][1];
        const vx = bx - ax, vz = bz - az;
        const l2 = vx * vx + vz * vz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
        const dx = x - (ax + vx * t);
        const dz = z - (az + vz * t);
        const d2 = dx * dx + dz * dz;
        if (d2 < minD2) minD2 = d2;
      }
    }
    return Math.sqrt(minD2);
  }

  _isShoulderSpotSafe(meta, x, z, roadDistMin = 10.6) {
    const w = meta.world;
    if (!w) return false;
    if (x < w.min_x + 20 || x > w.max_x - 20 || z < w.min_z + 20 || z > w.max_z - 20) return false;
    if (Math.hypot(x - 128, z - -48) < 34) return false;

    const roads = meta.minimap_roads || [];
    for (let ri = 0; ri < roads.length; ri++) {
      const pad = roads[ri].type === 0 ? roadDistMin : 8.5;
      const pts = roads[ri].pts;
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = pts[i][0], az = pts[i][1];
        const bx = pts[i + 1][0], bz = pts[i + 1][1];
        const vx = bx - ax, vz = bz - az;
        const l2 = vx * vx + vz * vz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
        const dx = x - (ax + vx * t);
        const dz = z - (az + vz * t);
        if (dx * dx + dz * dz < pad * pad) return false;
      }
    }

    for (const b of meta.minimap_buildings || []) {
      const r = Math.hypot(b.hx, b.hz) + 6.5;
      if (Math.hypot(x - b.cx, z - b.cz) < r) return false;
    }
    for (const p of meta.portals || []) {
      if (Math.hypot(x - p.x, z - p.z) < 15) return false;
    }
    for (const s of meta.spawns || []) {
      if (Math.hypot(x - s.x, z - s.z) < 12) return false;
    }
    for (const pk of meta.pickup_spawns || []) {
      if (Math.hypot(x - pk.x, z - pk.z) < 5.5) return false;
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // 6b. Roadside Desert Dry Grass & Sagebrush Clutter (10.8m–15.5m Shoulder Strip)
  // -------------------------------------------------------------------------
  _buildRoadsideGroundClutter(meta) {
    const roads = meta.minimap_roads || [];
    if (!roads.length) return;

    const maxCount = 320;
    const grassGeo = this._track(createRoadsideGrassTuftGeometry());
    const grassTex = this._track(createDryGrassTexture());
    const grassMat = this._track(
      new THREE.MeshStandardMaterial({
        map: grassTex,
        alphaTest: 0.36,
        roughness: 0.90,
        metalness: 0.0,
        side: THREE.DoubleSide,
      })
    );
    const windU = this._bushWindUniform || { value: 0.0 };
    if (!this._bushWindUniform) this.windUniforms.push(windU);
    applyFoliageWrapLighting(
      grassMat,
      windU,
      0.72,
      2.5,
      0.10,
      0.50,
      [0.44, 0.40, 0.28],
      "v8_roadside_grass_wind_v2"
    );

    const mesh = new THREE.InstancedMesh(grassGeo, grassMat, maxCount);
    mesh.castShadow = false;
    mesh.receiveShadow = true;

    const palette = [0xf2e6c4, 0xe6d8b4, 0xdad5b2, 0xeee0bc, 0xe0d2aa];
    const rand = mulberry32(400660);
    const paved = roads.filter((r) => r.type === 0);
    let placed = 0;

    for (let tries = 0; tries < 2400 && placed < maxCount && paved.length > 0; tries++) {
      const road = paved[tries % paved.length];
      const pts = road.pts;
      if (pts.length < 2) continue;
      const si = Math.floor(rand() * (pts.length - 1));
      const t = rand();
      const ax = pts[si][0], az = pts[si][1];
      const bx = pts[si + 1][0], bz = pts[si + 1][1];
      const tx = bx - ax, tz = bz - az;
      const len = Math.hypot(tx, tz) || 1;
      const rx = -tz / len, rz = tx / len;
      const side = rand() < 0.5 ? -1 : 1;
      const off = 10.9 + rand() * 4.6;
      const x = ax + tx * t + rx * side * off + (rand() - 0.5) * 1.4;
      const z = az + tz * t + rz * side * off + (rand() - 0.5) * 1.4;

      if (!this._isShoulderSpotSafe(meta, x, z, 10.6)) continue;
      const hx = this.sampleHeight(x + 1.5, z) - this.sampleHeight(x - 1.5, z);
      const hz = this.sampleHeight(x, z + 1.5) - this.sampleHeight(x, z - 1.5);
      if (Math.hypot(hx, hz) / 3.0 > 0.56) continue;

      const y = this.sampleHeight(x, z) - 0.04;
      const sc = 0.70 + rand() * 0.78;
      _tmpV.set(x, y, z);
      _tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      _tmpS.set(sc * (0.9 + rand() * 0.3), sc, sc * (0.9 + rand() * 0.3));
      _tmpM.compose(_tmpV, _tmpQ, _tmpS);
      mesh.setMatrixAt(placed, _tmpM);
      mesh.setColorAt(placed, _tmpC.setHex(palette[placed % palette.length]));
      placed++;
    }
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.group.add(mesh);
  }

  // -------------------------------------------------------------------------
  // 6c. Route 40 Highway Shoulder Details: Curved Guard-Rails & Milepost Bollards
  // -------------------------------------------------------------------------
  _buildHighwayShoulderDetails(meta) {
    const paved = (meta.minimap_roads || []).filter((r) => r.type === 0);
    if (!paved.length) return;

    const guardTransforms = [];
    const postTransforms = [];

    for (const road of paved) {
      const pts = road.pts;
      if (pts.length < 4) continue;

      for (let i = 2; i < pts.length - 2; i++) {
        const pPrev = pts[i - 1];
        const pCurr = pts[i];
        const pNext = pts[i + 1];

        const d1x = pCurr[0] - pPrev[0], d1z = pCurr[1] - pPrev[1];
        const d2x = pNext[0] - pCurr[0], d2z = pNext[1] - pCurr[1];
        const l1 = Math.hypot(d1x, d1z) || 1;
        const l2 = Math.hypot(d2x, d2z) || 1;
        const n1x = d1x / l1, n1z = d1z / l1;
        const n2x = d2x / l2, n2z = d2z / l2;

        // Signed curvature turn between consecutive polyline chords
        const cross = n1x * n2z - n1z * n2x;
        const absTurn = Math.abs(cross);
        const tanX = (n1x + n2x) * 0.5;
        const tanZ = (n1z + n2z) * 0.5;
        const tanLen = Math.hypot(tanX, tanZ) || 1;
        const ux = tanX / tanLen, uz = tanZ / tanLen;
        const rightX = -uz, rightZ = ux;

        // Keep far from endpoint junctions & overlapping cross-roads
        const distStart = Math.hypot(pCurr[0] - pts[0][0], pCurr[1] - pts[0][1]);
        const distEnd = Math.hypot(pCurr[0] - pts[pts.length - 1][0], pCurr[1] - pts[pts.length - 1][1]);
        if (distStart < 18 || distEnd < 18) continue;

        const yaw = Math.atan2(ux, uz);
        if (absTurn > 0.085 && i % 2 === 0 && guardTransforms.length < 80) {
          // Place guard-rail along outside edge of curved Route 40 turn
          const outSign = cross > 0 ? -1 : 1;
          const x = pCurr[0] + rightX * outSign * 11.2;
          const z = pCurr[1] + rightZ * outSign * 11.2;
          if (!this._isShoulderSpotSafe(meta, x, z, 10.7)) continue;
          const hx = this.sampleHeight(x + 1.5, z) - this.sampleHeight(x - 1.5, z);
          const hz = this.sampleHeight(x, z + 1.5) - this.sampleHeight(x, z - 1.5);
          if (Math.hypot(hx, hz) / 3.0 > 0.45) continue;
          const y = this.sampleHeight(x, z) - 0.04;
          guardTransforms.push({ x, y, z, yaw: yaw + (outSign > 0 ? 0 : Math.PI) });
        } else if (i % 3 === 1 && postTransforms.length < 70) {
          // Alternate reflector mileposts neatly along Route 40 straightaways
          const side = i % 2 === 0 ? 1 : -1;
          const x = pCurr[0] + rightX * side * 11.0;
          const z = pCurr[1] + rightZ * side * 11.0;
          if (!this._isShoulderSpotSafe(meta, x, z, 10.7)) continue;
          const hx = this.sampleHeight(x + 1.5, z) - this.sampleHeight(x - 1.5, z);
          const hz = this.sampleHeight(x, z + 1.5) - this.sampleHeight(x, z - 1.5);
          if (Math.hypot(hx, hz) / 3.0 > 0.48) continue;
          const y = this.sampleHeight(x, z) - 0.05;
          postTransforms.push({ x, y, z, yaw });
        }
      }
    }

    if (guardTransforms.length > 0) {
      const railGeo = this._track(createGuardRailGeometry());
      const railMat = this._track(
        new THREE.MeshStandardMaterial({
          color: 0xbcb4a6,
          roughness: 0.74,
          metalness: 0.30,
        })
      );
      const railMesh = new THREE.InstancedMesh(railGeo, railMat, guardTransforms.length);
      railMesh.castShadow = false;
      railMesh.receiveShadow = true;
      for (let i = 0; i < guardTransforms.length; i++) {
        const g = guardTransforms[i];
        _tmpV.set(g.x, g.y, g.z);
        _tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), g.yaw);
        _tmpS.set(1, 1, 1);
        _tmpM.compose(_tmpV, _tmpQ, _tmpS);
        railMesh.setMatrixAt(i, _tmpM);
      }
      railMesh.instanceMatrix.needsUpdate = true;
      this.group.add(railMesh);
    }

    if (postTransforms.length > 0) {
      const postGeo = this._track(createReflectorMilepostGeometry());
      const postMat = this._track(
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.72,
          metalness: 0.14,
        })
      );
      const postMesh = new THREE.InstancedMesh(postGeo, postMat, postTransforms.length);
      postMesh.castShadow = false;
      postMesh.receiveShadow = true;
      for (let i = 0; i < postTransforms.length; i++) {
        const p = postTransforms[i];
        _tmpV.set(p.x, p.y, p.z);
        _tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
        _tmpS.set(1, 1, 1);
        _tmpM.compose(_tmpV, _tmpQ, _tmpS);
        postMesh.setMatrixAt(i, _tmpM);
      }
      postMesh.instanceMatrix.needsUpdate = true;
      this.group.add(postMesh);
    }
  }

  // -------------------------------------------------------------------------
  // 6d. GPU-Instanced Static Ground Contact Shadows / AO Decals (Zero GTAO Cost!)
  // -------------------------------------------------------------------------
  _buildGroundContactShadows(meta, propsScene) {
    const entries = [];
    for (const b of meta.minimap_buildings || []) {
      const yaw = Math.atan2(b.m20 || 0, b.m00 || 1);
      entries.push({
        x: b.cx,
        z: b.cz,
        sx: Math.max(4.0, b.hx * 2.52),
        sz: Math.max(4.0, b.hz * 2.52),
        yaw,
      });
    }

    const propBox = new THREE.Box3();
    const propCenter = new THREE.Vector3();
    const propSize = new THREE.Vector3();
    const targetPrefixes = ["obj_Pole_", "obj_Billboard_", "obj_Rocket_", "obj_MineEntry_", "obj_Cactus"];
    propsScene.traverse((obj) => {
      if (!obj.name || !targetPrefixes.some((p) => obj.name.startsWith(p))) return;
      propBox.setFromObject(obj);
      if (propBox.isEmpty()) return;
      propBox.getCenter(propCenter);
      propBox.getSize(propSize);
      const pad = obj.name.startsWith("obj_Pole_") || obj.name.startsWith("obj_Cactus") ? 2.4 : 1.45;
      entries.push({
        x: propCenter.x,
        z: propCenter.z,
        sx: Math.max(2.2, Math.min(28, propSize.x * pad)),
        sz: Math.max(2.2, Math.min(28, propSize.z * pad)),
        yaw: obj.rotation.y || 0,
      });
    });

    for (const fe of this._floraShadowEntries) {
      entries.push(fe);
    }
    if (!entries.length) return;

    const shadowGeo = this._track(new THREE.PlaneGeometry(1, 1));
    shadowGeo.rotateX(-Math.PI * 0.5);
    const shadowTex = this._track(createContactShadowTexture());
    const shadowMat = this._track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );

    const mesh = new THREE.InstancedMesh(shadowGeo, shadowMat, entries.length);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 1;
    mesh.userData.noGTAO = true;

    const up = new THREE.Vector3(0, 1, 0);
    const surfNrm = new THREE.Vector3();
    const qTilt = new THREE.Quaternion();
    const qYaw = new THREE.Quaternion();

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const y = this.sampleHeight(e.x, e.z) + 0.08;
      const hx = this.sampleHeight(e.x + 1.5, e.z) - this.sampleHeight(e.x - 1.5, e.z);
      const hz = this.sampleHeight(e.x, e.z + 1.5) - this.sampleHeight(e.x, e.z - 1.5);
      surfNrm.set(-hx, 3.0, -hz).normalize();
      qTilt.setFromUnitVectors(up, surfNrm);
      qYaw.setFromAxisAngle(up, e.yaw || 0);
      _tmpQ.multiplyQuaternions(qTilt, qYaw);
      _tmpV.set(e.x, y, e.z);
      _tmpS.set(e.sx, 1, e.sz);
      _tmpM.compose(_tmpV, _tmpQ, _tmpS);
      mesh.setMatrixAt(i, _tmpM);
    }
    mesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesh);
  }

  _bindWindSwaySigns(propsScene) {
    const signPrefixes = ["obj_Sign_SpeedLimit", "obj_Sign_Arrow", "obj_Sign_Stop", "obj_Sign_MeteorCrater"];
    let idx = 0;
    propsScene.traverse((obj) => {
      if (!obj.name) return;
      if (signPrefixes.some((p) => obj.name.startsWith(p))) {
        this.swaySigns.push({
          node: obj,
          baseRotZ: obj.rotation.z,
          baseRotX: obj.rotation.x,
          phase: idx * 1.37,
        });
        idx++;
      }
    });
  }

  // -------------------------------------------------------------------------
  // Per-Frame Update (Opening Dome, Chain-Reacting Gas Pumps, Drive-In Beam,
  // Building Neons, Wind Sway, Rolling Tumbleweeds)
  // -------------------------------------------------------------------------
  update(dt, elapsed, nightFactor, projectorAlive, isPS1, meta) {
    if (isPS1) return;

    const glowAmt = Math.max(0.0, Math.min(1.0, nightFactor * 1.25));

    // 1) Update Wind Uniforms & Neon / Interior Emissive Intensities (Sunset -> Night auto-ignition!)
    for (const u of this.windUniforms) u.value = elapsed;
    for (const n of this.neonMaterials) {
      n.mat.emissiveIntensity = n.baseEmissive + glowAmt * n.nightBoost;
    }
    for (const im of this.interiorMaterials) {
      im.mat.emissiveIntensity = im.dayInt + glowAmt * (im.nightInt - im.dayInt);
    }
    for (const sl of this.stationLights) {
      sl.light.intensity = sl.parentNode.visible ? sl.maxInt * glowAmt : 0;
    }

    // 2) Update High-Poly Observatory Dome Mechanical Opening, Cannon Elevation & Radar!
    if (this.observatory) {
      const obs = this.observatory;
      obs.radarPivot.rotation.y += dt * 0.95;

      if (obs.openHold > 0) {
        obs.openHold = Math.max(0, obs.openHold - dt);
        obs.openAmt = Math.min(1.0, obs.openAmt + dt * 1.35);
      } else {
        obs.openAmt = Math.max(0.0, obs.openAmt - dt * 0.72);
      }
      const s = obs.openAmt * obs.openAmt * (3 - 2 * obs.openAmt);
      obs.shutterL.rotation.y = -s * 0.62;
      obs.shutterR.rotation.y = s * 0.62;
      obs.cannonPivot.rotation.x = -0.58 - s * 0.42;

      const isMovingOrOpen = obs.openAmt > 0.03;
      const strobe = 0.5 + 0.5 * Math.sin(elapsed * 12.0);
      obs.beaconMat.emissiveIntensity = isMovingOrOpen ? 1.2 + strobe * 2.8 : 0.3 + glowAmt * 1.2;
      if (isMovingOrOpen && obs.obsNode.visible && Math.random() < dt * 6.0) {
        obs.domeGroup.getWorldPosition(_tmpV);
        this.combat.nextGenVfx?.flashLight(_tmpV.x, _tmpV.y + 5.2, _tmpV.z, 0x38e8ff, s * 36, 42, 10, false);
      }

      if (obs.openAmt > 0.25 && obs.openHold > 4.2 && obs.obsNode.visible) {
        obs.smokeCd -= dt;
        if (obs.smokeCd <= 0) {
          obs.smokeCd = 0.22;
          obs.domeGroup.getWorldPosition(_tmpV);
          this.combat.spawnFlipbook("smoke_puff", _tmpV.x, _tmpV.y + 7.2, _tmpV.z + 2.5, 1.15, {
            vy: 3.4,
            color: 0xd0e8f5,
            opacity: 0.55,
          });
        }
      }
    }

    // 3) Update 66 Drive-In Volumetric Projector Shaft, Dust Motes, Cinema SpotLight & Chasing Bulbs!
    if (this.driveIn) {
      const di = this.driveIn;
      const active = projectorAlive && di.theatreNode.visible && di.boothNode.visible;
      di.projGroup.visible = active;
      if (active) {
        const flicker = 0.86 + Math.sin(elapsed * 23.0) * 0.08 + Math.sin(elapsed * 7.7) * 0.06;
        const beamScale = (0.35 + glowAmt * 0.95) * flicker;
        di.outerMat.uniforms.uOpacity.value = 0.16 * beamScale;
        di.innerMat.uniforms.uOpacity.value = 0.14 * beamScale;
        di.moteMat.opacity = (0.14 + glowAmt * 0.42) * flicker;

        // Drift illuminated cinema dust motes gently across the projector shaft
        const pos = di.moteGeo.attributes.position.array;
        const sd = di.mSeeds;
        const cnt = sd.length / 3;
        for (let i = 0; i < cnt; i++) {
          const t = sd[i * 3 + 0];
          const rad = sd[i * 3 + 1];
          const ang = sd[i * 3 + 2] + elapsed * (0.14 + (i % 5) * 0.03);
          pos[i * 3 + 0] = Math.cos(ang) * rad + Math.sin(elapsed * 0.8 + i) * 0.45;
          pos[i * 3 + 1] = Math.sin(ang) * rad + Math.cos(elapsed * 0.7 + i) * 0.35;
          pos[i * 3 + 2] = t * di.beamLen;
        }
        di.moteGeo.attributes.position.needsUpdate = true;
      }
    }

    // Animate chasing warm Art-Deco marquee bulbs around the 66 Drive-In screen!
    for (const mq of this.marquees) {
      if (!mq.parentNode.visible) continue;
      const step = Math.floor(elapsed * 6.0);
      for (let i = 0; i < mq.count; i++) {
        const lit = (i + step) % 3 !== 0;
        const mult = lit ? (1.1 + glowAmt * 1.2) : (0.28 + glowAmt * 0.15);
        _tmpC.setRGB(1.0 * mult, 0.86 * mult, 0.56 * mult);
        mq.mesh.setColorAt(i, _tmpC);
      }
      if (mq.mesh.instanceColor) mq.mesh.instanceColor.needsUpdate = true;
    }

    // 4) Update Destructible Service Station Gas Pumps (Ramming, Chain Reaction & Burning Stumps!)
    const pc = this.combat.getPlayerCar();
    const pSpd = Math.hypot(pc.vx || 0, pc.vz || 0);
    for (const pump of this.gasPumps) {
      // If parent ServiceStation collapsed, auto-detonate remaining pumps in chain reaction!
      if (!pump.stationNode.visible && !pump.destroyed) {
        this._detonateGasPump(pump, null, true);
        continue;
      }
      if (pump.chainTimer >= 0 && !pump.destroyed) {
        pump.chainTimer -= dt;
        if (pump.chainTimer <= 0) {
          this._detonateGasPump(pump, pump.chainOwner, false);
          continue;
        }
      }
      if (pump.destroyed) {
        if (pump.burnTimer > 0) {
          pump.burnTimer -= dt;
          pump.smokeCd -= dt;
          if (pump.smokeCd <= 0) {
            pump.smokeCd = 0.22;
            this.combat.spawnFlipbook("flame_loop", pump.wx, pump.wy - 0.4, pump.wz, 0.65, { vy: 1.5, color: 0xff7b1a, fps: 18 });
            this.combat.spawnFlipbook("smoke_puff", pump.wx, pump.wy + 0.4, pump.wz, 0.85, { vy: 2.8, color: 0x352e28, opacity: 0.68 });
          }
        }
        pump.respawnTimer -= dt;
        if (pump.respawnTimer <= 0 && pump.stationNode.visible) {
          pump.destroyed = false;
          pump.hp = pump.maxHp;
          pump.intact.visible = true;
          pump.stump.visible = false;
        }
        continue;
      }
      // Player or AI ramming a gas pump triggers chain explosion!
      if (this.combat.player.deadTimer <= 0 && pSpd > 9.0 && Math.hypot(pc.x - pump.wx, pc.z - pump.wz) < 3.0) {
        this._detonateGasPump(pump, "player", true);
        continue;
      }
      for (const e of this.combat.enemies) {
        if (e.alive && Math.hypot(e.x - pump.wx, e.z - pump.wz) < 2.9 && Math.abs(e.speed) > 8.0) {
          this._detonateGasPump(pump, e, true);
          break;
        }
      }
    }

    // 5) Animate Wind-Fluttering Station Pennants, Highway Signs & Rolling Desert Tumbleweeds!
    for (const pen of this.pennants) {
      pen.mesh.rotation.x = Math.sin(elapsed * 5.2 + pen.phase) * 0.34;
      pen.mesh.rotation.z = Math.cos(elapsed * 3.8 + pen.phase) * 0.22;
    }
    for (const sg of this.swaySigns) {
      if (!sg.node.visible) continue;
      const gust = Math.sin(elapsed * 1.9 + sg.phase) * 0.032 + Math.sin(elapsed * 4.4 + sg.phase * 1.7) * 0.012;
      sg.node.rotation.z = sg.baseRotZ + gust;
      sg.node.rotation.x = sg.baseRotX + gust * 0.5;
    }

    const w = meta?.world;
    if (w) {
      for (const tw of this.tumbleweeds) {
        tw.x += tw.speed * dt;
        tw.z += (tw.driftZ + Math.sin(elapsed * 0.6 + tw.bouncePhase) * 0.8) * dt;
        if (tw.x > w.max_x - 24) tw.x = w.min_x + 28;
        if (tw.z > w.max_z - 24) tw.z = w.min_z + 28;
        if (tw.z < w.min_z + 24) tw.z = w.max_z - 28;
        const gy = this.sampleHeight(tw.x, tw.z);
        const hop = Math.abs(Math.sin(elapsed * (tw.speed * 0.85) + tw.bouncePhase)) * 0.42 * tw.sc;
        tw.mesh.position.set(tw.x, gy + 0.64 * tw.sc + hop, tw.z);
        tw.mesh.rotation.z -= (tw.speed / Math.max(0.5, tw.sc)) * dt;
        tw.mesh.rotation.x += 0.7 * dt;
      }
    }
  }
}
