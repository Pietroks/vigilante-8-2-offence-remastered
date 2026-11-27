import * as THREE from "three";

// ---------------------------------------------------------------------------
// Vigilante 8: 2nd Offense — Next-Gen Volumetric VFX & Physics Sparks System
//   1) 3-Slot Pooled Dynamic Blast PointLights (simultaneous fire/plasma lighting!)
//   2) GPU-Instanced Physics-Bouncing Hot Sparks (420 velocity-stretched needles)
//   3) Custom Sun-Lit & Fire-Underlit Volumetric Billowing Smoke Plumes
// ---------------------------------------------------------------------------

const MAX_SPARKS = 420;
const MAX_SMOKE = 95;
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _velDir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _col = new THREE.Color();
const _colB = new THREE.Color();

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
      varying vec2 vUv;
      varying float vAlpha;
      varying float vFire;
      varying float vSeed;
      void main() {
        vUv = uv;
        vAlpha = aParams.y;
        vFire = aParams.z;
        vSeed = aParams.w;

        // Camera-facing spherical billboard
        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float ang = aParams.w * 6.2831;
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

        // Billowing organic cloud density
        vec2 nUv = vUv * 3.4 + vec2(vSeed * 7.1, -uTime * 0.28);
        float n = noise(nUv) * 0.65 + noise(nUv * 2.15 + 3.7) * 0.35;
        float edge = smoothstep(1.0, 0.24, sqrt(r2) + (n - 0.5) * 0.42);
        if (edge <= 0.01) discard;

        // Pseudo-3D spherical normal shaded by live Arizona sun + explosive fire underglow!
        float nz = sqrt(max(0.0, 1.0 - r2));
        vec3 sphereN = normalize(vec3(p.x * 0.85, p.y * 0.85 + 0.15, nz));
        float sunLit = clamp(dot(sphereN, normalize(vec3(uSunDir.x, max(uSunDir.y, 0.2), 0.65))) * 0.55 + 0.45, 0.0, 1.0);

        vec3 darkSmoke = uAmbientColor * (0.55 + 0.35 * n);
        vec3 litSmoke  = mix(darkSmoke, uSunColor * 0.72, sunLit * 0.75);

        // Hot incandescent fire illumination from explosion core at bottom/center of plume
        float fireMask = smoothstep(0.65, -0.55, p.y) * smoothstep(0.95, 0.05, sqrt(r2));
        vec3 fireCol = mix(vec3(1.4, 0.38, 0.04), vec3(2.2, 1.15, 0.35), fireMask * n);
        vec3 finalCol = mix(litSmoke, fireCol, clamp(vFire * (0.45 + 0.75 * fireMask), 0.0, 1.0));

        gl_FragColor = vec4(finalCol, edge * vAlpha);
      }
    `,
  });
}

export class NextGenVfxSystem {
  constructor(parentGroup, sampleHeight, sunDirRef) {
    this.sampleHeight = sampleHeight;
    this.group = new THREE.Group();
    this.group.name = "arena_nextgen_vfx";
    parentGroup.add(this.group);

    // 1) 3-Slot Pooled Dynamic Blast PointLights
    this.lightPool = [];
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xff8c2b, 0, 78, 1.35);
      l.visible = false;
      this.group.add(l);
      this.lightPool.push({ light: l, intensity: 0, decay: 9.0 });
    }
    this.lightCursor = 0;

    // 2) GPU-Instanced Physics-Bouncing Hot Sparks (1 single draw call!)
    const sparkGeo = new THREE.BoxGeometry(0.075, 0.72, 0.075);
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
      hotColor: 0xffe8a0,
      coolColor: 0xff5200,
    }));
    this.sparkCursor = 0;
    this._zeroAllSparks();

    // 3) GPU-Instanced Volumetric Sun-Lit & Fire-Underlit Smoke Plumes (1 single draw call!)
    const basePlane = new THREE.PlaneGeometry(1, 1);
    this.smokeGeo = new THREE.InstancedBufferGeometry();
    this.smokeGeo.index = basePlane.index;
    this.smokeGeo.attributes.position = basePlane.attributes.position;
    this.smokeGeo.attributes.uv = basePlane.attributes.uv;
    this.smokeOffsets = new Float32Array(MAX_SMOKE * 3);
    this.smokeParams = new Float32Array(MAX_SMOKE * 4);
    this.smokeGeo.setAttribute("aOffset", new THREE.InstancedBufferAttribute(this.smokeOffsets, 3));
    this.smokeGeo.setAttribute("aParams", new THREE.InstancedBufferAttribute(this.smokeParams, 4));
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
      seed: Math.random(),
    }));
    this.smokeCursor = 0;
  }

  _zeroAllSparks() {
    _mat4.makeScale(0, 0, 0);
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparkMesh.setMatrixAt(i, _mat4);
      this.sparkMesh.setColorAt(i, _col.setHex(0xffaa33));
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
  }

  clear() {
    for (const s of this.sparks) s.active = false;
    this._zeroAllSparks();
    for (const sm of this.smokes) sm.active = false;
    this.smokeParams.fill(0);
    this.smokeGeo.attributes.aParams.needsUpdate = true;
    for (const slot of this.lightPool) {
      slot.intensity = 0;
      slot.light.intensity = 0;
      slot.light.visible = false;
    }
  }

  setVisible(visible) {
    this.group.visible = visible;
  }

  syncLighting(sunDir, sunColorHex, nightFactor) {
    this.smokeMat.uniforms.uSunDir.value.copy(sunDir);
    this.smokeMat.uniforms.uSunColor.value.setHex(sunColorHex);
    this.smokeMat.uniforms.uAmbientColor.value.setHex(nightFactor > 0.5 ? 0x161d2e : 0x3b312d);
  }

  flashLight(x, y, z, colorHex = 0xff8c2b, intensity = 32, distance = 68, decay = 8.5) {
    if (!this.group.visible) return;
    const slot = this.lightPool[this.lightCursor];
    this.lightCursor = (this.lightCursor + 1) % this.lightPool.length;
    slot.light.position.set(x, y, z);
    slot.light.color.setHex(colorHex);
    slot.light.distance = distance;
    slot.intensity = intensity;
    slot.decay = decay;
    slot.light.intensity = intensity;
    slot.light.visible = true;
  }

  spawnSparkBurst(x, y, z, count = 28, speed = 18, colorHot = 0xfff0b5, colorCool = 0xff5a12) {
    if (!this.group.visible) return;
    for (let i = 0; i < count; i++) {
      const sp = this.sparks[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const theta = Math.random() * Math.PI * 2;
      const elev = 0.25 + Math.random() * 0.85;
      const spd = speed * (0.45 + Math.random() * 0.85);
      sp.active = true;
      sp.x = x + (Math.random() - 0.5) * 0.4;
      sp.y = y + Math.random() * 0.4;
      sp.z = z + (Math.random() - 0.5) * 0.4;
      sp.vx = Math.cos(theta) * Math.cos(elev) * spd;
      sp.vy = Math.sin(elev) * spd + 3.0;
      sp.vz = Math.sin(theta) * Math.cos(elev) * spd;
      sp.age = 0;
      sp.life = 0.42 + Math.random() * 0.58;
      sp.hotColor = colorHot;
      sp.coolColor = colorCool;
    }
  }

  spawnVolumetricExplosion(x, y, z, scale = 1.0, isBigKill = false, accentHex = 0xff8c2b) {
    if (!this.group.visible) return;

    // 1) Dynamic Blast PointLight
    this.flashLight(x, y + 3.2 * scale, z, accentHex, (isBigKill ? 125 : 78) * Math.min(2.0, scale), 72 + scale * 24, isBigKill ? 4.8 : 7.2);

    // 2) Physics-Bouncing Hot Sparks!
    const sparkCount = Math.min(72, Math.round((isBigKill ? 48 : 26) * Math.max(0.7, scale)));
    this.spawnSparkBurst(x, y + 0.9, z, sparkCount, 17 * Math.max(0.85, Math.min(1.6, scale)), 0xfff5c0, accentHex);

    // 3) Volumetric Sun-Lit + Fire-Underlit Billowing Smoke Plumes!
    const plumeCount = isBigKill ? 9 : 5;
    for (let i = 0; i < plumeCount; i++) {
      const sm = this.smokes[this.smokeCursor];
      this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE;
      const ang = (Math.PI * 2 * i) / plumeCount + Math.random() * 0.6;
      const rad = (0.6 + Math.random() * 1.4) * scale;
      sm.active = true;
      sm.x = x + Math.cos(ang) * rad;
      sm.y = y + (0.6 + Math.random() * 1.2) * scale;
      sm.z = z + Math.sin(ang) * rad;
      sm.vx = Math.cos(ang) * (2.2 + Math.random() * 2.5) * scale + 1.8;
      sm.vy = (3.4 + Math.random() * 3.8) * scale;
      sm.vz = Math.sin(ang) * (2.2 + Math.random() * 2.5) * scale + 0.6;
      sm.size = (2.6 + Math.random() * 1.4) * scale;
      sm.grow = (3.2 + Math.random() * 1.8) * scale;
      sm.age = 0;
      sm.life = (isBigKill ? 2.4 : 1.75) + Math.random() * 0.7;
      sm.maxAlpha = isBigKill ? 0.82 : 0.72;
      sm.fireInit = i < 4 ? 1.0 : 0.65;
      sm.seed = Math.random();
    }
  }

  update(dt, elapsed) {
    if (!this.group.visible) return;
    this.smokeMat.uniforms.uTime.value = elapsed;

    // 1) Update dynamic light pool
    for (const slot of this.lightPool) {
      if (slot.intensity > 0.05) {
        slot.intensity *= Math.exp(-slot.decay * dt);
        slot.light.intensity = slot.intensity;
      } else if (slot.light.visible) {
        slot.intensity = 0;
        slot.light.intensity = 0;
        slot.light.visible = false;
      }
    }

    // 2) Update physics-bouncing velocity-aligned hot sparks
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

      sp.vy -= 28.0 * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;

      // Physically bounce hot sparks off Meteor Crater ground & asphalt!
      const gy = this.sampleHeight(sp.x, sp.z) + 0.08;
      if (sp.y < gy) {
        sp.y = gy;
        sp.vy = Math.abs(sp.vy) * 0.48;
        sp.vx *= 0.72;
        sp.vz *= 0.72;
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
      const streakLen = Math.max(0.35, Math.min(2.6, spd * 0.075)) * (1.0 - t * 0.6);
      const thick = (1.0 - t * 0.55) * 1.1;
      _scale.set(thick, streakLen, thick);
      _mat4.compose(_pos, _quat, _scale);
      this.sparkMesh.setMatrixAt(i, _mat4);

      _col.setHex(sp.hotColor).lerp(_colB.setHex(sp.coolColor), Math.min(1, t * 1.35));
      _col.multiplyScalar(1.65 * (1.0 - t * 0.75)); // HDR > 1.0 triggers glowing Bloom!
      this.sparkMesh.setColorAt(i, _col);
    }
    if (sparksDirty) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    }

    // 3) Update volumetric sun-lit / fire-underlit smoke plumes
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
      const drag = Math.exp(-1.15 * dt);
      sm.vx *= drag;
      sm.vz *= drag;
      sm.vy = sm.vy * Math.exp(-0.55 * dt) + 0.65 * dt; // warm thermal rise
      sm.x += sm.vx * dt;
      sm.y += sm.vy * dt;
      sm.z += sm.vz * dt;

      const t = sm.age / sm.life;
      const size = sm.size + sm.grow * Math.sqrt(t);
      const fadeIn = Math.min(1.0, t / 0.12);
      const fadeOut = 1.0 - Math.pow(t, 1.8);
      const alpha = sm.maxAlpha * fadeIn * fadeOut;
      const fireGlow = sm.fireInit * Math.max(0, 1.0 - t * 2.4);

      this.smokeOffsets[i * 3 + 0] = sm.x;
      this.smokeOffsets[i * 3 + 1] = sm.y;
      this.smokeOffsets[i * 3 + 2] = sm.z;
      this.smokeParams[pi + 0] = size;
      this.smokeParams[pi + 1] = alpha;
      this.smokeParams[pi + 2] = fireGlow;
      this.smokeParams[pi + 3] = sm.seed;
    }
    if (smokeDirty) {
      this.smokeGeo.attributes.aOffset.needsUpdate = true;
      this.smokeGeo.attributes.aParams.needsUpdate = true;
    }
  }
}
