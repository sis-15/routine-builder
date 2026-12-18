import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DROP_REASONS, fromTenths, toTenths } from '../src/engine/constants.js';
import { evaluateRoutine } from '../src/engine/scorer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function loadJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8'));
}

const rulebook = loadJson('data/rulesets/mag-2025-2028.json');
const skillsByApparatus = {
  fx: loadJson('data/skills/fx.json'),
  ph: loadJson('data/skills/ph.json'),
  sr: loadJson('data/skills/sr.json'),
  vt: loadJson('data/skills/vt.json'),
  pb: loadJson('data/skills/pb.json'),
  hb: loadJson('data/skills/hb.json'),
};

function findSkill(apparatus, id) {
  const skill = skillsByApparatus[apparatus].find((s) => s.id === id);
  assert.ok(skill, `Expected skill ${id} in ${apparatus}`);
  return skill;
}

test('Vault direct numeric scoring under MDP and FIG', () => {
  const vault = findSkill('vt', 'vt-101'); // dv: 2.4

  const mdpResult = evaluateRoutine(
    { apparatus: 'vt', rulesetId: 'mdp-10', skills: [vault], stuckDismount: true },
    rulebook
  );
  assert.equal(mdpResult.baseScore, 10.0);
  assert.equal(mdpResult.difficultyValue, 2.4);
  assert.equal(mdpResult.elementGroupBonus, 0);
  assert.equal(mdpResult.stickBonus, 0);
  assert.equal(mdpResult.startValue, 12.4);
  assert.deepEqual(mdpResult.countingSkillIds, ['vt-101']);

  const figResult = evaluateRoutine(
    { apparatus: 'vt', rulesetId: 'fig', skills: [vault], cvBonus: 0, neutralDeductions: 0.1 },
    rulebook
  );
  assert.equal(figResult.baseScore, 0.0);
  assert.equal(figResult.difficultyValue, 2.4);
  assert.equal(figResult.totalNeutralDeductions, 0.1);
  assert.equal(figResult.startValue, 2.3);
});

test('Floor J skill (dv 1.0), IEEE-754 tenths precision, FX EG 4 tiered credit, and FX multi-salto dismount penalty', () => {
  const fxEg1 = findSkill('fx', 'fx-1-1'); // A: 0.1
  const fxEg2 = findSkill('fx', 'fx-2-16'); // D: 0.4, multi_salto
  const fxEg3J = findSkill('fx', 'fx-3-24'); // J: 1.0, multi_salto
  const fxEg4C = findSkill('fx', 'fx-4-3'); // C: 0.3, single salto (no multi_salto)
  const fxEg4D = findSkill('fx', 'fx-4-4'); // D: 0.4, single salto (no multi_salto)

  assert.equal(fxEg3J.dv, 1.0);
  assert.equal(fromTenths(toTenths(0.1) + toTenths(0.2)), 0.3);

  // Using fxEg4C (C, not multi_salto) as dismount under mdp-10:
  // DV = 0.1 + 0.4 + 1.0 + 0.3 = 1.8
  // EG = 0.5 (EG1) + 0.5 (EG2 D+) + 0.5 (EG3 J>=D) + 0.3 (EG4 C<D) = 1.8
  // Auto penalty = 0.3 (no multi_salto dismount)
  // SV = 10.0 + 1.8 + 1.8 - 0.3 = 13.3
  const penaltyResult = evaluateRoutine(
    {
      apparatus: 'fx',
      rulesetId: 'mdp-10',
      skills: [fxEg1, fxEg2, fxEg3J, fxEg4C],
    },
    rulebook
  );
  assert.equal(penaltyResult.difficultyValue, 1.8);
  assert.deepEqual(penaltyResult.egBreakdown, { 1: 0.5, 2: 0.5, 3: 0.5, 4: 0.3 });
  assert.equal(penaltyResult.elementGroupBonus, 1.8);
  assert.equal(penaltyResult.autoPenalty, 0.3);
  assert.equal(penaltyResult.compositionPenalties.length, 1);
  assert.equal(penaltyResult.startValue, 13.3);

  // Using fxEg4D as non-dismount + fxEg2 (multi_salto) as dismount under fig:
  // DV = 0.1 + 1.0 + 0.4 + 0.4 = 1.9
  // EG = 0.5 + 0.5 + 0.5 + 0.5 = 2.0
  // Auto penalty = 0.0 (dismount has multi_salto tag)
  const cleanFigResult = evaluateRoutine(
    {
      apparatus: 'fx',
      rulesetId: 'fig',
      skills: [fxEg1, fxEg3J, fxEg4D, fxEg2],
    },
    rulebook
  );
  assert.equal(cleanFigResult.difficultyValue, 1.9);
  assert.equal(cleanFigResult.elementGroupBonus, 2.0);
  assert.equal(cleanFigResult.autoPenalty, 0.0);
  assert.equal(cleanFigResult.startValue, 3.9);
});

