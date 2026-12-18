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
