const KEY = 'v8.vehicleProgress.v1';
const KINDS = ['speed', 'accel', 'armor', 'avoid'];
const integer = (value, max) => Math.max(0, Math.min(max, Math.trunc(Number(value) || 0)));
function sanitize(value = {}) {
  return {
    salvage: integer(value.salvage, 1000000),
    bonuses: Object.fromEntries(KINDS.map((kind) => [kind, integer(value.bonuses?.[kind], 5)])),
    hotrodUnlocked: value.hotrodUnlocked === true,
    questCompleted: value.questCompleted === true,
    bestQuestSeconds: Number.isFinite(value.bestQuestSeconds) && value.bestQuestSeconds > 0 ? value.bestQuestSeconds : null,
  };
}

export class VehicleProgressStore {
  constructor(storage) {
    this.storage = storage;
    if (storage === undefined) { try { this.storage = window.localStorage; } catch {} }
    this.vehicles = {};
    try {
      const saved = JSON.parse(this.storage?.getItem(KEY) || 'null');
      if (saved?.version === 1 && saved.vehicles && typeof saved.vehicles === 'object') {
        for (let i = 0; i < 18; i++) this.vehicles[i] = sanitize(saved.vehicles[i] || {});
      }
    } catch {} // Storage may be unavailable, corrupt or full; gameplay still works in memory.
  }
  load(index) { return sanitize(this.vehicles[index]); }
  save(index, patch) {
    if (!Number.isInteger(index) || index < 0 || index >= 18) return;
    this.vehicles[index] = sanitize({ ...this.load(index), ...patch });
    try { this.storage?.setItem(KEY, JSON.stringify({ version: 1, vehicles: this.vehicles })); } catch {}
  }
  completeQuest(index, seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const previous = this.load(index).bestQuestSeconds;
    this.save(index, { questCompleted: true, bestQuestSeconds: previous ? Math.min(previous, seconds) : seconds });
  }
}
