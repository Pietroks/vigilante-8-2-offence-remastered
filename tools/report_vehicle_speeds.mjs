// Numerical flat-road equilibrium of the current player driving model.
// Run from any directory: node tools/report_vehicle_speeds.mjs
import { readFileSync } from 'node:fs';
import { getNormalizedVehicleStats } from '../web/src/vehicleStats.js';
import { getHandlingProfile, stepVehicleHandling } from '../web/src/vehicleHandling.js';
const { vehicles } = JSON.parse(readFileSync(new URL('../web/public/assets/vehicles/manifest.json', import.meta.url)));
function equilibrium(vehicle, bonuses, boost) {
  const stats = getNormalizedVehicleStats(vehicle.raw_stats);
  const profile = getHandlingProfile(stats, vehicle.variants.stock.ps1.dimensions);
  const car = { vx: 0, vz: 0, yaw: 0, grounded: true };
  for (let i = 0; i < 120 * 60; i++) {
    stepVehicleHandling(car, 1 / 60, { stats, profile, bonuses, throttle: 1, boost });
  }
  return { kmh: Math.round(car.vz * 3.6), mph: Math.round(car.vz * 2.237) };
}
console.log(JSON.stringify({
  conditions: 'Calculated equilibrium on flat ground: full throttle, no hover, no collisions; remaster units, not original PS1 speeds.',
  vehicles: vehicles.map(v => ({ name: v.name, standard: equilibrium(v, {}, false), boost: equilibrium(v, {}, true), maxSalvage: equilibrium(v, { speed: 5, accel: 5 }, false) })),
}, null, 2));
