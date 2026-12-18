import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { diffSkillCatalogs } from '../src/parser/diff.js';
import { buildSkillsZipBytes, buildStoreZip, crc32 } from '../src/parser/zipExport.js';

test('diffSkillCatalogs detects added, removed, dvChanged, and descriptionChanged across apparatuses', () => {
  const current = {
    fx: [
      { id: 'fx-1-1', apparatus: 'fx', number: 1, description: 'Old desc', letter: 'A', dv: 0.1, elementGroup: 1 },
      { id: 'fx-1-2', apparatus: 'fx', number: 2, description: 'V-sit', letter: 'B', dv: 0.2, elementGroup: 1 },
      { id: 'fx-1-9', apparatus: 'fx', number: 9, description: 'Removed skill', letter: 'C', dv: 0.3, elementGroup: 1 },
    ],
    vt: [
      { id: 'vt-101', apparatus: 'vt', number: 101, description: 'Cuervo', letter: null, dv: 2.4, elementGroup: null },
    ],
  };

  const parsed = {
    fx: [
      { id: 'fx-1-1', apparatus: 'fx', number: 1, description: 'Updated desc', letter: 'A', dv: 0.1, elementGroup: 1 },
      { id: 'fx-1-2', apparatus: 'fx', number: 2, description: 'V-sit', letter: 'C', dv: 0.3, elementGroup: 1 },
      { id: 'fx-2-16', apparatus: 'fx', number: 16, description: 'New double salto', letter: 'D', dv: 0.4, elementGroup: 2 },
    ],
    vt: [
      { id: 'vt-101', apparatus: 'vt', number: 101, description: 'Cuervo', letter: null, dv: 2.8, elementGroup: null },
    ],
  };

  const diff = diffSkillCatalogs(current, parsed);
  assert.equal(diff.totals.current, 4);
  assert.equal(diff.totals.parsed, 4);
  assert.equal(diff.totals.added, 1);
  assert.equal(diff.totals.removed, 1);
  assert.equal(diff.totals.dvChanged, 2);
  assert.equal(diff.totals.descriptionChanged, 1);

  assert.equal(diff.byApparatus.fx.added[0].skill.id, 'fx-2-16');
  assert.equal(diff.byApparatus.fx.removed[0].skill.id, 'fx-1-9');
  assert.equal(diff.byApparatus.fx.dvChanged[0].fromDv, 0.2);
  assert.equal(diff.byApparatus.fx.dvChanged[0].toDv, 0.3);
  assert.equal(diff.byApparatus.fx.descriptionChanged[0].id, 'fx-1-1');
  assert.equal(diff.byApparatus.vt.dvChanged[0].toDv, 2.8);
});

test('crc32 and buildStoreZip / buildSkillsZipBytes produce valid standard ZIP archive', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);

  const sampleCatalog = {
    fx: [{ id: 'fx-1-1', dv: 0.1 }],
    ph: [],
    sr: [],
    vt: [{ id: 'vt-101', dv: 2.4 }],
    pb: [],
    hb: [],
  };

  const zipBytes = buildSkillsZipBytes(sampleCatalog);
  // Check PK local header signature & EOCD signature
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint32(zipBytes.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(zipBytes.length - 12, true), 6); // 6 files

  // Verify with Python's zipfile.testzip() and exact file contents
  const tmpFile = path.join(os.tmpdir(), `cop-skills-test-${Date.now()}.zip`);
  fs.writeFileSync(tmpFile, zipBytes);
  try {
    const out = execFileSync(
      'python',
      [
        '-c',
        `import zipfile, json, sys; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(','.join(z.namelist())); print(json.loads(z.read('vt.json'))[0]['dv'])`,
        tmpFile,
      ],
      { encoding: 'utf8' }
    );
    const lines = out.trim().split(/\r?\n/);
    assert.equal(lines[0], 'fx.json,ph.json,sr.json,vt.json,pb.json,hb.json');
    assert.equal(lines[1], '2.4');
  } finally {
    fs.unlinkSync(tmpFile);
  }
});
