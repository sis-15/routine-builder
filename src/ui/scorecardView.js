import { ELEMENT_GROUPS } from '../engine/constants.js';

const ROMAN_EG = {
  1: 'EG I',
  2: 'EG II',
  3: 'EG III',
  4: 'EG IV',
};

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function describeEgCreditReason(group, credit, countingSkills, dismountSkill, rule) {
  const groupRule = rule?.egCredit?.[String(group)];
  if (!groupRule) return '';

  if (groupRule.type === 'flat') {
    const hasSkill = countingSkills.some((s) => s.elementGroup === group);
    return hasSkill ? `Flat ${groupRule.credit.toFixed(1)}` : 'Missing skill in EG 1';
  }

  if (groupRule.type === 'tiered') {
    const inGroup = countingSkills.filter((s) => s.elementGroup === group);
    if (inGroup.length === 0) return `Missing skill in EG ${group}`;
    const bestDv = Math.max(...inGroup.map((s) => s.dv));
    if (bestDv >= groupRule.thresholdDv) {
      return `Best ${bestDv.toFixed(1)} ≥ ${groupRule.thresholdDv.toFixed(1)} (${groupRule.aboveCredit.toFixed(1)})`;
    }
    return `Best ${bestDv.toFixed(1)} < ${groupRule.thresholdDv.toFixed(1)} (${groupRule.belowCredit.toFixed(1)})`;
  }

  if (groupRule.type === 'dismountScaled') {
    if (!dismountSkill || dismountSkill.elementGroup !== group) {
      return 'Missing EG IV dismount';
    }
    if (dismountSkill.dv >= groupRule.maxCredit) {
      return `${dismountSkill.letter ?? ''} (${dismountSkill.dv.toFixed(1)}) capped at ${groupRule.maxCredit.toFixed(1)}`;
    }
    return `Scaled to ${dismountSkill.letter ?? ''} dismount (${credit.toFixed(1)})`;
  }

  return '';
}

/**
 * Scorecard sidebar view purely rendering EvaluationResult.
 */
export function createScorecardView(elements) {
  elements.printBtn.addEventListener('click', () => {
    window.print();
  });

  function render(state) {
    const evaluation = state.evaluation;
    const rule = state.apparatusRule;

    if (!evaluation || !rule) {
      elements.totalSv.textContent = '0.0';
      elements.body.innerHTML =
        '<p class="empty-state">Select an event and skills to see the scorecard.</p>';
      return;
    }

    elements.totalSv.textContent = evaluation.startValue.toFixed(1);
    elements.metaSubtitle.textContent = `${rule.rulesetName} · ${state.apparatus.toUpperCase()}${
      state.routineName ? ` · ${state.routineName}` : ''
    }`;

    const isVault = rule.singleSkillDirect;

    const countingHtml =
      evaluation.countingSkills.length === 0
        ? '<p class="muted-text">No skills selected yet.</p>'
        : `<ul class="counting-list">
            ${evaluation.countingSkills
              .map((s) => {
                const isDismount = evaluation.dismountSkillId === s.id;
                const badge = isDismount
                  ? '<span class="tag-dismount">DISMOUNT</span> '
                  : '';
                const dvText = isVault
                  ? `+${s.dv.toFixed(1)}`
                  : `${s.letter} (+${s.dv.toFixed(1)})`;
                return `<li>
                  <span class="counting-list__desc">${badge}${escapeHtml(s.description)}</span>
                  <strong>${dvText}</strong>
                </li>`;
              })
              .join('')}
          </ul>`;

    const egRowsHtml = isVault
      ? '<p class="muted-text">Element Group bonuses do not apply on Vault.</p>'
      : `<div class="eg-breakdown">
          ${ELEMENT_GROUPS.map((group) => {
            const credit = evaluation.egBreakdown[group] ?? 0;
            const reason = describeEgCreditReason(
              group,
              credit,
              evaluation.countingSkills,
              evaluation.countingSkills.find(
                (s) => s.id === evaluation.dismountSkillId
              ) ?? null,
              rule
            );
            const toneClass =
              credit >= 0.5
                ? 'eg-row--full'
                : credit > 0
                  ? 'eg-row--partial'
                  : 'eg-row--zero';
            return `<div class="eg-row ${toneClass}">
              <div>
                <strong>${ROMAN_EG[group]}</strong>
                <span class="eg-row__reason">${escapeHtml(reason)}</span>
              </div>
              <strong>+${credit.toFixed(1)} / 0.5</strong>
            </div>`;
          }).join('')}
        </div>`;

    const penaltiesList = [
      ...evaluation.compositionPenalties.map(
        (p) =>
          `<div class="score-line score-line--penalty"><span>${escapeHtml(
            p.reason
          )}</span><strong>-${p.amount.toFixed(1)}</strong></div>`
      ),
      evaluation.userNeutralDeductions > 0
        ? `<div class="score-line score-line--penalty"><span>User Neutral Deductions</span><strong>-${evaluation.userNeutralDeductions.toFixed(
            1
          )}</strong></div>`
        : '',
    ].join('');

    const warningsHtml =
      evaluation.warnings.length === 0
        ? '<p class="warnings-ok">All active composition checks passed.</p>'
        : `<ul class="warnings-list">
            ${evaluation.warnings
              .map((w) => `<li>${escapeHtml(w)}</li>`)
              .join('')}
          </ul>`;

    elements.body.innerHTML = `
      <div class="score-section">
        <div class="score-line"><span>Base Score</span><strong>${evaluation.baseScore.toFixed(1)}</strong></div>
        <div class="score-line"><span>Difficulty Value (DV)</span><strong>+${evaluation.difficultyValue.toFixed(1)}</strong></div>
        ${
          isVault
            ? ''
            : `<div class="score-line"><span>Element Group Bonus</span><strong>+${evaluation.elementGroupBonus.toFixed(1)}</strong></div>`
        }
        <div class="score-line"><span>Connection Bonus (CV)</span><strong>+${evaluation.connectionBonus.toFixed(1)}</strong></div>
        <div class="score-line"><span>Stick Bonus</span><strong>+${evaluation.stickBonus.toFixed(1)}</strong></div>
        <div class="score-line score-line--penalty"><span>Total Deductions / Penalties</span><strong>-${evaluation.totalNeutralDeductions.toFixed(1)}</strong></div>
      </div>

      ${penaltiesList ? `<div class="score-section">${penaltiesList}</div>` : ''}

      <div class="score-section">
        <h4>Counting Skills (${evaluation.countingSkills.length}${
          isVault ? '/1' : `/${rule.countingSkills}`
        })</h4>
        ${countingHtml}
      </div>

      <div class="score-section">
        <h4>Element Groups</h4>
        ${egRowsHtml}
      </div>

      <div class="score-section">
        <h4>Composition & Warnings</h4>
        <div class="warnings-box">${warningsHtml}</div>
      </div>
    `;
  }

  return { render };
}
