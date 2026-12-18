import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SOURCE_DIR = path.join(ROOT_DIR, 'skills');
const OUTPUT_DIR = path.join(ROOT_DIR, 'data', 'skills');

const APPARATUSES = ['fx', 'ph', 'sr', 'vt', 'pb', 'hb'];
const EXPECTED_TOTAL_RECORDS = 724;

const LETTER_DV_MAP = {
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
};

const MULTI_SALTO_PATTERN = /\b(double|triple|dbl\.?)\s+salto\b/i;
const SALTO_VAULT_PATTERN =
  /salto|double|cuervo|tsukahara|yurchenko|kasamatsu|roche|dragulescu|melissanidis/i;

/**
 * Derive conservative skill tags from apparatus and description.
 * @param {string} apparatus
 * @param {string} description
 * @returns {string[]}
 */
function extractTags(apparatus, description) {
  const tags = [];
  if (apparatus === 'fx' && MULTI_SALTO_PATTERN.test(description)) {
    tags.push('multi_salto');
  }
  if (apparatus === 'vt' && SALTO_VAULT_PATTERN.test(description)) {
    tags.push('salto_vault');
  }
  return tags;
}

/**
 * Normalize one apparatus JSON file and collect anomalies.
 * @param {string} apparatus
 */
function normalizeApparatus(apparatus) {
  const srcPath = path.join(SOURCE_DIR, `${apparatus}.json`);
  const raw = JSON.parse(fs.readFileSync(srcPath, 'utf8'));

  if (!Array.isArray(raw)) {
    throw new Error(`Expected array in ${srcPath}`);
  }

  const anomalies = [];
  const seenBaseIds = new Map();
  const normalized = [];

  for (let index = 0; index < raw.length; index += 1) {
    const entry = raw[index];
    const rawDesc = String(entry.description ?? '');
    const description = rawDesc.trim();
    if (rawDesc !== description) {
      anomalies.push(
        `[${apparatus}] Trimmed whitespace at index ${index} (number ${entry.number}): ${JSON.stringify(rawDesc)}`
      );
    }

    const number = Number(entry.number);
    const isVault = apparatus === 'vt';
    const elementGroup = isVault ? null : Number(entry['Element Group']);
    const letter = isVault ? null : String(entry.value ?? '').trim();
    const dv = isVault
      ? Number.parseFloat(String(entry.value ?? ''))
      : LETTER_DV_MAP[letter];

    const baseId = isVault
      ? `vt-${number}`
      : `${apparatus}-${elementGroup}-${number}`;

    const prevCount = seenBaseIds.get(baseId) ?? 0;
    const nextCount = prevCount + 1;
    seenBaseIds.set(baseId, nextCount);

    let id = baseId;
    if (nextCount > 1) {
      id = `${baseId}-${nextCount}`;
      anomalies.push(
        `[${apparatus}] Duplicate base ID "${baseId}" at index ${index}; disambiguated to "${id}" (dv=${dv}, desc=${JSON.stringify(description)})`
      );
    }

    const tags = extractTags(apparatus, description);

    normalized.push({
      id,
      apparatus,
      number,
      description,
      letter,
      dv,
      elementGroup,
      tags,
    });
  }

  return { normalized, anomalies };
}

/**
 * Validate normalized records for a single apparatus.
 * @param {string} apparatus
 * @param {Array<object>} skills
 */
function validateApparatusSkills(apparatus, skills) {
  const ids = new Set();
  const isVault = apparatus === 'vt';

  for (let i = 0; i < skills.length; i += 1) {
    const s = skills[i];
    const prefix = `${apparatus}[${i}] (${s.id})`;

    if (typeof s.id !== 'string' || s.id.length === 0) {
      throw new Error(`${prefix}: missing or invalid id`);
    }
    if (ids.has(s.id)) {
      throw new Error(`${prefix}: duplicate id "${s.id}"`);
    }
    ids.add(s.id);

    if (s.apparatus !== apparatus) {
      throw new Error(`${prefix}: invalid apparatus "${s.apparatus}"`);
    }
    if (!Number.isInteger(s.number) || s.number <= 0) {
      throw new Error(`${prefix}: invalid number "${s.number}"`);
    }
    if (typeof s.description !== 'string' || s.description.length === 0) {
      throw new Error(`${prefix}: missing description`);
    }
    if (typeof s.dv !== 'number' || !Number.isFinite(s.dv) || s.dv <= 0) {
      throw new Error(`${prefix}: invalid numeric dv "${s.dv}"`);
    }
    if (isVault) {
      if (s.letter !== null) {
        throw new Error(`${prefix}: vault letter must be null, got "${s.letter}"`);
      }
      if (s.elementGroup !== null) {
        throw new Error(
          `${prefix}: vault elementGroup must be null, got "${s.elementGroup}"`
        );
      }
    } else {
      if (typeof s.letter !== 'string' || !(s.letter in LETTER_DV_MAP)) {
        throw new Error(`${prefix}: invalid letter "${s.letter}"`);
      }
      if (![1, 2, 3, 4].includes(s.elementGroup)) {
        throw new Error(`${prefix}: invalid elementGroup "${s.elementGroup}"`);
      }
    }
    if (!Array.isArray(s.tags) || !s.tags.every((t) => typeof t === 'string')) {
      throw new Error(`${prefix}: tags must be string[]`);
    }
  }
}

function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  let totalRecords = 0;
  const allAnomalies = [];

  for (const apparatus of APPARATUSES) {
    const { normalized, anomalies } = normalizeApparatus(apparatus);
    validateApparatusSkills(apparatus, normalized);
    totalRecords += normalized.length;
    allAnomalies.push(...anomalies);

    const outPath = path.join(OUTPUT_DIR, `${apparatus}.json`);
    fs.writeFileSync(outPath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
    console.log(`Wrote ${normalized.length} skills -> ${path.relative(ROOT_DIR, outPath)}`);
  }

  if (totalRecords !== EXPECTED_TOTAL_RECORDS) {
    throw new Error(
      `Validation failed: expected total record count ${EXPECTED_TOTAL_RECORDS}, got ${totalRecords}`
    );
  }

  console.log(`\nValidation passed: ${totalRecords} total records across ${APPARATUSES.length} apparatuses.`);
  if (allAnomalies.length > 0) {
    console.log(`\nDetected ${allAnomalies.length} source data anomalies:`);
    for (const anomaly of allAnomalies) {
      console.log(`  - ${anomaly}`);
    }
  }
}

main();
