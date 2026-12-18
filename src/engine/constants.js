export const APPARATUSES = Object.freeze(['fx', 'ph', 'sr', 'vt', 'pb', 'hb']);

export const ELEMENT_GROUPS = Object.freeze([1, 2, 3, 4]);

export const LETTER_VALUES = Object.freeze({
  A: 0.1,
  B: 0.2,
  C: 0.3,
  D: 0.4,
  E: 0.5,
  F: 0.6,
  G: 0.7,
  H: 0.8,
  I: 0.9,
  J: 1.0,
});

export const DROP_REASONS = Object.freeze({
  DUPLICATE: 'duplicate',
  EG_CAP: 'eg_cap',
  OUTSIDE_TOP_N: 'outside_top_n',
});

/**
 * Convert a decimal score in tenths (e.g. 0.3) to an exact integer tenth count.
 * @param {number} value
 * @returns {number}
 */
export function toTenths(value) {
  return Math.round(Number(value) * 10);
}

/**
 * Convert an integer tenth count back to a 1-decimal number without IEEE-754 drift.
 * @param {number} tenths
 * @returns {number}
 */
export function fromTenths(tenths) {
  return Number((tenths / 10).toFixed(1));
}
