import { DROP_REASONS, ELEMENT_GROUPS, fromTenths, toTenths } from './constants.js';
import {
  deduplicateSkills,
  resolveApparatusRule,
  validateRoutineInput,
} from './validators.js';

/**
 * Select counting skills up to countingLimit while respecting per-EG caps and
 * reserving the final dismount slot when applicable.
 * @param {Array<{ skill: object, index: number }>} uniqueEntries
 * @param {number} totalInputLength
 * @param {object} rule
 */
function selectCountingSkills(uniqueEntries, totalInputLength, rule) {
  const droppedSkills = [];
  const lastInputIndex = totalInputLength - 1;

  const dismountEntry =
    rule.reserveDismountSlot && totalInputLength > 0
      ? uniqueEntries.find((entry) => entry.index === lastInputIndex) ?? null
      : null;

  const nonDismountEntries = dismountEntry
    ? uniqueEntries.filter((entry) => entry !== dismountEntry)
    : [...uniqueEntries];

  // Sort highest DV first; preserve routine order on ties.
  nonDismountEntries.sort((a, b) => {
    const dvDiff = toTenths(b.skill.dv) - toTenths(a.skill.dv);
    return dvDiff !== 0 ? dvDiff : a.index - b.index;
  });

  const counting = [];
  const egCounts = { 1: 0, 2: 0, 3: 0, 4: 0 };

  if (dismountEntry) {
    const eg = dismountEntry.skill.elementGroup;
    if (eg !== null && eg !== undefined) {
      egCounts[eg] = (egCounts[eg] ?? 0) + 1;
    }
  }

  const nonDismountSlots = dismountEntry
    ? Math.max(0, rule.countingSkills - 1)
    : rule.countingSkills;

  for (const entry of nonDismountEntries) {
    const { skill } = entry;
    if (counting.length >= nonDismountSlots) {
      droppedSkills.push({ skill, reason: DROP_REASONS.OUTSIDE_TOP_N });
      continue;
    }
    if (
      rule.maxPerElementGroup !== null &&
      skill.elementGroup !== null &&
      skill.elementGroup !== undefined &&
      (egCounts[skill.elementGroup] ?? 0) >= rule.maxPerElementGroup
    ) {
      droppedSkills.push({ skill, reason: DROP_REASONS.EG_CAP });
      continue;
    }
    counting.push(skill);
    if (skill.elementGroup !== null && skill.elementGroup !== undefined) {
      egCounts[skill.elementGroup] = (egCounts[skill.elementGroup] ?? 0) + 1;
    }
  }

  if (dismountEntry) {
    counting.push(dismountEntry.skill);
  }

  return {
    countingSkills: counting,
    dismountSkill: dismountEntry ? dismountEntry.skill : null,
    droppedSelection: droppedSkills,
  };
}

/**
 * Evaluate Element Group credits strictly from counting skills.
 * @param {Array<object>} countingSkills
 * @param {object | null} dismountSkill
 * @param {object} rule
 */
function evaluateElementGroups(countingSkills, dismountSkill, rule) {
  const egBreakdown = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let egTotalTenths = 0;
  const warnings = [];

  for (const group of ELEMENT_GROUPS) {
    const groupRule = rule.egCredit?.[String(group)];
    if (!groupRule) continue;

    const groupSkills = countingSkills.filter((s) => s.elementGroup === group);
    let creditTenths = 0;

    if (groupRule.type === 'flat') {
      if (groupSkills.length > 0) {
        creditTenths = toTenths(groupRule.credit);
      } else {
        warnings.push(`Missing Element Group ${group} skill.`);
      }
    } else if (groupRule.type === 'tiered') {
      if (groupSkills.length === 0) {
        warnings.push(`Missing Element Group ${group} skill.`);
      } else {
        const bestDvTenths = Math.max(...groupSkills.map((s) => toTenths(s.dv)));
        const thresholdTenths = toTenths(groupRule.thresholdDv);
        creditTenths =
          bestDvTenths >= thresholdTenths
            ? toTenths(groupRule.aboveCredit)
            : toTenths(groupRule.belowCredit);
        if (creditTenths < toTenths(groupRule.aboveCredit)) {
          warnings.push(
            `Element Group ${group} earned partial credit (${fromTenths(creditTenths).toFixed(1)}).`
          );
        }
      }
    } else if (groupRule.type === 'dismountScaled') {
      if (dismountSkill && dismountSkill.elementGroup === group) {
        const maxTenths = toTenths(groupRule.maxCredit);
        creditTenths = Math.min(toTenths(dismountSkill.dv), maxTenths);
        if (creditTenths < maxTenths) {
          warnings.push(
            `Element Group ${group} dismount earned partial credit (${fromTenths(creditTenths).toFixed(1)}).`
          );
        }
      } else {
        warnings.push(`Missing Element Group ${group} dismount.`);
      }
    }

    egBreakdown[group] = fromTenths(creditTenths);
    egTotalTenths += creditTenths;
  }

  return { egBreakdown, egTotalTenths, warnings };
}

