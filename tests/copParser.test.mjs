import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { extractPdfPages } from '../scripts/import-cop.mjs';
import { parseCodeOfPointsPages } from '../src/parser/copParser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PDF_PATH = path.join(ROOT_DIR, 'TrimmedCoP2025-2028.pdf');

let cachedPages = null;
async function getPdfPages() {
  if (!cachedPages) {
    cachedPages = await extractPdfPages(PDF_PATH);
  }
  return cachedPages;
}

test('Auto-skips non-table pages and respects dynamic column coordinates (not number % 6)', () => {
  const nonTableCoverPage = {
    pageNumber: 1,
    pageWidth: 842,
    pageHeight: 595,
    items: [
      { str: 'FLOOR EXERCISE', x: 300, y: 400, width: 120, height: 18, fontName: 'f1' },
      { str: 'General rules and deductions.', x: 250, y: 350, width: 180, height: 10, fontName: 'f2' },
    ],
  };

  const blankDividerPage = {
    pageNumber: 2,
    pageWidth: 842,
    pageHeight: 595,
    items: [
      { str: 'Men’s Artistic Gymnastics', x: 56, y: 30, width: 104, height: 10, fontName: 'f2' },
      { str: '– 2025-2028 Code of Points', x: 163, y: 30, width: 112, height: 10, fontName: 'f1' },
    ],
  };

  // Place skill #99 (99 % 6 === 3 -> would be C under modulo) deliberately in Column D (x=420)
  const fxSamplePage = {
    pageNumber: 3,
    pageWidth: 842,
    pageHeight: 595,
    items: [
      { str: 'A = 0,1', x: 70, y: 560, width: 34, height: 9, fontName: 'f3' },
      { str: 'B = 0,2', x: 200, y: 560, width: 34, height: 9, fontName: 'f3' },
      { str: 'C = 0,3', x: 334, y: 560, width: 34, height: 9, fontName: 'f3' },
      { str: 'D = 0,4', x: 469, y: 560, width: 34, height: 9, fontName: 'f3' },
      { str: 'E = 0,5', x: 604, y: 560, width: 34, height: 9, fontName: 'f3' },
      { str: 'F = 0,6 G = 0,7 H = 0,8', x: 689, y: 560, width: 108, height: 9, fontName: 'f3' },
      { str: 'EG I:', x: 25, y: 539, width: 20, height: 8, fontName: 'f5' },
      { str: 'Non-acrobatic Elements', x: 49, y: 539, width: 90, height: 8, fontName: 'f6' },
      { str: '99. Custom press to handstand (2 s.).', x: 420, y: 510, width: 110, height: 6, fontName: 'f2' },
    ],
  };

  const result = parseCodeOfPointsPages([nonTableCoverPage, fxSamplePage, blankDividerPage]);
  assert.equal(result.stats.totalPages, 3);
  assert.equal(result.stats.parsedPages, 1);
  assert.equal(result.stats.skippedPages, 2);
  assert.equal(result.skillsByApparatus.fx.length, 1);

  const skill = result.skillsByApparatus.fx[0];
  assert.equal(skill.id, 'fx-1-99');
  assert.equal(skill.letter, 'D');
  assert.equal(skill.dv, 0.4);
  assert.equal(skill.elementGroup, 1);
});

test('Parses FX EG III PDF page with G/I/J badges and separates fx-3-11 from fx-3-12', async () => {
  const pages = await getPdfPages();
  const page8 = pages[7]; // Page 8: FX EG III
  const result = parseCodeOfPointsPages([page8]);

  const fx = result.skillsByApparatus.fx;
  assert.equal(fx.length, 15);

  const s6 = fx.find((s) => s.id === 'fx-3-6');
  const s11 = fx.find((s) => s.id === 'fx-3-11');
  const s12 = fx.find((s) => s.id === 'fx-3-12');
  const s18 = fx.find((s) => s.id === 'fx-3-18');
  const s24 = fx.find((s) => s.id === 'fx-3-24');

  assert.equal(s6.letter, 'G');
  assert.equal(s6.dv, 0.7);
  assert.equal(s11.letter, 'E');
  assert.ok(!s11.description.includes('12.'));
  assert.ok(s11.tags.includes('multi_salto'));
  assert.equal(s12.letter, 'F');
  assert.equal(s12.dv, 0.6);
  assert.equal(s18.letter, 'I');
  assert.equal(s18.dv, 0.9);
  assert.equal(s24.letter, 'J');
  assert.equal(s24.dv, 1.0);
  assert.ok(s24.tags.includes('multi_salto'));
});

