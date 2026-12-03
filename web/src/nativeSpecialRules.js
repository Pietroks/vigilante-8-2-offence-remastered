// TBOLT.DLL 0x548..0x588: one projectile, part 3 normally, part 2 when
// (rand & 3) == 0. 0x32C..0x3A4 applies 96 vs 64 impulse units on impact.
// Damage, speed and lifetime below are remaster calibration, not decoded units.
export function createWheelFortuneShot(variant = 'stock', random = Math.random) {
  const rare = Math.floor(random() * 4) === 0;
  const modelVariant = variant === 'upgraded' ? 'upgraded' : 'stock';
  return {
    rare,
    weapon: {
      id: 'wheel_fortune', projKey: `wheel_fortune_${modelVariant}_${rare ? 'rare' : 'regular'}`,
      speed: 90, damage: 66, blast: 0, gravity: 0, homing: false,
      life: 2, projectileScale: 1, noTrail: true,
    },
    extra: { extraKnockback: rare ? 3.75 : 2.5, isHeavyFinisher: true, flipTarget: true, wheelFortuneRare: rare },
  };
}

// Verified launch topology only. Speeds, damage, durations, spread and native
// tick conversion remain remaster calibration. This is not a complete DLL port.
export function createNativeLaunchPlan(style, variant = 'stock') {
  const bank = variant === 'upgraded' ? 'upgraded' : 'stock';
  const base = { id: `special_${style}`, speed: 75, damage: 30, blast: 0,
    gravity: 0, homing: false, life: 3, noTrail: true, projectileScale: 1 };
  const shot = (weapon, extra = {}, side = 0, delay = 0, backwards = false) => ({
    weapon: { ...base, ...weapon }, extra, side, delay, backwards,
  });
  switch (style) {
    // WUNDER.DLL 0x4EC/0x4F8, update 0xA4..0x140.
    case 'tantrum': return [shot({ projKey: `tantrum_${bank}`, speed: 95, damage: 30, blast: 6 })];
    // STNTBIKE.DLL 0x10E4..0x122C clones 3 native models. No self boost.
    case 'sidecar': return [-1, 0, 1].map(side => shot({ projKey: `blazin_glory_${bank}`, speed: 70, damage: 34, blast: 4 }, {}, side * 1.1));
    // TRUCK.DLL 0x18AC..0x1A44 creates 2 expanding, decelerating objects.
    case 'thunder': return [-1, 1].map(side => shot({ projKey: `rolling_thunder_${bank}`, speed: 65, damage: 40, blast: 7, life: 1.2 },
      { velocityDecay: -Math.log(63 / 64) * 60, scaleGrowth: 2, extraKnockback: 2 }, side * 0.9));
    // CARAVLLE.DLL 0x76C..0x86C: four objects, car-bank part 3.
    case 'abduction': return [-1.5, -0.5, 0.5, 1.5].map(side => shot({ projKey: `invasion_ufo_${bank}`, speed: 50, damage: 30, homing: true }, {}, side * 1.2));
    // ELGUERRO.DLL 0xE2C..0xE48: one copied native missile (part 1), not a five-shot fan.
    case 'lemming': return [shot({ projKey: `lemming_missile_${bank}`, speed: 75, damage: 65, blast: 8, homing: true }, {}, 0, 0.5)];
    // BUS.DLL 0x270..0x3E8: COMMON.EXP[19] part 11 cloud, rearward velocity, damping 3968/4096.
    case 'smog': return [shot({ projKey: 'smog_cloud', isGas: true, speed: 12, damage: 24, life: 3.5 },
      { velocityDecay: -Math.log(3968 / 4096) * 60, scaleGrowth: 0.9 }, 0, 0, true)];
    default: return null;
  }
}

// MARATHON.DLL 0x738: ball root 4. Update 0x4A4 tests counter & 15,
// 0x634 compares 240; native child roots at 0x95C are 3,1,2.
export const NATIVE_DISCO_TOPOLOGY = Object.freeze({ ballPart: 4, childParts: [3, 1, 2], emissionTicks: 16, lifetimeTicks: 240 });