test('PH/SR/PB/HB scaled dismount EG 4 credit (C=0.3, F=0.5 cap)', () => {
  const hbEg1 = findSkill('hb', 'hb-1-1'); // A: 0.1
  const hbEg2 = findSkill('hb', 'hb-2-2'); // B: 0.2
  const hbEg3 = findSkill('hb', 'hb-3-1'); // A: 0.1
  const hbDismountC = skillsByApparatus.hb.find(
    (s) => s.elementGroup === 4 && s.letter === 'C'
  );
  const hbDismountF = skillsByApparatus.hb.find(
    (s) => s.elementGroup === 4 && s.letter === 'F'
  );
  assert.ok(hbDismountC && hbDismountF);

  const cRes = evaluateRoutine(
    { apparatus: 'hb', rulesetId: 'fig', skills: [hbEg1, hbEg2, hbEg3, hbDismountC] },
    rulebook
  );
  assert.equal(cRes.egBreakdown[4], 0.3);

  const fRes = evaluateRoutine(
    { apparatus: 'hb', rulesetId: 'fig', skills: [hbEg1, hbEg2, hbEg3, hbDismountF] },
    rulebook
  );
  assert.equal(fRes.egBreakdown[4], 0.5);

  // An EG 4 skill placed in a non-dismount slot does NOT earn EG 4 credit when the dismount is not EG 4
  const nonEg4Final = findSkill('hb', 'hb-1-2');
  const misplacedEg4Res = evaluateRoutine(
    {
      apparatus: 'hb',
      rulesetId: 'fig',
      skills: [hbEg1, hbDismountF, hbEg2, hbEg3, nonEg4Final],
    },
    rulebook
  );
  assert.equal(misplacedEg4Res.egBreakdown[4], 0);
  assert.ok(misplacedEg4Res.warnings.some((w) => w.includes('Missing Element Group 4 dismount')));
});

test('Level differences (mdp-8 vs mdp-9 vs mdp-10 vs fig) on the exact same routine', () => {
  // FX routine with: EG1 A (0.1), EG2 B (0.2), EG3 C (0.3), EG4 C single-salto dismount (0.3)
  // Total DV = 0.9
  const s1 = findSkill('fx', 'fx-1-1'); // EG1 A
  const s2 = skillsByApparatus.fx.find((s) => s.elementGroup === 2 && s.letter === 'B');
  const s3 = skillsByApparatus.fx.find((s) => s.elementGroup === 3 && s.letter === 'C');
  const s4 = findSkill('fx', 'fx-4-3'); // EG4 C, no multi_salto
  assert.ok(s2 && s3);

  const skills = [s1, s2, s3, s4];

  // mdp-8: EG1=0.5, EG2=0.5 (B>=A), EG3=0.5 (C>=A), EG4=0.5 (C>=A) -> EG=2.0, penalty=0 -> 12.9
  const r8 = evaluateRoutine({ apparatus: 'fx', rulesetId: 'mdp-8', skills }, rulebook);
  assert.equal(r8.elementGroupBonus, 2.0);
  assert.equal(r8.autoPenalty, 0);
  assert.equal(r8.startValue, 12.9);

  // mdp-9: EG1=0.5, EG2=0.3 (B<C), EG3=0.5 (C>=C), EG4=0.5 (C>=C) -> EG=1.8, penalty=0 -> 12.7
  const r9 = evaluateRoutine({ apparatus: 'fx', rulesetId: 'mdp-9', skills }, rulebook);
  assert.equal(r9.elementGroupBonus, 1.8);
  assert.equal(r9.autoPenalty, 0);
  assert.equal(r9.startValue, 12.7);

  // mdp-10: EG1=0.5, EG2=0.3 (B<D), EG3=0.3 (C<D), EG4=0.3 (C<D) -> EG=1.4, penalty=0.3 -> 12.0
  const r10 = evaluateRoutine({ apparatus: 'fx', rulesetId: 'mdp-10', skills }, rulebook);
  assert.equal(r10.elementGroupBonus, 1.4);
  assert.equal(r10.autoPenalty, 0.3);
  assert.equal(r10.startValue, 12.0);

  // fig: base 0.0, EG=1.4, penalty=0.3, DV=0.9 -> 2.0
  const rFig = evaluateRoutine({ apparatus: 'fx', rulesetId: 'fig', skills }, rulebook);
  assert.equal(rFig.elementGroupBonus, 1.4);
  assert.equal(rFig.autoPenalty, 0.3);
  assert.equal(rFig.startValue, 2.0);
});

