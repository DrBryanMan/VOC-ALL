/**
 * Utility helpers for admin forms and parsing
 */

export function escapeAttr(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function parseCommaList(val) {
  if (!val || typeof val !== 'string') return null;
  const items = val.split(',').map(s => s.trim()).filter(Boolean);
  return items.length > 0 ? items : null;
}

export function parseOptionalInt(val) {
  if (!val || val.trim() === '') return null;
  const n = parseInt(val, 10);
  return isNaN(n) ? null : n;
}

export function parseOptionalFloat(val) {
  if (!val || val.trim() === '') return null;
  const n = parseFloat(val);
  return isNaN(n) ? null : n;
}