test('Parses PH EG III -> EG IV Dismounts preserving apparatus and EG 4', async () => {
  const pages = await getPdfPages();
  const phEg3And4 = pages.slice(21, 23); // Pages 22-23
  const result = parseCodeOfPointsPages(phEg3And4);

  const ph = result.skillsByApparatus.ph;
  const eg3Skill = ph.find((s) => s.id === 'ph-3-75');
  const eg4Skill = ph.find((s) => s.id === 'ph-4-5');

  assert.ok(eg3Skill);
  assert.equal(eg3Skill.letter, 'C');
  assert.ok(eg4Skill);
  assert.equal(eg4Skill.elementGroup, 4);
  assert.equal(eg4Skill.letter, 'E');
  assert.equal(eg4Skill.dv, 0.5);
});

test('Parses Vault pages with numeric DVs, salto_vault tags, and no OpenCV duplicates', async () => {
  const pages = await getPdfPages();
  const vtPages = pages.slice(40, 47); // Pages 41-47
  const result = parseCodeOfPointsPages(vtPages);

  assert.equal(result.warnings.length, 0);
  const vt = result.skillsByApparatus.vt;
  assert.equal(vt.length, 81);

  const v101 = vt.find((s) => s.id === 'vt-101');
  const v201 = vt.find((s) => s.id === 'vt-201');
  const v202 = vt.find((s) => s.id === 'vt-202');
  const v403 = vt.find((s) => s.id === 'vt-403');
  const v511 = vt.find((s) => s.id === 'vt-511');

  assert.equal(v101.dv, 2.4);
  assert.ok(v101.tags.includes('salto_vault'));
  assert.equal(v201.dv, 1.2);
  assert.equal(v202.dv, 1.4);
  assert.equal(v403.dv, 3.2);
  assert.equal(v511.dv, 3.2);
  assert.equal(vt.find((s) => s.id === 'vt-126-2'), undefined);
  assert.equal(vt.find((s) => s.id === 'vt-202-2'), undefined);
});

test('Applies overrides by skill ID and emits warnings for duplicates and merged numbers', () => {
  const fixturePage = {
    pageNumber: 10,
    pageWidth: 842,
    pageHeight: 595,
    items: [
      { str: 'A = 0,1', x: 70, y: 560, width: 34, height: 9, fontName: 'f3' },
      { str: 'B = 0,2', x: 200, y: 560, width: 34, height: 9, fontName: 'f3' },
      { str: 'C = 0,3', x: 334, y: 560, width: 34, height: 9, fontName: 'f3' },
      { str: 'D = 0,4', x: 469, y: 560, width: 34, height: 9, fontName: 'f3' },
      { str: 'E = 0,5', x: 604, y: 560, width: 34, height: 9, fontName: 'f3' },
      { str: 'F = 0,6 G = 0,7 H = 0,8', x: 689, y: 560, width: 108, height: 9, fontName: 'f3' },
      { str: 'EG II:', x: 25, y: 539, width: 25, height: 8, fontName: 'f5' },
      { str: 'Flight elements', x: 55, y: 539, width: 65, height: 8, fontName: 'f6' },
      { str: '1. First flight skill.', x: 25, y: 510, width: 70, height: 6, fontName: 'f2' },
      { str: '1. Duplicate number with 2. Merged text.', x: 25, y: 400, width: 110, height: 6, fontName: 'f2' },
    ],
  };

  const result = parseCodeOfPointsPages([fixturePage], {
    'hb-2-1': { letter: 'B', description: 'Overridden flight skill.' },
  });

  assert.equal(result.stats.overridesApplied, 1);
  assert.equal(result.skillsByApparatus.hb.length, 2);

  const first = result.skillsByApparatus.hb[0];
  assert.equal(first.id, 'hb-2-1');
  assert.equal(first.letter, 'B');
  assert.equal(first.dv, 0.2);
  assert.equal(first.description, 'Overridden flight skill.');

  const second = result.skillsByApparatus.hb[1];
  assert.equal(second.id, 'hb-2-1-2');

  assert.ok(result.warnings.some((w) => w.includes('Duplicate skill ID')));
  assert.ok(result.warnings.some((w) => w.includes('Possible merged skill number')));
});

