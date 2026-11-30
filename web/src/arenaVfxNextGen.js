import * as THREE from "three";

// ---------------------------------------------------------------------------
// Vigilante 8: 2nd Offense — Pillar 5: AAA Next-Gen Volumetric Explosions,
// Dynamic Flickering Lights & Physics-Bouncing Sparks Engine (WebGL2)
//   1) 6-Slot Pooled Dynamic Flickering Blast & Muzzle PointLights
//   2) True 3D Displaced Blackbody Pyroclastic Fireball Cores (HDR Bloom!)
//   3) 180 GPU-Instanced Sun-Lit & Fire-Underlit Volumetric Smoke Plumes
//   4) 700 GPU-Instanced Physics-Bouncing Velocity-Aligned Hot Sparks
//   5) 240 GPU-Instanced Buoyant Swirling Fire Embers (Thermal Updraft)
//   6) 3D Fresnel Air-Compression Shock Domes + Radial Ground Blast Dust
//   7) Flaming Tumbling Metal Shrapnel + 3D HDR Star Muzzle Flashes
// ---------------------------------------------------------------------------

const MAX_LIGHTS = 3;
const MAX_FIREBALLS = 16;
const MAX_DOMES = 12;
const MAX_SPARKS = 420;
const MAX_EMBERS = 140;
const MAX_SMOKE = 110;
const MAX_SHRAPNEL = 32;
const MAX_MUZZLES = 12;

const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _velDir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _col = new THREE.Color();
const _colB = new THREE.Color();
const _colC = new THREE.Color();

