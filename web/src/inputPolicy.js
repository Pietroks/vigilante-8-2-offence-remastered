export function normalizeVehicleIndex(index, count) {
  if (!Number.isInteger(count) || count < 1) return 0;
  const value = Number(index);
  const integer = Number.isFinite(value) ? Math.trunc(value) : 0;
  return ((integer % count) + count) % count;
}

// Keep native form navigation and browser shortcuts out of game controls.
export function readGameKey(event, blocked = false) {
  if (blocked || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return null;
  const target = event.target;
  if (target?.isContentEditable || target?.closest?.('input, select, textarea, [contenteditable], [role="dialog"]')) return null;
  const code = (event.code || '').toLowerCase();
  if (target?.closest?.('button, a, summary') && ['enter', 'space', 'tab', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(code)) return null;
  return { code, singlePress: !event.repeat, toggleCamera: code === 'keyi' && !event.repeat };
}