test('Skips portrait prose pages even when they contain EG header text and value strings', () => {
  const portraitProsePage = {
    pageNumber: 5,
    pageWidth: 595,
    pageHeight: 842,
    items: [
      { str: 'A = 0,1', x: 70, y: 780, width: 34, height: 9, fontName: 'f3' },
      { str: 'B = 0,2', x: 200, y: 780, width: 34, height: 9, fontName: 'f3' },
      { str: 'C = 0,3', x: 334, y: 780, width: 34, height: 9, fontName: 'f3' },
      { str: 'D = 0,4', x: 469, y: 780, width: 34, height: 9, fontName: 'f3' },
      { str: 'EG I:', x: 40, y: 740, width: 25, height: 10, fontName: 'f5' },
      { str: 'Non-acrobatic Elements rules explanation.', x: 70, y: 740, width: 220, height: 10, fontName: 'f2' },
      { str: '1. Gymnasts must perform at least one element from EG I.', x: 40, y: 700, width: 300, height: 10, fontName: 'f2' },
    ],
  };

  const portraitVtProsePage = {
    pageNumber: 6,
    pageWidth: 595,
    pageHeight: 842,
    items: [
      { str: 'EG I:', x: 40, y: 740, width: 25, height: 10, fontName: 'f5' },
      { str: 'Single salto vaults with complex twists require 2.4+ SV.', x: 70, y: 740, width: 260, height: 10, fontName: 'f2' },
      { str: '101. Vault table explanation.', x: 40, y: 700, width: 150, height: 10, fontName: 'f2' },
    ],
  };

  const result = parseCodeOfPointsPages([portraitProsePage, portraitVtProsePage]);
  assert.equal(result.stats.totalPages, 2);
  assert.equal(result.stats.parsedPages, 0);
  assert.equal(result.stats.skippedPages, 2);
  assert.equal(result.skillsByApparatus.fx.length, 0);
  assert.equal(result.skillsByApparatus.vt.length, 0);
});

test('Extracts clean English from trilingual cells, detects bottom-row G-J badges, and ignores bottom footnotes', () => {
  const trilingualFxPage = {
    pageNumber: 44,
    pageWidth: 842,
    pageHeight: 595,
    items: [
      { str: 'A = 0,1', x: 62, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'B = 0,2', x: 197, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'C = 0,3', x: 335, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'D = 0,4', x: 468, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'E = 0,5', x: 604, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'F = 0,6 G = 0,7 H = 0,8', x: 694, y: 558, width: 131, height: 11, fontName: 'f1' },
      { str: 'EG III: Parties acrobatiques en arrière - Acrobatic elements backward - Elementos acrobáticos atrás', x: 17, y: 538, width: 380, height: 8, fontName: 'f7' },
      // Row 1 Col A: standard trilingual cell
      { str: '1. Salto arrière groupé ou carpé.', x: 16, y: 524, width: 90, height: 6, fontName: 'f4' },
      { str: 'Salto backwards tucked or piked.', x: 24, y: 517, width: 90, height: 6, fontName: 'f6' },
      { str: 'Mortal atrás agrupado o carpado.', x: 24, y: 510, width: 90, height: 6, fontName: 'f4' },
      // Row 4 Col F: I badge at y=32.4 (below old y=42 cutoff)
      { str: '24. Triple salto arrière carpé.', x: 693, y: 143, width: 80, height: 6, fontName: 'f4' },
      { str: 'Triple salto bwd. piked.', x: 702, y: 136, width: 65, height: 6, fontName: 'f6' },
      { str: 'Triple mortal en carpa.', x: 702, y: 129, width: 60, height: 6, fontName: 'f4' },
      { str: 'I', x: 759, y: 32.4, width: 4, height: 14, fontName: 'f7' },
      // Empty Row 4 Col D & E with disconnected bottom footnote at y=34..48
      { str: '22.', x: 421, y: 143, width: 8, height: 6, fontName: 'f4' },
      { str: '23.', x: 558, y: 143, width: 8, height: 6, fontName: 'f4' },
      { str: '- Ne doivent pas venir nécessairement depuis', x: 433, y: 55, width: 120, height: 6, fontName: 'f4' },
      { str: 'l’appui tendu renversé pour être reconnus.', x: 560, y: 48, width: 110, height: 6, fontName: 'f4' },
      { str: '- Does not need to come from handstand to be recognised.', x: 433, y: 41, width: 150, height: 6, fontName: 'f6' },
      { str: 'Code MAG July 2022', x: 391, y: 12.7, width: 59, height: 6, fontName: 'f2' },
      { str: '50', x: 808, y: 14.6, width: 7, height: 6, fontName: 'f6' },
    ],
  };

  const result = parseCodeOfPointsPages([trilingualFxPage]);
  assert.equal(result.warnings.length, 0);
  assert.equal(result.skillsByApparatus.fx.length, 2);

  const s1 = result.skillsByApparatus.fx.find((s) => s.id === 'fx-3-1');
  assert.equal(s1.description, 'Salto backwards tucked or piked.');

  const s24 = result.skillsByApparatus.fx.find((s) => s.id === 'fx-3-24');
  assert.equal(s24.description, 'Triple salto bwd. piked.');
  assert.equal(s24.letter, 'I');
  assert.equal(s24.dv, 0.9);
  assert.equal(result.skillsByApparatus.fx.find((s) => s.number === 22), undefined);
  assert.equal(result.skillsByApparatus.fx.find((s) => s.number === 23), undefined);
});