// ---------------------------------------------------------------------------
// 1. 3D Pyroclastic Boiling Blackbody Fireball ShaderMaterial
// ---------------------------------------------------------------------------
function createPyroclasticFireballMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uAge: { value: 0 }, // 0..1 normalized lifetime
      uSeed: { value: 0 },
      uAccent: { value: new THREE.Color(0xff7a1a) },
      uTintMix: { value: 0.0 }, // 0 = classic blackbody fire, >0 = alien green / cyan plasma
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uAge;
      uniform float uSeed;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vObjPos;
      varying float vDisp;

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float n000 = hash31(i + vec3(0,0,0));
        float n100 = hash31(i + vec3(1,0,0));
        float n010 = hash31(i + vec3(0,1,0));
        float n110 = hash31(i + vec3(1,1,0));
        float n001 = hash31(i + vec3(0,0,1));
        float n101 = hash31(i + vec3(1,0,1));
        float n011 = hash31(i + vec3(0,1,1));
        float n111 = hash31(i + vec3(1,1,1));
        float nx00 = mix(n000, n100, f.x);
        float nx10 = mix(n010, n110, f.x);
        float nx01 = mix(n001, n101, f.x);
        float nx11 = mix(n011, n111, f.x);
        return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
      }

      void main() {
        vec3 nrm = normalize(position);
        // Boiling outward pyroclastic cauliflower lobes rising upward!
        vec3 sampleP = nrm * 2.4 + vec3(uSeed * 5.7, -uTime * 2.6 - uAge * 1.9, uSeed * 3.1);
        float n1 = noise3(sampleP);
        float n2 = noise3(sampleP * 2.15 + vec3(4.2, -uTime * 3.4, 1.7));
        float disp = (n1 * 0.68 + n2 * 0.32);
        vDisp = disp;
        vObjPos = nrm;

        float amp = 0.32 + uAge * 0.36;
        vec3 displaced = position + nrm * ((disp - 0.38) * amp);
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vNormalV = normalize(normalMatrix * nrm);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uAge;
      uniform float uSeed;
      uniform vec3 uAccent;
      uniform float uTintMix;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying vec3 vObjPos;
      varying float vDisp;

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = mix(mix(hash31(i), hash31(i+vec3(1,0,0)), f.x), mix(hash31(i+vec3(0,1,0)), hash31(i+vec3(1,1,0)), f.x), f.y);
        float b = mix(mix(hash31(i+vec3(0,0,1)), hash31(i+vec3(1,0,1)), f.x), mix(hash31(i+vec3(0,1,1)), hash31(i+vec3(1,1,1)), f.x), f.y);
        return mix(a, b, f.z);
      }

      void main() {
        float fresnel = clamp(dot(normalize(vNormalV), normalize(vViewDir)), 0.0, 1.0);
        vec3 p = normalize(vObjPos) * 3.4 + vec3(uSeed * 9.3, -uTime * 3.2, uSeed * 4.1);
        float fbm = noise3(p) * 0.58 + noise3(p * 2.2 + 2.7) * 0.28 + noise3(p * 4.5 - 1.3) * 0.14;

        // Pyroclastic erosion dissolve as the fireball expands and burns out
        float erodeMask = (fbm * 0.72 + vDisp * 0.28) * (0.45 + 0.55 * fresnel);
        float threshold = smoothstep(0.28, 0.96, uAge) * 0.84;
        float alpha = smoothstep(threshold, threshold + 0.22, erodeMask) * pow(fresnel, 0.45);
        alpha *= (1.0 - smoothstep(0.76, 1.0, uAge));
        if (alpha <= 0.015) discard;

        // Physical blackbody heat map: deep boiling crevices glow incandescent gold-orange while outer lobes billow into dark charcoal soot!
        float earlyFlash = (1.0 - smoothstep(0.0, 0.28, uAge)) * 0.28;
        float heat = clamp((1.0 - uAge * 1.12) * 0.56 + (0.64 - vDisp) * 0.92 + (fbm - 0.46) * 0.68 + fresnel * 0.16 + earlyFlash, 0.0, 1.15);

        vec3 soot   = vec3(0.05, 0.04, 0.04);
        vec3 darkR  = vec3(0.68, 0.09, 0.01);
        vec3 orange = vec3(1.55, 0.40, 0.04);
        vec3 gold   = vec3(2.15, 1.08, 0.20);
        vec3 white  = vec3(2.45, 1.92, 0.98);

        vec3 fireCol = mix(soot, darkR, smoothstep(0.22, 0.46, heat));
        fireCol = mix(fireCol, orange, smoothstep(0.44, 0.68, heat));
        fireCol = mix(fireCol, gold,   smoothstep(0.66, 0.90, heat));
        fireCol = mix(fireCol, white,  smoothstep(0.92, 1.14, heat));

        // Optional alien-green / electric-cyan plasma tint for special weapons & Giant Ant!
        if (uTintMix > 0.01) {
          vec3 plasma = mix(soot, uAccent * 1.85, smoothstep(0.24, 0.78, heat));
          plasma = mix(plasma, vec3(2.0, 2.5, 2.3), smoothstep(0.90, 1.14, heat));
          fireCol = mix(fireCol, plasma, uTintMix);
        }

        gl_FragColor = vec4(fireCol, clamp(alpha * 1.12, 0.0, 0.97));
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// 2. 3D Fresnel Air-Compression Pressure Shock Dome ShaderMaterial
// ---------------------------------------------------------------------------
function createShockDomeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xffbe66) },
      uOpacity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying float vY;
      void main() {
        vY = position.y;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      varying float vY;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vViewDir))), 2.8);
        float groundFade = smoothstep(-0.05, 0.22, vY);
        float a = rim * groundFade * uOpacity;
        if (a <= 0.004) discard;
        gl_FragColor = vec4(uColor * 1.55, a);
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// 3. Sun-Lit & Fire-Underlit Volumetric Billowing Smoke Plumes ShaderMaterial
// ---------------------------------------------------------------------------
function createVolumetricSmokeMaterial(sunDirRef) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: sunDirRef },
      uSunColor: { value: new THREE.Color(0xffe0aa) },
      uAmbientColor: { value: new THREE.Color(0x3a3234) },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aOffset;
      attribute vec4 aParams; // x=size, y=alpha, z=fireGlow, w=seed
      attribute vec3 aTint;   // per-plume smoke tint (charcoal soot, desert dust, teal homing trail, etc.)
      varying vec2 vUv;
      varying float vAlpha;
      varying float vFire;
      varying float vSeed;
      varying vec3 vTint;
      void main() {
        vUv = uv;
        vAlpha = aParams.y;
        vFire = aParams.z;
        vSeed = aParams.w;
        vTint = aTint;

        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float ang = aParams.w * 6.2831 + aParams.z * 0.45;
        float ca = cos(ang), sa = sin(ang);
        vec2 rotPos = vec2(position.x * ca - position.y * sa, position.x * sa + position.y * ca);
        vec3 worldPos = aOffset + (camRight * rotPos.x + camUp * rotPos.y) * aParams.x;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uAmbientColor;
      uniform float uTime;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vFire;
      varying float vSeed;
      varying vec3 vTint;

      float hash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 19.19);
        return fract(p.x * p.y);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        if (vAlpha <= 0.005) discard;
        vec2 p = vUv * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;

        // Multi-octave billowing cauliflower smoke texture
        vec2 nUv = vUv * 3.2 + vec2(vSeed * 9.7, -uTime * 0.34);
        float n = noise(nUv) * 0.56 + noise(nUv * 2.15 + 3.7) * 0.30 + noise(nUv * 4.3 - 1.9) * 0.14;
        float r = sqrt(r2);
        float edge = smoothstep(1.0, 0.22, r + (n - 0.5) * 0.46);
        if (edge <= 0.012) discard;

        // Pseudo-3D spherical normal shaded by live Arizona sun/moon + turbulent self-shadowing!
        float nz = sqrt(max(0.0, 1.0 - r2));
        vec3 sphereN = normalize(vec3(p.x * 0.92 + (n - 0.5) * 0.35, p.y * 0.92 + 0.12, nz));
        float sunLit = clamp(dot(sphereN, normalize(vec3(uSunDir.x, max(uSunDir.y, 0.22), 0.62))) * 0.58 + 0.42, 0.0, 1.0);
        float rimLight = pow(1.0 - nz, 2.2) * sunLit * 0.32;

        vec3 darkSmoke = uAmbientColor * vTint * (0.48 + 0.42 * n);
        vec3 litSmoke  = mix(darkSmoke, uSunColor * vTint * 0.85, sunLit * 0.78) + uSunColor * rimLight * 0.35;

        // Rich molten-orange internal fire illumination from explosion core without washing out billowing dark smoke!
        float fireMask = smoothstep(0.55, -0.58, p.y) * smoothstep(0.92, 0.08, r);
        vec3 fireCol = mix(vec3(0.95, 0.22, 0.02), vec3(1.75, 0.72, 0.16), fireMask * (0.4 + 0.6 * n));
        vec3 finalCol = mix(litSmoke, fireCol, clamp(vFire * (0.30 + 0.72 * fireMask), 0.0, 0.92));

        gl_FragColor = vec4(finalCol, edge * vAlpha);
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// 4. 3D Star-Shaped Volumetric HDR Muzzle Flash Geometry
// ---------------------------------------------------------------------------
function createMuzzleStarGeometry() {
  // 3 crossed stretched diamonds forming a volumetric 3D star-burst muzzle flash!
  const positions = [];
  const uvs = [];
  const indices = [];
  const angles = [0, Math.PI / 3, (2 * Math.PI) / 3];
  for (let i = 0; i < 3; i++) {
    const ca = Math.cos(angles[i]);
    const sa = Math.sin(angles[i]);
    const b = i * 4;
    const rx = 0.46;
    const len = 1.35;
    positions.push(
      -rx * ca, -rx * sa, 0,
       rx * ca,  rx * sa, 0,
       rx * ca * 0.35,  rx * sa * 0.35, len,
      -rx * ca * 0.35, -rx * sa * 0.35, len
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  return g;
}

function createMuzzleFlashTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 16, 2, 32, 32, 32);
  g.addColorStop(0.0, "rgba(255,255,245,1.0)");
  g.addColorStop(0.32, "rgba(255,215,115,0.92)");
  g.addColorStop(0.68, "rgba(255,115,25,0.38)");
  g.addColorStop(1.0, "rgba(255,70,0,0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class NextGenVfxSystem {
  constructor(parentGroup, sampleHeight, sunDirRef, viewPosition = null) {
    this.sampleHeight = sampleHeight;
    this.viewPosition = viewPosition;
    this.lightBudget = MAX_LIGHTS;
    this.particleScale = 1;
    this.smokeEmission = 0;
    this.group = new THREE.Group();
    this.group.name = "arena_nextgen_vfx";
    parentGroup.add(this.group);

    // -----------------------------------------------------------------------
    // 1) 6-Slot Pooled Dynamic Flickering Blast & Muzzle PointLights
    // -----------------------------------------------------------------------
    this.lightPool = [];
    for (let i = 0; i < MAX_LIGHTS; i++) {
      const l = new THREE.PointLight(0xff8c2b, 0, 86, 1.28);
      l.visible = false;
      this.group.add(l);
      this.lightPool.push({
        light: l,
        baseIntensity: 0,
        intensity: 0,
        decay: 6.5,
        age: 0,
        flicker: false,
        hotHex: 0xffe49c,
        coolHex: 0xd93206,
        seed: i * 1.91,
      });
    }
    this.lightCursor = 0;

    // -----------------------------------------------------------------------
    // 2) 3D Displaced Pyroclastic Fireball Core Pool (24 simultaneous!)
    // -----------------------------------------------------------------------
    this.fireballGeo = new THREE.IcosahedronGeometry(1.0, 3);
    this.fireballs = [];
    for (let i = 0; i < MAX_FIREBALLS; i++) {
      const mat = createPyroclasticFireballMaterial();
      const mesh = new THREE.Mesh(this.fireballGeo, mat);
      mesh.visible = false;
      mesh.userData.noGTAO = true;
      this.group.add(mesh);
      this.fireballs.push({
        active: false,
        mesh,
        mat,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        startScale: 0.6,
        maxScale: 4.5,
        age: 0,
        life: 0.9,
      });
    }
    this.fireballCursor = 0;

    // -----------------------------------------------------------------------
    // 3) 3D Fresnel Air-Compression Shock Domes (16 simultaneous!)
    // -----------------------------------------------------------------------
    this.domeGeo = new THREE.SphereGeometry(1.0, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
    this.domes = [];
    for (let i = 0; i < MAX_DOMES; i++) {
      const mat = createShockDomeMaterial();
      const mesh = new THREE.Mesh(this.domeGeo, mat);
      mesh.visible = false;
      mesh.userData.noGTAO = true;
      this.group.add(mesh);
      this.domes.push({
        active: false,
        mesh,
        mat,
        age: 0,
        life: 0.32,
        maxScale: 12.0,
      });
    }
    this.domeCursor = 0;

    // -----------------------------------------------------------------------
    // 4) 700 GPU-Instanced Physics-Bouncing Hot Sparks (1 single draw call!)
    // -----------------------------------------------------------------------
    const sparkGeo = new THREE.BoxGeometry(0.072, 0.78, 0.072);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.userData.noGTAO = true;
    this.group.add(this.sparkMesh);

    this.sparks = Array.from({ length: MAX_SPARKS }, () => ({
      active: false,
      x: 0, y: -999, z: 0,
      vx: 0, vy: 0, vz: 0,
      age: 0, life: 1,
      hotColor: 0xfff2ba,
      coolColor: 0xff4c00,
    }));
    this.sparkCursor = 0;
    this._zeroInstanced(this.sparkMesh, MAX_SPARKS, 0xffaa33);

    // -----------------------------------------------------------------------
    // 5) 240 GPU-Instanced Buoyant Swirling Thermal Fire Embers (1 draw call!)
    // -----------------------------------------------------------------------
    const emberGeo = new THREE.OctahedronGeometry(0.11, 0);
    const emberMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.emberMesh = new THREE.InstancedMesh(emberGeo, emberMat, MAX_EMBERS);
    this.emberMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.emberMesh.frustumCulled = false;
    this.emberMesh.userData.noGTAO = true;
    this.group.add(this.emberMesh);

    this.embers = Array.from({ length: MAX_EMBERS }, () => ({
      active: false,
      x: 0, y: -999, z: 0,
      vx: 0, vy: 0, vz: 0,
      swirlR: 1.5,
      swirlSpd: 3.0,
      phase: 0,
      age: 0,
      life: 2.0,
      colorHex: 0xff8c24,
    }));
    this.emberCursor = 0;
    this._zeroInstanced(this.emberMesh, MAX_EMBERS, 0xff8c24);

    // -----------------------------------------------------------------------
    // 6) 180 GPU-Instanced Sun-Lit & Fire-Underlit Volumetric Smoke Plumes
    // -----------------------------------------------------------------------
    const basePlane = new THREE.PlaneGeometry(1, 1);
    this.smokeGeo = new THREE.InstancedBufferGeometry();
    this.smokeGeo.index = basePlane.index;
    this.smokeGeo.attributes.position = basePlane.attributes.position;
    this.smokeGeo.attributes.uv = basePlane.attributes.uv;
    this.smokeOffsets = new Float32Array(MAX_SMOKE * 3);
    this.smokeParams = new Float32Array(MAX_SMOKE * 4);
    this.smokeTints = new Float32Array(MAX_SMOKE * 3);
    this.smokeGeo.setAttribute("aOffset", new THREE.InstancedBufferAttribute(this.smokeOffsets, 3));
    this.smokeGeo.setAttribute("aParams", new THREE.InstancedBufferAttribute(this.smokeParams, 4));
    this.smokeGeo.setAttribute("aTint", new THREE.InstancedBufferAttribute(this.smokeTints, 3));
    this.smokeGeo.instanceCount = MAX_SMOKE;

    this.smokeMat = createVolumetricSmokeMaterial(sunDirRef);
    this.smokeMesh = new THREE.Mesh(this.smokeGeo, this.smokeMat);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.userData.noGTAO = true;
    this.group.add(this.smokeMesh);

    this.smokes = Array.from({ length: MAX_SMOKE }, () => ({
      active: false,
      x: 0, y: -999, z: 0,
      vx: 0, vy: 0, vz: 0,
      size: 1, grow: 2,
      age: 0, life: 1,
      maxAlpha: 0.7,
      fireInit: 0,
      buoyancy: 0.75,
      drag: 1.15,
      seed: Math.random(),
      tr: 0.85, tg: 0.80, tb: 0.76,
    }));
    this.smokeCursor = 0;

    // -----------------------------------------------------------------------
    // 7) 48 Flaming Spinning Metallic Shrapnel Chunks (1 Instanced Draw Call!)
    // -----------------------------------------------------------------------
    const shrapGeo = new THREE.DodecahedronGeometry(0.28, 0);
    shrapGeo.scale(1.6, 0.35, 0.9);
    const shrapMat = new THREE.MeshStandardMaterial({
      color: 0x3b3530,
      metalness: 0.82,
      roughness: 0.38,
      emissive: new THREE.Color(0xff4a08),
      emissiveIntensity: 0.9,
    });
    this.shrapMesh = new THREE.InstancedMesh(shrapGeo, shrapMat, MAX_SHRAPNEL);
    this.shrapMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shrapMesh.frustumCulled = false;
    this.shrapMesh.castShadow = false;
    this.group.add(this.shrapMesh);

    this.shrapnels = Array.from({ length: MAX_SHRAPNEL }, () => ({
      active: false,
      x: 0, y: -999, z: 0,
      vx: 0, vy: 0, vz: 0,
      rx: 0, ry: 0, rz: 0,
      vrx: 0, vry: 0, vrz: 0,
      sc: 1,
      age: 0, life: 1.8,
      smokeCd: 0,
    }));
    this.shrapCursor = 0;
    this._zeroInstanced(this.shrapMesh, MAX_SHRAPNEL, 0x554840);

    // -----------------------------------------------------------------------
    // 8) 3D Volumetric HDR Muzzle Flashes Pool (16 simultaneous!)
    // -----------------------------------------------------------------------
    const mGeo = createMuzzleStarGeometry();
    const mTex = createMuzzleFlashTexture();
    this.muzzles = [];
    for (let i = 0; i < MAX_MUZZLES; i++) {
      const mMat = new THREE.MeshBasicMaterial({
        map: mTex,
        color: 0xffd27a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(mGeo, mMat);
      mesh.visible = false;
      mesh.userData.noGTAO = true;
      this.group.add(mesh);
      this.muzzles.push({ active: false, mesh, mat: mMat, age: 0, life: 0.08, baseScale: 1 });
    }
    this.muzzleCursor = 0;
  }

  _zeroInstanced(mesh, count, defaultHex) {
    _mat4.makeScale(0, 0, 0);
    _col.setHex(defaultHex);
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, _mat4);
      mesh.setColorAt(i, _col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  clear() {
    for (const s of this.sparks) s.active = false;
    this._zeroInstanced(this.sparkMesh, MAX_SPARKS, 0xffaa33);
    for (const em of this.embers) em.active = false;
    this._zeroInstanced(this.emberMesh, MAX_EMBERS, 0xff8c24);
    for (const sh of this.shrapnels) sh.active = false;
    this._zeroInstanced(this.shrapMesh, MAX_SHRAPNEL, 0x554840);
    for (const sm of this.smokes) sm.active = false;
    this.smokeParams.fill(0);
    this.smokeGeo.attributes.aParams.needsUpdate = true;
    for (const fb of this.fireballs) { fb.active = false; fb.mesh.visible = false; }
    for (const dm of this.domes) { dm.active = false; dm.mesh.visible = false; }
    for (const mz of this.muzzles) { mz.active = false; mz.mesh.visible = false; }
    for (const slot of this.lightPool) {
      slot.intensity = 0;
      slot.baseIntensity = 0;
      slot.light.intensity = 0;
      slot.light.visible = this.lightPool.indexOf(slot) < this.lightBudget;
    }
  }

  setVisible(visible) {
    this.group.visible = visible;
  }

  setQuality({ lights = 1, particles = 0.6 }) {
    this.lightBudget = Math.max(0, Math.min(MAX_LIGHTS, lights));
    this.particleScale = particles;
    this.lightPool.forEach((slot, index) => {
      // A constant light count avoids compiling a new shader variant on each blast.
      slot.light.visible = index < this.lightBudget;
      if (index >= this.lightBudget) { slot.light.intensity = 0; slot.baseIntensity = 0; }
    });
  }

  _nearView(x, z) {
    return !this.viewPosition || Math.hypot(this.viewPosition.x - x, this.viewPosition.z - z) < 180;
  }

  syncLighting(sunDir, sunColorHex, nightFactor) {
    this.smokeMat.uniforms.uSunDir.value.copy(sunDir);
    this.smokeMat.uniforms.uSunColor.value.setHex(sunColorHex);
    this.smokeMat.uniforms.uAmbientColor.value.setHex(nightFactor > 0.5 ? 0x161d2e : 0x3b312d);
  }

  flashLight(x, y, z, colorHex = 0xff8c2b, intensity = 38, distance = 74, decay = 8.0, flicker = false) {
    if (!this.group.visible || !this.lightBudget || !this._nearView(x, z)) return;
    const slot = this.lightPool[this.lightCursor % this.lightBudget];
    this.lightCursor = (this.lightCursor + 1) % this.lightBudget;
    slot.light.position.set(x, y, z);
    slot.light.color.setHex(colorHex);
    slot.light.distance = distance;
    slot.baseIntensity = intensity;
    slot.intensity = intensity;
    slot.decay = decay;
    slot.age = 0;
    slot.flicker = flicker;
    slot.hotHex = flicker ? 0xfff0b8 : colorHex;
    slot.coolHex = colorHex;
    slot.light.intensity = intensity;
    slot.light.visible = true;
  }

  spawnMuzzleFlash(x, y, z, yaw, pitch = 0, scale = 1.0, colorHex = 0xffd27a) {
    if (!this.group.visible) return;
    const mz = this.muzzles[this.muzzleCursor];
    this.muzzleCursor = (this.muzzleCursor + 1) % MAX_MUZZLES;
    mz.active = true;
    mz.age = 0;
    mz.life = 0.065 + scale * 0.035;
    mz.baseScale = scale;
    mz.mesh.position.set(x, y, z);
    mz.mesh.rotation.order = "YXZ";
    mz.mesh.rotation.set(pitch, yaw, Math.random() * Math.PI * 2);
    mz.mesh.scale.setScalar(scale);
    mz.mat.color.setHex(colorHex);
    mz.mat.opacity = 1.0;
    mz.mesh.visible = true;
  }

  spawnSmokePlume(x, y, z, opts = {}) {
    if (!this.group.visible || !this._nearView(x, z)) return;
    this.smokeEmission += this.particleScale;
    if (this.smokeEmission < 1) return;
    this.smokeEmission -= 1;
    const sm = this.smokes[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE;
    sm.active = true;
    sm.x = x;
    sm.y = y;
    sm.z = z;
    sm.vx = opts.vx ?? 0;
    sm.vy = opts.vy ?? 2.2;
    sm.vz = opts.vz ?? 0;
    sm.size = opts.size ?? 1.8;
    sm.grow = opts.grow ?? 2.6;
    sm.age = 0;
    sm.life = opts.life ?? 1.4;
    sm.maxAlpha = opts.opacity ?? 0.65;
    sm.fireInit = opts.fire ?? 0.0;
    sm.buoyancy = opts.buoyancy ?? 0.65;
    sm.drag = opts.drag ?? 1.25;
    sm.seed = Math.random();
    _col.setHex(opts.color ?? 0xd2c4b4);
    sm.tr = _col.r;
    sm.tg = _col.g;
    sm.tb = _col.b;
  }

  spawnSparkBurst(x, y, z, count = 28, speed = 18, colorHot = 0xfff2ba, colorCool = 0xff5208) {
    if (!this.group.visible || !this._nearView(x, z)) return;
    count = Math.max(1, Math.round(count * this.particleScale));
    for (let i = 0; i < count; i++) {
      const sp = this.sparks[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const theta = Math.random() * Math.PI * 2;
      const elev = 0.18 + Math.random() * 0.92;
      const spd = speed * (0.42 + Math.random() * 0.95);
      sp.active = true;
      sp.x = x + (Math.random() - 0.5) * 0.45;
      sp.y = y + Math.random() * 0.45;
      sp.z = z + (Math.random() - 0.5) * 0.45;
      sp.vx = Math.cos(theta) * Math.cos(elev) * spd;
      sp.vy = Math.sin(elev) * spd + 3.4;
      sp.vz = Math.sin(theta) * Math.cos(elev) * spd;
      sp.age = 0;
      sp.life = 0.48 + Math.random() * 0.72;
      sp.hotColor = colorHot;
      sp.coolColor = colorCool;
    }
  }

  spawnEmberBurst(x, y, z, count = 20, scale = 1.0, colorHex = 0xff9a28) {
    if (!this.group.visible || !this._nearView(x, z)) return;
    count = Math.max(1, Math.round(count * this.particleScale));
    for (let i = 0; i < count; i++) {
      const em = this.embers[this.emberCursor];
      this.emberCursor = (this.emberCursor + 1) % MAX_EMBERS;
      const ang = Math.random() * Math.PI * 2;
      const rad = (0.5 + Math.random() * 2.2) * scale;
      em.active = true;
      em.x = x + Math.cos(ang) * rad;
      em.y = y + Math.random() * 1.6 * scale;
      em.z = z + Math.sin(ang) * rad;
      em.vx = Math.cos(ang) * (1.2 + Math.random() * 3.0) * scale + 1.4;
      em.vy = (2.8 + Math.random() * 4.8) * Math.max(0.8, Math.min(1.6, scale));
      em.vz = Math.sin(ang) * (1.2 + Math.random() * 3.0) * scale;
      em.swirlR = 0.8 + Math.random() * 2.2;
      em.swirlSpd = 2.4 + Math.random() * 3.8;
      em.phase = Math.random() * Math.PI * 2;
      em.age = 0;
      em.life = 1.6 + Math.random() * 1.9;
      em.colorHex = colorHex;
    }
  }

  spawnShrapnelBurst(x, y, z, count = 8, scale = 1.0) {
    if (!this.group.visible || !this._nearView(x, z)) return;
    count = Math.max(1, Math.round(count * this.particleScale));
    for (let i = 0; i < count; i++) {
      const sh = this.shrapnels[this.shrapCursor];
      this.shrapCursor = (this.shrapCursor + 1) % MAX_SHRAPNEL;
      const ang = Math.random() * Math.PI * 2;
      const spd = (9.5 + Math.random() * 14.0) * Math.max(0.85, Math.min(1.5, scale));
      sh.active = true;
      sh.x = x + (Math.random() - 0.5) * 1.2 * scale;
      sh.y = y + (0.4 + Math.random() * 1.2) * scale;
      sh.z = z + (Math.random() - 0.5) * 1.2 * scale;
      sh.vx = Math.cos(ang) * spd;
      sh.vy = (8.5 + Math.random() * 11.0) * Math.max(0.85, Math.min(1.4, scale));
      sh.vz = Math.sin(ang) * spd;
      sh.rx = Math.random() * 6;
      sh.ry = Math.random() * 6;
      sh.rz = Math.random() * 6;
      sh.vrx = (Math.random() - 0.5) * 16;
      sh.vry = (Math.random() - 0.5) * 16;
      sh.vrz = (Math.random() - 0.5) * 16;
      sh.sc = (0.7 + Math.random() * 0.9) * Math.max(0.8, Math.min(1.4, scale));
      sh.age = 0;
      sh.life = 1.6 + Math.random() * 1.1;
      sh.smokeCd = 0;
    }
  }

  _spawnFireballCore(x, y, z, startScale, maxScale, life, vy, accentHex, tintMix) {
    const fb = this.fireballs[this.fireballCursor];
    this.fireballCursor = (this.fireballCursor + 1) % MAX_FIREBALLS;
    fb.active = true;
    fb.x = x;
    fb.y = y;
    fb.z = z;
    fb.vx = (Math.random() - 0.5) * 2.2;
    fb.vy = vy;
    fb.vz = (Math.random() - 0.5) * 2.2;
    fb.startScale = startScale;
    fb.maxScale = maxScale;
    fb.age = 0;
    fb.life = life;
    fb.mat.uniforms.uSeed.value = Math.random() * 10.0;
    fb.mat.uniforms.uAge.value = 0;
    fb.mat.uniforms.uAccent.value.setHex(accentHex);
    fb.mat.uniforms.uTintMix.value = tintMix;
    fb.mesh.position.set(x, y, z);
    fb.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    fb.mesh.scale.setScalar(startScale);
    fb.mesh.visible = true;
  }

  _spawnShockDome(x, y, z, maxScale, life, colorHex) {
    const dm = this.domes[this.domeCursor];
    this.domeCursor = (this.domeCursor + 1) % MAX_DOMES;
    dm.active = true;
    dm.age = 0;
    dm.life = life;
    dm.maxScale = maxScale;
    dm.mat.uniforms.uColor.value.setHex(colorHex);
    dm.mat.uniforms.uOpacity.value = 0.85;
    dm.mesh.position.set(x, y, z);
    dm.mesh.scale.setScalar(0.6);
    dm.mesh.visible = true;
  }

  /**
   * Master AAA Next-Gen Volumetric Explosion Sequence!
   */
  spawnVolumetricExplosion(x, y, z, scale = 1.0, isBigKill = false, accentHex = 0xff8c2b) {
    if (!this.group.visible) return;
    const sc = Math.max(0.65, Math.min(2.6, scale));
    const gy = this.sampleHeight(x, z);
    const cy = Math.max(y, gy + 0.45);

    // Detect non-fire special colors (alien green, plasma cyan, purple lunar gravity)
    _colC.setHex(accentHex);
    const isSpecialTint = _colC.g > 0.72 && _colC.r < 0.45 || _colC.b > 0.72;
    const tintMix = isSpecialTint ? 0.82 : 0.0;

    // 1) High-Energy Flickering Dynamic Blast PointLight (illuminates cliffs, cars & asphalt!)
    this.flashLight(
      x,
      cy + 3.4 * sc,
      z,
      accentHex,
      (isBigKill ? 125 : 82) * Math.min(1.8, sc),
      72 + sc * 26,
      isBigKill ? 3.2 : 5.0,
      true
    );

    // 2) Boiling 3D Pyroclastic Blackbody Fireball Cluster (central core + rising mushroom lobes!)
    this._spawnFireballCore(x, cy + 1.1 * sc, z, 0.75 * sc, (isBigKill ? 4.3 : 3.2) * sc, isBigKill ? 1.15 : 0.82, 2.2 * sc, accentHex, tintMix);
    const subCount = isBigKill ? 3 : 2;
    for (let i = 0; i < subCount; i++) {
      const ang = (Math.PI * 2 * i) / subCount + Math.random() * 0.8;
      const off = (0.8 + Math.random() * 0.8) * sc;
      this._spawnFireballCore(
        x + Math.cos(ang) * off,
        cy + (0.65 + i * 0.75) * sc,
        z + Math.sin(ang) * off,
        0.5 * sc,
        (isBigKill ? 3.2 : 2.3) * sc,
        (isBigKill ? 1.32 : 0.92) + i * 0.12,
        (3.3 + i * 1.3) * sc,
        accentHex,
        tintMix
      );
    }

    // 3) Translucent 3D Fresnel Air-Compression Shock Dome!
    this._spawnShockDome(x, gy + 0.15, z, (isBigKill ? 18.5 : 12.0) * sc, isBigKill ? 0.38 : 0.28, accentHex);

    // 4) Physics-Bouncing Velocity-Stretched Hot Sparks!
    const sparkCount = Math.min(115, Math.round((isBigKill ? 84 : 44) * sc));
    this.spawnSparkBurst(x, cy + 0.9, z, sparkCount, 20 * Math.min(1.6, sc), 0xfff8cc, accentHex);

    // 5) Buoyant Swirling Thermal Fire Embers rising into the Arizona sky!
    const emberCount = Math.min(48, Math.round((isBigKill ? 34 : 18) * sc));
    this.spawnEmberBurst(x, cy + 1.0, z, emberCount, sc, isSpecialTint ? accentHex : 0xff9422);

    // 6) Flaming Spinning Metallic Shrapnel Chunks on big kills & heavy blasts!
    if (isBigKill || sc >= 1.2) {
      this.spawnShrapnelBurst(x, cy + 1.0, z, isBigKill ? 11 : 6, sc);
    }

    // 7) Towering Mushroom-Cloud Volumetric Smoke Plumes (fire-underlit & sun/moon-shaded!)
    const plumeCount = isBigKill ? 14 : 8;
    for (let i = 0; i < plumeCount; i++) {
      const ang = (Math.PI * 2 * i) / plumeCount + Math.random() * 0.55;
      const isCrown = i >= plumeCount - (isBigKill ? 5 : 3);
      const rad = (isCrown ? 1.4 : 0.7 + Math.random() * 1.5) * sc;
      this.spawnSmokePlume(
        x + Math.cos(ang) * rad,
        cy + (isCrown ? 2.6 : 0.8 + Math.random() * 1.3) * sc,
        z + Math.sin(ang) * rad,
        {
          vx: Math.cos(ang) * (isCrown ? 4.6 : 2.4 + Math.random() * 2.2) * sc + 1.6,
          vy: (isCrown ? 6.8 + Math.random() * 3.5 : 3.2 + Math.random() * 3.2) * sc,
          vz: Math.sin(ang) * (isCrown ? 4.6 : 2.4 + Math.random() * 2.2) * sc + 0.5,
          size: (isCrown ? 3.4 : 2.4 + Math.random() * 1.4) * sc,
          grow: (isCrown ? 5.2 : 3.4 + Math.random() * 1.8) * sc,
          life: (isBigKill ? 3.2 : 2.1) + Math.random() * 0.9,
          opacity: isBigKill ? 0.84 : 0.72,
          fire: isCrown ? 0.62 : 0.88,
          buoyancy: isCrown ? 1.05 : 0.75,
          drag: isCrown ? 0.95 : 1.25,
          color: 0x38302b,
        }
      );
    }

    // 8) Radial Ground-Hugging Desert Dust Skirt blasted outward across the crater/road!
    const dustCount = isBigKill ? 10 : 6;
    for (let i = 0; i < dustCount; i++) {
      const ang = (Math.PI * 2 * i) / dustCount + Math.random() * 0.35;
      const spd = (9.5 + Math.random() * 5.0) * sc;
      this.spawnSmokePlume(
        x + Math.cos(ang) * 1.8 * sc,
        gy + 0.65,
        z + Math.sin(ang) * 1.8 * sc,
        {
          vx: Math.cos(ang) * spd,
          vy: 0.75 + Math.random() * 0.9,
          vz: Math.sin(ang) * spd,
          size: 2.0 * sc,
          grow: 4.0 * sc,
          life: 1.15 + Math.random() * 0.45,
          opacity: 0.46,
          fire: 0.18,
          buoyancy: 0.12,
          drag: 2.35,
          color: 0xc8a374,
        }
      );
    }
  }

  update(dt, elapsed) {
    if (!this.group.visible) return;
    this.smokeMat.uniforms.uTime.value = elapsed;

    // 1) Update 6-Slot Dynamic Flickering Blast & Muzzle Light Pool
    for (const slot of this.lightPool) {
      if (slot.baseIntensity > 0.08) {
        slot.age += dt;
        slot.baseIntensity *= Math.exp(-slot.decay * dt);
        if (slot.flicker) {
          const fl = 0.78 + 0.22 * Math.sin(elapsed * 44.0 + slot.seed) * Math.cos(elapsed * 29.0 - slot.seed);
          slot.light.intensity = slot.baseIntensity * fl;
          const coolT = Math.min(1.0, slot.age * 1.85);
          slot.light.color.setHex(slot.hotHex).lerp(_colB.setHex(slot.coolHex), coolT);
        } else {
          slot.light.intensity = slot.baseIntensity;
        }
      } else if (slot.light.visible) {
        slot.baseIntensity = 0;
        slot.intensity = 0;
        slot.light.intensity = 0;
        // Leave budgeted lights registered at zero intensity for stable shaders.
      }
    }

    // 2) Update 3D Displaced Pyroclastic Blackbody Fireball Cores
    for (const fb of this.fireballs) {
      if (!fb.active) continue;
      fb.age += dt;
      if (fb.age >= fb.life) {
        fb.active = false;
        fb.mesh.visible = false;
        continue;
      }
      const t = fb.age / fb.life;
      fb.vy *= Math.exp(-1.2 * dt);
      fb.x += fb.vx * dt;
      fb.y += fb.vy * dt;
      fb.z += fb.vz * dt;
      // Explosive rapid expansion easing into buoyant billowing rise!
      const expand = 1.0 - Math.pow(1.0 - t, 3.2);
      const sc = fb.startScale + (fb.maxScale - fb.startScale) * expand;
      fb.mesh.position.set(fb.x, fb.y, fb.z);
      fb.mesh.scale.setScalar(sc);
      fb.mesh.rotation.y += dt * 0.85;
      fb.mat.uniforms.uTime.value = elapsed;
      fb.mat.uniforms.uAge.value = t;
    }

    // 3) Update 3D Fresnel Air-Compression Shock Domes
    for (const dm of this.domes) {
      if (!dm.active) continue;
      dm.age += dt;
      if (dm.age >= dm.life) {
        dm.active = false;
        dm.mesh.visible = false;
        continue;
      }
      const t = dm.age / dm.life;
      const sc = 0.8 + dm.maxScale * (1.0 - Math.pow(1.0 - t, 2.4));
      dm.mesh.scale.set(sc, sc * 0.72, sc);
      dm.mat.uniforms.uOpacity.value = 0.88 * Math.pow(1.0 - t, 1.8);
    }

    // 4) Update 700 Physics-Bouncing Velocity-Aligned Hot Sparks
    let sparksDirty = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      sparksDirty = true;
      sp.age += dt;
      if (sp.age >= sp.life) {
        sp.active = false;
        _mat4.makeScale(0, 0, 0);
        this.sparkMesh.setMatrixAt(i, _mat4);
        continue;
      }

      sp.vy -= 28.5 * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;

      const gy = this.sampleHeight(sp.x, sp.z) + 0.08;
      if (sp.y < gy) {
        sp.y = gy;
        sp.vy = Math.abs(sp.vy) * 0.50;
        sp.vx *= 0.74;
        sp.vz *= 0.74;
      }

      const t = sp.age / sp.life;
      const spd = Math.hypot(sp.vx, sp.vy, sp.vz);
      if (spd > 0.2) {
        _velDir.set(sp.vx / spd, sp.vy / spd, sp.vz / spd);
        _quat.setFromUnitVectors(_up, _velDir);
      } else {
        _quat.identity();
      }
      _pos.set(sp.x, sp.y, sp.z);
      const streakLen = Math.max(0.32, Math.min(2.8, spd * 0.08)) * (1.0 - t * 0.55);
      const thick = (1.0 - t * 0.55) * 1.08;
      _scale.set(thick, streakLen, thick);
      _mat4.compose(_pos, _quat, _scale);
      this.sparkMesh.setMatrixAt(i, _mat4);

      _col.setHex(sp.hotColor).lerp(_colB.setHex(sp.coolColor), Math.min(1, t * 1.35));
      _col.multiplyScalar(1.85 * (1.0 - t * 0.72)); // HDR > 1.0 triggers glowing Bloom!
      this.sparkMesh.setColorAt(i, _col);
    }
    if (sparksDirty) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    }

    // 5) Update 240 Buoyant Swirling Thermal Fire Embers
    let embersDirty = false;
    for (let i = 0; i < MAX_EMBERS; i++) {
      const em = this.embers[i];
      if (!em.active) continue;
      embersDirty = true;
      em.age += dt;
      if (em.age >= em.life) {
        em.active = false;
        _mat4.makeScale(0, 0, 0);
        this.emberMesh.setMatrixAt(i, _mat4);
        continue;
      }
      const t = em.age / em.life;
      em.vx *= Math.exp(-0.9 * dt);
      em.vz *= Math.exp(-0.9 * dt);
      em.vy = em.vy * Math.exp(-0.35 * dt) + 1.2 * dt;
      const swirl = elapsed * em.swirlSpd + em.phase;
      em.x += (em.vx + Math.cos(swirl) * em.swirlR) * dt;
      em.y += em.vy * dt;
      em.z += (em.vz + Math.sin(swirl) * em.swirlR) * dt;

      const flicker = 0.65 + 0.35 * Math.sin(elapsed * 22.0 + em.phase);
      const sc = (1.0 - t * 0.72) * (0.75 + 0.45 * flicker);
      _pos.set(em.x, em.y, em.z);
      _quat.identity();
      _scale.setScalar(sc);
      _mat4.compose(_pos, _quat, _scale);
      this.emberMesh.setMatrixAt(i, _mat4);

      _col.setHex(em.colorHex).multiplyScalar((2.4 * (1.0 - t) + 0.3) * flicker);
      this.emberMesh.setColorAt(i, _col);
    }
    if (embersDirty) {
      this.emberMesh.instanceMatrix.needsUpdate = true;
      if (this.emberMesh.instanceColor) this.emberMesh.instanceColor.needsUpdate = true;
    }

    // 6) Update 48 Flaming Spinning Metallic Shrapnel Chunks (with live smoke & spark ribbons!)
    let shrapDirty = false;
    for (let i = 0; i < MAX_SHRAPNEL; i++) {
      const sh = this.shrapnels[i];
      if (!sh.active) continue;
      shrapDirty = true;
      sh.age += dt;
      if (sh.age >= sh.life) {
        sh.active = false;
        _mat4.makeScale(0, 0, 0);
        this.shrapMesh.setMatrixAt(i, _mat4);
        continue;
      }
      sh.vy -= 26.0 * dt;
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.z += sh.vz * dt;
      sh.rx += sh.vrx * dt;
      sh.ry += sh.vry * dt;
      sh.rz += sh.vrz * dt;

      const gy = this.sampleHeight(sh.x, sh.z) + 0.14;
      if (sh.y < gy) {
        if (sh.vy < -5.5) this.spawnSparkBurst(sh.x, gy + 0.1, sh.z, 5, 8);
        sh.y = gy;
        sh.vy = Math.abs(sh.vy) * 0.42;
        sh.vx *= 0.68;
        sh.vz *= 0.68;
        sh.vrx *= 0.7;
        sh.vry *= 0.7;
      }

      sh.smokeCd -= dt;
      if (sh.smokeCd <= 0 && sh.age < sh.life * 0.78) {
        sh.smokeCd = 0.085;
        this.spawnSmokePlume(sh.x, sh.y, sh.z, {
          vy: 1.4,
          size: 0.65 * sh.sc,
          grow: 1.6,
          life: 0.75,
          opacity: 0.48,
          fire: sh.age < 0.55 ? 0.55 : 0.0,
          color: 0x453d37,
        });
      }

      const t = sh.age / sh.life;
      const sc = sh.sc * (t > 0.8 ? (1.0 - (t - 0.8) / 0.2) : 1.0);
      _pos.set(sh.x, sh.y, sh.z);
      _euler.set(sh.rx, sh.ry, sh.rz);
      _quat.setFromEuler(_euler);
      _scale.setScalar(sc);
      _mat4.compose(_pos, _quat, _scale);
      this.shrapMesh.setMatrixAt(i, _mat4);
    }
    if (shrapDirty) {
      this.shrapMesh.instanceMatrix.needsUpdate = true;
    }

    // 7) Update 180 Volumetric Sun-Lit & Fire-Underlit Smoke Plumes
    let smokeDirty = false;
    for (let i = 0; i < MAX_SMOKE; i++) {
      const sm = this.smokes[i];
      const pi = i * 4;
      if (!sm.active) {
        if (this.smokeParams[pi + 1] !== 0) {
          this.smokeParams[pi + 1] = 0;
          smokeDirty = true;
        }
        continue;
      }
      smokeDirty = true;
      sm.age += dt;
      if (sm.age >= sm.life) {
        sm.active = false;
        this.smokeParams[pi + 1] = 0;
        continue;
      }
      const drag = Math.exp(-sm.drag * dt);
      sm.vx *= drag;
      sm.vz *= drag;
      sm.vy = sm.vy * Math.exp(-0.52 * dt) + sm.buoyancy * dt;
      sm.x += sm.vx * dt;
      sm.y += sm.vy * dt;
      sm.z += sm.vz * dt;

      const t = sm.age / sm.life;
      const size = sm.size + sm.grow * Math.sqrt(t);
      const fadeIn = Math.min(1.0, t / 0.10);
      const fadeOut = 1.0 - Math.pow(t, 1.75);
      const alpha = sm.maxAlpha * fadeIn * fadeOut;
      const fireGlow = sm.fireInit * Math.max(0, 1.0 - t * 2.15);

      this.smokeOffsets[i * 3 + 0] = sm.x;
      this.smokeOffsets[i * 3 + 1] = sm.y;
      this.smokeOffsets[i * 3 + 2] = sm.z;
      this.smokeParams[pi + 0] = size;
      this.smokeParams[pi + 1] = alpha;
      this.smokeParams[pi + 2] = fireGlow;
      this.smokeParams[pi + 3] = sm.seed;
      this.smokeTints[i * 3 + 0] = sm.tr;
      this.smokeTints[i * 3 + 1] = sm.tg;
      this.smokeTints[i * 3 + 2] = sm.tb;
    }
    if (smokeDirty) {
      this.smokeGeo.attributes.aOffset.needsUpdate = true;
      this.smokeGeo.attributes.aParams.needsUpdate = true;
      this.smokeGeo.attributes.aTint.needsUpdate = true;
    }
    this.sparkMesh.visible = this.sparks.some((p) => p.active);
    this.emberMesh.visible = this.embers.some((p) => p.active);
    this.shrapMesh.visible = this.shrapnels.some((p) => p.active);
    this.smokeMesh.visible = this.smokes.some((p) => p.active);

    // 8) Update 3D Volumetric HDR Muzzle Flashes
    for (const mz of this.muzzles) {
      if (!mz.active) continue;
      mz.age += dt;
      if (mz.age >= mz.life) {
        mz.active = false;
        mz.mesh.visible = false;
        continue;
      }
      const t = mz.age / mz.life;
      mz.mesh.scale.setScalar(mz.baseScale * (0.75 + t * 0.65));
      mz.mat.opacity = 1.0 - t * t;
    }
  }
}