/**
 * Evaluate a gymnastics routine against a declarative MAG rulebook.
 * Pure function with zero DOM or I/O side effects.
 *
 * @param {object} input
 * @param {string} input.apparatus - 'fx' | 'ph' | 'sr' | 'vt' | 'pb' | 'hb'
 * @param {string} input.rulesetId - 'fig' | 'mdp-10' | 'mdp-9' | 'mdp-8'
 * @param {Array<object>} input.skills - Ordered routine skills (last is dismount for non-VT)
 * @param {number} [input.cvBonus=0] - Manual connection bonus
 * @param {number} [input.neutralDeductions=0] - Manual neutral deductions
 * @param {boolean} [input.stuckDismount=false] - Whether the dismount was stuck
 * @param {object} rulebook - Parsed mag-2025-2028.json rulebook object
 * @returns {object} Structured EvaluationResult
 */
export function evaluateRoutine(input, rulebook) {
  const rule = resolveApparatusRule(rulebook, input?.rulesetId, input?.apparatus);
  const { cvBonus, neutralDeductions, stuckDismount } = validateRoutineInput(input, rule);

  const warnings = [];
  const compositionPenalties = [];

  const { uniqueEntries, droppedDuplicates } = deduplicateSkills(input.skills);
  const { countingSkills, dismountSkill, droppedSelection } = selectCountingSkills(
    uniqueEntries,
    input.skills.length,
    rule
  );

  const droppedSkills = [...droppedDuplicates, ...droppedSelection];

  if (droppedDuplicates.length > 0) {
    warnings.push(
      `Duplicate skill(s) detected and dropped: ${droppedDuplicates
        .map((d) => d.skill.id)
        .join(', ')}.`
    );
  }

  if (
    rule.reserveDismountSlot &&
    input.skills.length > 0 &&
    !dismountSkill
  ) {
    warnings.push('Final dismount skill was a duplicate and did not count.');
  }

  const egCapCount = droppedSelection.filter((d) => d.reason === DROP_REASONS.EG_CAP).length;
  if (egCapCount > 0) {
    warnings.push(
      `${egCapCount} skill(s) dropped due to max ${rule.maxPerElementGroup} per Element Group cap.`
    );
  }

  const dvTenths = countingSkills.reduce((sum, skill) => sum + toTenths(skill.dv), 0);

  let egBreakdown = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let egTotalTenths = 0;

  if (!rule.singleSkillDirect && input.skills.length > 0) {
    const egResult = evaluateElementGroups(countingSkills, dismountSkill, rule);
    egBreakdown = egResult.egBreakdown;
    egTotalTenths = egResult.egTotalTenths;
    warnings.push(...egResult.warnings);
  }

  let autoPenaltyTenths = 0;
  if (rule.dismountRequirement && dismountSkill) {
    const tags = Array.isArray(dismountSkill.tags) ? dismountSkill.tags : [];
    if (!tags.includes(rule.dismountRequirement.requiredTag)) {
      const penaltyTenths = toTenths(rule.dismountRequirement.penalty);
      autoPenaltyTenths += penaltyTenths;
      const reason = rule.dismountRequirement.reason;
      compositionPenalties.push({
        code: 'DISMOUNT_REQUIREMENT',
        amount: fromTenths(penaltyTenths),
        reason,
      });
      warnings.push(`${reason} (-${fromTenths(penaltyTenths).toFixed(1)}).`);
    }
  }

  let stickBonusTenths = 0;
  if (stuckDismount) {
    if (!rule.stickBonus.enabled) {
      warnings.push(
        `Stick bonus is not awarded on ${rule.apparatus.toUpperCase()} under ${rule.rulesetName}.`
      );
    } else if (!dismountSkill) {
      warnings.push('No valid counting dismount available for stick bonus.');
    } else if (toTenths(dismountSkill.dv) < toTenths(rule.stickBonus.minDismountDv)) {
      warnings.push(
        `Dismount DV must be at least ${rule.stickBonus.minDismountDv.toFixed(1)} for stick bonus.`
      );
    } else {
      stickBonusTenths = toTenths(rule.stickBonus.credit);
    }
  }

  const baseTenths = toTenths(rule.baseScore);
  const cvTenths = toTenths(cvBonus);
  const userNeutralTenths = toTenths(neutralDeductions);
  const totalNeutralTenths = autoPenaltyTenths + userNeutralTenths;

  const startValueTenths =
    baseTenths +
    dvTenths +
    egTotalTenths +
    cvTenths +
    stickBonusTenths -
    totalNeutralTenths;

  return {
    rulesetId: rule.rulesetId,
    apparatus: rule.apparatus,
    baseScore: fromTenths(baseTenths),
    difficultyValue: fromTenths(dvTenths),
    elementGroupBonus: fromTenths(egTotalTenths),
    egBreakdown,
    connectionBonus: fromTenths(cvTenths),
    stickBonus: fromTenths(stickBonusTenths),
    compositionPenalties,
    autoPenalty: fromTenths(autoPenaltyTenths),
    userNeutralDeductions: fromTenths(userNeutralTenths),
    totalNeutralDeductions: fromTenths(totalNeutralTenths),
    startValue: fromTenths(startValueTenths),
    countingSkillIds: countingSkills.map((s) => s.id),
    countingSkills,
    dismountSkillId: dismountSkill ? dismountSkill.id : null,
    droppedSkills,
    warnings,
  };
}