test('Recovers Vault 4th-row DVs near bottom margin and avoids false fraction punctuation warnings', () => {
  const vaultPage = {
    pageNumber: 108,
    pageWidth: 842,
    pageHeight: 595,
    items: [
      { str: 'EG I: Sauts avec salto simple et tours complexes - Single salto vaults with complex twists - Saltos', x: 19, y: 535, width: 350, height: 8, fontName: 'f7' },
      { str: '101. Renvs. av. et salto av. gr. avec ½ t.', x: 17, y: 524, width: 110, height: 6, fontName: 'f4' },
      { str: 'Hdspr. fwd. and salto fwd. t. w. ½ t.', x: 28, y: 517, width: 100, height: 6, fontName: 'f3' },
      { str: '2.4', x: 19, y: 408, width: 16, height: 12, fontName: 'f7' },
      // 4th row near bottom with DV at y=26.2
      { str: '119. Tsukahara gr. avec 3/2 t.', x: 17, y: 142, width: 90, height: 6, fontName: 'f4' },
      { str: 'Tsukahara t. w. 3/2 t.', x: 28, y: 135, width: 80, height: 6, fontName: 'f3' },
      { str: '3.2', x: 19, y: 26.2, width: 16, height: 12, fontName: 'f7' },
      { str: 'Code MAG July 2022', x: 398, y: 12.7, width: 59, height: 6, fontName: 'f2' },
    ],
  };

  const phFractionPage = {
    pageNumber: 76,
    pageWidth: 842,
    pageHeight: 595,
    items: [
      { str: 'A = 0,1', x: 62, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'B = 0,2', x: 197, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'C = 0,3', x: 335, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'D = 0,4', x: 468, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'E = 0,5', x: 604, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'F = 0,6 G = 0,7 H = 0,8', x: 694, y: 558, width: 131, height: 11, fontName: 'f1' },
      { str: 'EG III: Travel type elements', x: 17, y: 538, width: 140, height: 8, fontName: 'f7' },
      { str: '82. Any Russian wend. with 360° t. and 3/3. Any travel.', x: 422, y: 142, width: 120, height: 6, fontName: 'f4' },
    ],
  };

  const vtRes = parseCodeOfPointsPages([vaultPage]);
  assert.equal(vtRes.warnings.length, 0);
  assert.equal(vtRes.skillsByApparatus.vt.length, 2);
  const v119 = vtRes.skillsByApparatus.vt.find((s) => s.id === 'vt-119');
  assert.equal(v119.dv, 3.2);
  assert.equal(v119.description, 'Tsukahara t. w. 3/2 t.');

  const phRes = parseCodeOfPointsPages([phFractionPage]);
  assert.equal(phRes.warnings.length, 0);
  assert.equal(phRes.skillsByApparatus.ph.length, 1);
});

