// Four native menu ratings: u8 at record offsets 44..47 (range 25..200).
// SHELL.DLL file 0x6E9C loads byte 44 + rating index, looping four times.
// Map their relative differences into the modern driving/HP model below.
export function getNormalizedVehicleStats(rawStats) {
  const rs = rawStats || {};
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const spdNorm = clamp01(((rs.top_speed ?? 100) - 25) / 175);
  const accNorm = clamp01(((rs.acceleration ?? 100) - 25) / 175);
  const armNorm = clamp01(((rs.armor ?? 100) - 25) / 175);
  const avdNorm = clamp01(((rs.avoidance ?? 100) - 25) / 175);
  const massNorm = clamp01(((rs.mass ?? 10000) - 2048) / (18432 - 2048));
  return {
    spdNorm,
    accNorm,
    armNorm,
    avdNorm,
    baseMaxHp: Math.round(78 + armNorm * 82), // 78 (Dakota) .. 160 (Livingston Semi)
    mass: 0.55 + massNorm * 1.45,             // Separate from the armor rating.
    collisionMass: Math.max(0.1, (rs.mass ?? 10000) / 6144), // Preserve native relative mass ratios, not kg.
  };
}

export const HOTROD_HP_BONUS = 15; // Existing remaster rule, not a decoded PS1 constant.

export function getVehicleMaxHp(rawStats, variant = 'stock', armorLevel = 0) {
  const baseHp = getNormalizedVehicleStats(rawStats).baseMaxHp;
  const level = Math.max(0, Math.min(5, Math.trunc(Number(armorLevel) || 0)));
  const base = Number(rawStats?.hp_base ?? rawStats?.hp_stock);
  const maximum = Number(rawStats?.hp_armor_max ?? rawStats?.hp_upgraded);
  // SLUS 0x8003CC70..0x8003CCAC interpolates offsets 0x18/0x1A
  // by the armor salvage percentage, then calls the HP setter at 0x8003C404.
  // Keep the remaster's HP units/baseline; apply the native relative progression.
  const armorHp = base > 0 && Number.isFinite(base) && Number.isFinite(maximum) && maximum >= base
    ? baseHp * Math.trunc(base + (maximum - base) * level / 5) / base
    : baseHp + level * 10;
  return Math.round(armorHp) + (variant === 'upgraded' ? HOTROD_HP_BONUS : 0);
}