test('Duplicate rejection, >4 per EG cap, outside_top_n dropping, and EG calculated strictly from counting skills', () => {
  const srEg1 = skillsByApparatus.sr.filter((s) => s.elementGroup === 1).slice(0, 5);
  const srEg2 = skillsByApparatus.sr.find((s) => s.elementGroup === 2 && s.letter === 'A');
  const srEg3 = skillsByApparatus.sr.find((s) => s.elementGroup === 3 && s.letter === 'B');
  const srEg4 = skillsByApparatus.sr.find((s) => s.elementGroup === 4 && s.letter === 'C');
  assert.equal(srEg1.length, 5);
  assert.ok(srEg2 && srEg3 && srEg4);

  // Make the 5 EG1 skills have higher DV than srEg2 so EG cap is what excludes the 5th EG1 skill
  const syntheticEg1 = srEg1.map((s, idx) => ({ ...s, dv: 0.5 + idx * 0.1 })); // 0.5, 0.6, 0.7, 0.8, 0.9
  const lowEg2 = { ...srEg2, dv: 0.2 };
  const lowEg2Extra = {
    id: 'sr-2-extra',
    apparatus: 'sr',
    number: 998,
    description: 'Extra EG2 skill',
    letter: 'B',
    dv: 0.2,
    elementGroup: 2,
    tags: [],
  };
  const lowEg3 = { ...srEg3, dv: 0.2 };
  const lowEg3Extra = {
    id: 'sr-3-extra',
    apparatus: 'sr',
    number: 999,
    description: 'Extra low EG3 skill',
    letter: 'A',
    dv: 0.1,
    elementGroup: 3,
    tags: [],
  };

  // Input: 5 EG1 + duplicate of syntheticEg1[0] + lowEg2 + lowEg2Extra + lowEg3 + lowEg3Extra + srEg4 (dismount)
  // Total input: 11 skills -> 1 duplicate dropped, 1 EG1 dropped by eg_cap (4 max), 1 lowEg3Extra dropped by outside_top_n (8 max)
  const result = evaluateRoutine(
    {
      apparatus: 'sr',
      rulesetId: 'mdp-10',
      skills: [
        ...syntheticEg1,
        syntheticEg1[0], // duplicate
        lowEg2,
        lowEg2Extra,
        lowEg3,
        lowEg3Extra,
        srEg4,
      ],
    },
    rulebook
  );

  assert.equal(result.countingSkills.length, 8);
  assert.ok(result.countingSkillIds.includes(srEg4.id));

  const dupDropped = result.droppedSkills.filter((d) => d.reason === DROP_REASONS.DUPLICATE);
  const egCapDropped = result.droppedSkills.filter((d) => d.reason === DROP_REASONS.EG_CAP);
  const topNDropped = result.droppedSkills.filter((d) => d.reason === DROP_REASONS.OUTSIDE_TOP_N);

  assert.equal(dupDropped.length, 1);
  assert.equal(dupDropped[0].skill.id, syntheticEg1[0].id);
  assert.equal(egCapDropped.length, 1);
  assert.equal(egCapDropped[0].skill.id, syntheticEg1[0].id); // lowest of the 5 EG1 skills (0.5)
  assert.equal(topNDropped.length, 1);
  assert.equal(topNDropped[0].skill.id, lowEg3Extra.id);
});

