import { APPARATUSES, DROP_REASONS, ELEMENT_GROUPS } from './constants.js';

/**
 * Merge a ruleset's defaults with apparatus-specific overrides.
 * @param {object} rulebook
 * @param {string} rulesetId
 * @param {string} apparatus
 * @returns {object}
 */
export function resolveApparatusRule(rulebook, rulesetId, apparatus) {
  if (!rulebook || typeof rulebook !== 'object' || !rulebook.rulesets) {
    throw new Error('Invalid rulebook: missing "rulesets" object.');
  }
  if (!APPARATUSES.includes(apparatus)) {
    throw new Error(`Unsupported apparatus "${apparatus}".`);
  }

  const ruleset = rulebook.rulesets[rulesetId];
  if (!ruleset) {
    throw new Error(`Unknown ruleset "${rulesetId}".`);
  }

  const defaults = ruleset.defaults ?? {};
  const override = ruleset.apparatusOverrides?.[apparatus] ?? {};

  const mergedEgCredit =
    override.egCredit && Object.keys(override.egCredit).length === 0
      ? {}
      : { ...(defaults.egCredit ?? {}), ...(override.egCredit ?? {}) };

  const mergedStickBonus = {
    ...(defaults.stickBonus ?? { enabled: false, credit: 0.1, minDismountDv: 0.3 }),
    ...(override.stickBonus ?? {}),
  };

  return {
    rulesetId: ruleset.id ?? rulesetId,
    rulesetName: ruleset.name ?? rulesetId,
    baseScore: Number(ruleset.baseScore ?? 0),
    apparatus,
    singleSkillDirect: override.singleSkillDirect ?? defaults.singleSkillDirect ?? false,
    countingSkills: override.countingSkills ?? defaults.countingSkills ?? 8,
    reserveDismountSlot: override.reserveDismountSlot ?? defaults.reserveDismountSlot ?? true,
    maxPerElementGroup:
      override.maxPerElementGroup !== undefined
        ? override.maxPerElementGroup
        : (defaults.maxPerElementGroup ?? 4),
    stickBonus: mergedStickBonus,
    egCredit: mergedEgCredit,
    dismountRequirement:
      override.dismountRequirement !== undefined
        ? override.dismountRequirement
        : (defaults.dismountRequirement ?? null),
  };
}

/**
 * Validate routine evaluation input and normalize optional numeric fields.
 * @param {object} input
 * @param {object} rule
 */
export function validateRoutineInput(input, rule) {
  if (!input || typeof input !== 'object') {
    throw new Error('Routine input must be an object.');
  }
  if (!Array.isArray(input.skills)) {
    throw new Error('Routine input "skills" must be an array.');
  }

  for (let i = 0; i < input.skills.length; i += 1) {
    const skill = input.skills[i];
    if (!skill || typeof skill !== 'object') {
      throw new Error(`Skill at index ${i} must be an object.`);
    }
    if (typeof skill.id !== 'string' || skill.id.length === 0) {
      throw new Error(`Skill at index ${i} is missing a valid string "id".`);
    }
    if (typeof skill.dv !== 'number' || !Number.isFinite(skill.dv) || skill.dv < 0) {
      throw new Error(`Skill "${skill.id}" has invalid numeric "dv": ${skill.dv}`);
    }
    if (!rule.singleSkillDirect && !ELEMENT_GROUPS.includes(skill.elementGroup)) {
      throw new Error(
        `Skill "${skill.id}" has invalid elementGroup "${skill.elementGroup}" for apparatus "${rule.apparatus}".`
      );
    }
  }

  const cvBonus = input.cvBonus ?? 0;
  const neutralDeductions = input.neutralDeductions ?? 0;

  if (typeof cvBonus !== 'number' || !Number.isFinite(cvBonus) || cvBonus < 0) {
    throw new Error(`Invalid cvBonus: ${cvBonus}`);
  }
  if (
    typeof neutralDeductions !== 'number' ||
    !Number.isFinite(neutralDeductions) ||
    neutralDeductions < 0
  ) {
    throw new Error(`Invalid neutralDeductions: ${neutralDeductions}`);
  }

  return {
    cvBonus,
    neutralDeductions,
    stuckDismount: Boolean(input.stuckDismount),
  };
}

/**
 * Deduplicate skills by id in routine order, returning kept entries and dropped duplicates.
 * @param {Array<object>} skills
 * @returns {{ uniqueEntries: Array<{ skill: object, index: number }>, droppedDuplicates: Array<{ skill: object, reason: string }> }}
 */
export function deduplicateSkills(skills) {
  const seenIds = new Set();
  const uniqueEntries = [];
  const droppedDuplicates = [];

  for (let i = 0; i < skills.length; i += 1) {
    const skill = skills[i];
    if (seenIds.has(skill.id)) {
      droppedDuplicates.push({ skill, reason: DROP_REASONS.DUPLICATE });
    } else {
      seenIds.add(skill.id);
      uniqueEntries.push({ skill, index: i });
    }
  }

  return { uniqueEntries, droppedDuplicates };
}
