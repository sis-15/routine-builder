import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

import { parseCodeOfPointsPages } from '../src/parser/copParser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = fileURLToPath(new URL('.', import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const APPARATUSES = ['fx', 'ph', 'sr', 'vt', 'pb', 'hb'];

function parseArgs(argv) {
  const args = argv.slice(2);
  const write = args.includes('--write');
  const positional = args.filter((a) => !a.startsWith('--'));
  const pdfPath = positional[0]
    ? path.resolve(positional[0])
    : path.join(ROOT_DIR, 'TrimmedCoP2025-2028.pdf');
  return { pdfPath, write };
}

export async function extractPdfPages(pdfPath) {
  const data = new Uint8Array(fs.readFileSync(pdfPath));
  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;
  const pages = [];

  for (let p = 1; p <= doc.numPages; p += 1) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const viewport = page.getViewport({ scale: 1.0 });
    const items = content.items
      .filter((item) => typeof item.str === 'string' && item.str.trim().length > 0)
      .map((item) => ({
        str: item.str,
        x: item.transform[4],
        y: item.transform[5],
        width: item.width,
        height: item.height,
        fontName: item.fontName,
      }));

    pages.push({
      pageNumber: p,
      pageWidth: viewport.width,
      pageHeight: viewport.height,
      items,
    });
  }

  return pages;
}

function normalizeTextForComparison(text) {
  return text
    .replaceAll('½', '1/2')
    .replaceAll('¼', '1/4')
    .replaceAll('¾', '3/4')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function diffApparatus(apparatus, parsedSkills, existingSkills) {
  const parsedMap = new Map(parsedSkills.map((s) => [s.id, s]));
  const existingMap = new Map(existingSkills.map((s) => [s.id, s]));

  const added = [];
  const removed = [];
  const dvMismatches = [];
  const egMismatches = [];
  const descDiffs = [];

  for (const [id, parsed] of parsedMap) {
    const existing = existingMap.get(id);
    if (!existing) {
      added.push(parsed);
      continue;
    }
    if (parsed.dv !== existing.dv || parsed.letter !== existing.letter) {
      dvMismatches.push({ id, parsed, existing });
    }
    if (parsed.elementGroup !== existing.elementGroup) {
      egMismatches.push({ id, parsed, existing });
    }
    if (
      normalizeTextForComparison(parsed.description) !==
      normalizeTextForComparison(existing.description)
    ) {
      descDiffs.push({ id, parsed: parsed.description, existing: existing.description });
    }
  }

  for (const [id, existing] of existingMap) {
    if (!parsedMap.has(id)) {
      removed.push(existing);
    }
  }

  return { added, removed, dvMismatches, egMismatches, descDiffs };
}

async function main() {
  const { pdfPath, write } = parseArgs(process.argv);
  if (!fs.existsSync(pdfPath)) {
    console.error(`PDF not found: ${pdfPath}`);
    process.exit(1);
  }

  const overridesPath = path.join(ROOT_DIR, 'data', 'skills', 'overrides.json');
  const overrides = fs.existsSync(overridesPath)
    ? JSON.parse(fs.readFileSync(overridesPath, 'utf8'))
    : {};

  console.log(`Extracting pages from ${path.relative(ROOT_DIR, pdfPath)}...`);
  const pages = await extractPdfPages(pdfPath);
  const { skillsByApparatus, warnings, stats } = parseCodeOfPointsPages(pages, overrides);

  console.log(
    `\nParsed ${stats.parsedPages}/${stats.totalPages} pages (skipped ${stats.skippedPages}, overrides applied: ${stats.overridesApplied})`
  );

  let totalParsed = 0;
  let totalExisting = 0;
  let totalDvMatches = 0;

  for (const app of APPARATUSES) {
    const parsed = skillsByApparatus[app];
    const existingPath = path.join(ROOT_DIR, 'data', 'skills', `${app}.json`);
    const existing = fs.existsSync(existingPath)
      ? JSON.parse(fs.readFileSync(existingPath, 'utf8'))
      : [];

    const diff = diffApparatus(app, parsed, existing);
    const matchedIds = parsed.length - diff.added.length;
    const exactDvMatches = matchedIds - diff.dvMismatches.length - diff.egMismatches.length;
    totalParsed += parsed.length;
    totalExisting += existing.length;
    totalDvMatches += exactDvMatches;

    console.log(
      `\n[${app.toUpperCase()}] parsed=${parsed.length}, existing=${existing.length}, added=${diff.added.length}, removed=${diff.removed.length}, dvMismatches=${diff.dvMismatches.length}, egMismatches=${diff.egMismatches.length}, descDiffs=${diff.descDiffs.length}`
    );

    for (const item of diff.added.slice(0, 10)) {
      console.log(`  + ADDED ${item.id} (${item.letter ?? item.dv}): ${item.description}`);
    }
    for (const item of diff.removed.slice(0, 10)) {
      console.log(`  - REMOVED ${item.id} (${item.letter ?? item.dv}): ${item.description}`);
    }
    for (const m of diff.dvMismatches.slice(0, 10)) {
      console.log(
        `  ! DV MISMATCH ${m.id}: parsed=${m.parsed.letter ?? ''}(${m.parsed.dv}) vs existing=${m.existing.letter ?? ''}(${m.existing.dv}) | "${m.parsed.description}"`
      );
    }
    for (const d of diff.descDiffs.slice(0, 5)) {
      console.log(`  ~ DESC DIFF ${d.id}:\n      parsed:   "${d.parsed}"\n      existing: "${d.existing}"`);
    }
  }

  const pct = totalExisting > 0 ? ((totalDvMatches / totalExisting) * 100).toFixed(2) : '0.00';
  console.log(
    `\nSummary: parsed=${totalParsed}, existing=${totalExisting}, exact ID+EG+DV match=${totalDvMatches}/${totalExisting} (${pct}%)`
  );

  if (warnings.length > 0) {
    console.log(`\nParser warnings (${warnings.length}):`);
    for (const w of warnings) {
      console.log(`  - ${w}`);
    }
  }

  if (write) {
    for (const app of APPARATUSES) {
      const outPath = path.join(ROOT_DIR, 'data', 'skills', `${app}.json`);
      fs.writeFileSync(
        outPath,
        `${JSON.stringify(skillsByApparatus[app], null, 2)}\n`,
        'utf8'
      );
      console.log(`Wrote ${skillsByApparatus[app].length} skills -> ${path.relative(ROOT_DIR, outPath)}`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}