test('Preserves wrapped English tail lines with alternate fonts without leaking Spanish lines', () => {
  const vtWrappedPage = {
    pageNumber: 108,
    pageWidth: 842,
    pageHeight: 595,
    items: [
      { str: 'EG I: Sauts avec salto simple - Single salto vaults - Saltos', x: 19, y: 535, width: 300, height: 8, fontName: 'f7' },
      { str: '101. Renvs. av. et salto av. gr. avec 1/1 t. (Cuervo gr. a. ½ t.).', x: 17, y: 524, width: 120, height: 6, fontName: 'f5' },
      { str: 'Hdspr. fwd. and salto fwd. t. w. 1/1 t. (Cuervo t.', x: 25, y: 510, width: 115, height: 6, fontName: 'f2' },
      { str: 'w. ½ t.).', x: 25, y: 503, width: 25, height: 6, fontName: 'f8' },
      { str: 'Paloma mortal ad. agr. con 1/1 g. (Cuervo agr. con ½ g.).', x: 25, y: 496, width: 115, height: 6, fontName: 'f5' },
      { str: '2.4', x: 19, y: 408, width: 16, height: 12, fontName: 'f3' },
      { str: '102. Renvs. av. et salto av. gr. avec 3/2 t. (Cuervo gr. a. 1/1 t.).', x: 152, y: 524, width: 120, height: 6, fontName: 'f5' },
      { str: 'Hdspr. fwd. and salto fwd. t. w. 3/2 t. (Cuervo', x: 162, y: 510, width: 115, height: 6, fontName: 'f2' },
      { str: 't. w. 1/1 t.).', x: 162, y: 503, width: 35, height: 6, fontName: 'f8' },
      { str: 'Paloma mortal ad. agr. con 3/2 g. (Cuervo agr. con 1/1 g.).', x: 162, y: 496, width: 115, height: 6, fontName: 'f5' },
      { str: '2.8', x: 152, y: 408, width: 16, height: 12, fontName: 'f3' },
    ],
  };

  const srWrappedPage = {
    pageNumber: 86,
    pageWidth: 842,
    pageHeight: 595,
    items: [
      { str: 'A = 0,1', x: 62, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'B = 0,2', x: 197, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'C = 0,3', x: 335, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'D = 0,4', x: 468, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'E = 0,5', x: 604, y: 558, width: 41, height: 11, fontName: 'f1' },
      { str: 'F = 0,6 G = 0,7 H = 0,8', x: 694, y: 558, width: 131, height: 11, fontName: 'f1' },
      { str: 'EG I: Élan et balancers - Kip and swing elements - Impulsos', x: 17, y: 538, width: 280, height: 8, fontName: 'f7' },
      // Cell 26: incomplete English sentence wraps onto alternate font line
      { str: '26. Établissement en avant en tournant.', x: 152, y: 524, width: 100, height: 6, fontName: 'f5' },
      { str: 'Felge upward to support with straddled legs', x: 160, y: 510, width: 115, height: 6, fontName: 'f2' },
      { str: 'supported above the rings (2 s.).', x: 160, y: 503, width: 85, height: 6, fontName: 'f8' },
      { str: 'Dominación adelante voltear atrás al apoyo.', x: 160, y: 496, width: 115, height: 6, fontName: 'f5' },
      // Cell 30: completed English sentence must NOT pull in mixed-font Spanish line
      { str: '30. De la susp. dors. horiz., s’élever à l’hirondelle.', x: 693, y: 524, width: 115, height: 6, fontName: 'f5' },
      { str: 'From hanging scale rw. press to swallow (also', x: 703, y: 510, width: 115, height: 6, fontName: 'f2' },
      { str: 'to Support Scale) (2 s.).', x: 703, y: 503, width: 70, height: 6, fontName: 'f8' },
      { str: 'De la susp. dors. horiz., elev. a hirondelle', x: 703, y: 496, width: 105, height: 6, fontName: 'f5' },
      { str: '(tam-', x: 812, y: 496, width: 12, height: 6, fontName: 'f9' },
    ],
  };

  const vtRes = parseCodeOfPointsPages([vtWrappedPage]);
  assert.equal(
    vtRes.skillsByApparatus.vt.find((s) => s.id === 'vt-101').description,
    'Hdspr. fwd. and salto fwd. t. w. 1/1 t. (Cuervo t. w. ½ t.).'
  );
  assert.equal(
    vtRes.skillsByApparatus.vt.find((s) => s.id === 'vt-102').description,
    'Hdspr. fwd. and salto fwd. t. w. 3/2 t. (Cuervo t. w. 1/1 t.).'
  );

  const srRes = parseCodeOfPointsPages([srWrappedPage]);
  assert.equal(
    srRes.skillsByApparatus.sr.find((s) => s.id === 'sr-1-26').description,
    'Felge upward to support with straddled legs supported above the rings (2 s.).'
  );
  assert.equal(
    srRes.skillsByApparatus.sr.find((s) => s.id === 'sr-1-30').description,
    'From hanging scale rw. press to swallow (also to Support Scale) (2 s.).'
  );
});