test('EG credit ignores dropped outside_top_n skills', () => {
  const pb1 = skillsByApparatus.pb.filter((s) => s.elementGroup === 1).slice(0, 4).map((s) => ({ ...s, dv: 0.6 }));
  const pb2 = skillsByApparatus.pb.filter((s) => s.elementGroup === 2).slice(0, 3).map((s) => ({ ...s, dv: 0.6 }));
  const droppedEg3 = {
    id: 'pb-3-low',
    apparatus: 'pb',
    number: 888,
    description: 'Low EG3 skill outside top 8',
    letter: 'A',
    dv: 0.1,
    elementGroup: 3,
    tags: [],
  };
  const pbDismount = {
    ...skillsByApparatus.pb.find((s) => s.elementGroup === 4),
    dv: 0.4,
  };

  const res = evaluateRoutine(
    {
      apparatus: 'pb',
      rulesetId: 'fig',
      skills: [...pb1, ...pb2, droppedEg3, pbDismount],
    },
    rulebook
  );

  assert.equal(res.droppedSkills.length, 1);
  assert.equal(res.droppedSkills[0].reason, DROP_REASONS.OUTSIDE_TOP_N);
  assert.equal(res.egBreakdown[3], 0);
});

test('cvBonus, neutralDeductions, and stickBonus rules (including PH FIG exclusion and <0.3 dismount)', () => {
  const ph1 = findSkill('ph', 'ph-1-1');
  const ph4C = skillsByApparatus.ph.find((s) => s.elementGroup === 4 && s.letter === 'C');
  const ph4B = skillsByApparatus.ph.find((s) => s.elementGroup === 4 && s.letter === 'B');
  assert.ok(ph4C && ph4B);

  // PH under mdp-10 with C dismount + stuckDismount + cvBonus 0.2 + neutralDeductions 0.5
  // DV = 0.1 + 0.3 = 0.4; EG = 0.5 (EG1) + 0.3 (EG4 C) = 0.8; stick = 0.1; cv = 0.2; nd = 0.5
  // SV = 10.0 + 0.4 + 0.8 + 0.1 + 0.2 - 0.5 = 11.0
  const mdpPh = evaluateRoutine(
    {
      apparatus: 'ph',
      rulesetId: 'mdp-10',
      skills: [ph1, ph4C],
      cvBonus: 0.2,
      neutralDeductions: 0.5,
      stuckDismount: true,
    },
    rulebook
  );
  assert.equal(mdpPh.stickBonus, 0.1);
  assert.equal(mdpPh.connectionBonus, 0.2);
  assert.equal(mdpPh.userNeutralDeductions, 0.5);
  assert.equal(mdpPh.startValue, 11.0);

  // PH under fig with stuckDismount -> stickBonus is excluded (0.0)
  const figPh = evaluateRoutine(
    {
      apparatus: 'ph',
      rulesetId: 'fig',
      skills: [ph1, ph4C],
      stuckDismount: true,
    },
    rulebook
  );
  assert.equal(figPh.stickBonus, 0.0);
  assert.ok(figPh.warnings.some((w) => w.includes('Stick bonus is not awarded on PH')));

  // HB under fig with B (0.2) dismount + stuckDismount -> stickBonus is 0.0 (< 0.3)
  const hb1 = findSkill('hb', 'hb-1-1');
  const hb4B = skillsByApparatus.hb.find((s) => s.elementGroup === 4 && s.letter === 'B');
  assert.ok(hb4B);
  const hbLowStick = evaluateRoutine(
    {
      apparatus: 'hb',
      rulesetId: 'fig',
      skills: [hb1, hb4B],
      stuckDismount: true,
    },
    rulebook
  );
  assert.equal(hbLowStick.stickBonus, 0.0);
  assert.ok(hbLowStick.warnings.some((w) => w.includes('at least 0.3')));
});
