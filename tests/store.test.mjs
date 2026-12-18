import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStore } from '../src/state/store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function createMockGlobals() {
  const storage = new Map();
  let fetchCalls = 0;

  globalThis.localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => {
      storage.set(k, String(v));
    },
    removeItem: (k) => {
      storage.delete(k);
    },
    clear: () => {
      storage.clear();
    },
  };

  globalThis.fetch = async (url) => {
    fetchCalls += 1;
    const rel = String(url).replace(/^\.\//, '');
    const fullPath = path.join(ROOT_DIR, rel);
    if (!fs.existsSync(fullPath)) {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    return { ok: true, status: 200, json: async () => parsed };
  };

  return {
    storage,
    getFetchCalls: () => fetchCalls,
  };
}

test('Store caches rulebook and apparatus skills, preserves per-apparatus drafts, and persists to localStorage', async () => {
  const env = createMockGlobals();
  const store = createStore();
  await store.init();

  assert.equal(env.getFetchCalls(), 2); // rulebook + fx.json

  let state = store.getState();
  assert.equal(state.apparatus, 'fx');
  assert.equal(state.slots.length, 8);

  // Fill FX slots
  store.updateSlot(state.slots[0].slotId, { skillId: 'fx-1-1' });
  store.updateSlot(state.slots[1].slotId, { skillId: 'fx-3-24' });
  store.updateSlot(state.slots[7].slotId, { skillId: 'fx-4-3' });
  store.updateDraftFields({ cvBonus: 0.2, neutralDeductions: 0.5, stuckDismount: true });

  state = store.getState();
  assert.equal(state.evaluation.startValue, 12.2);

  // Switch to VT and score a vault
  await store.setApparatus('vt');
  assert.equal(env.getFetchCalls(), 3); // vt.json fetched once
  state = store.getState();
  assert.equal(state.slots.length, 1);
  assert.equal(state.apparatusRule.stickBonus.enabled, false);

  store.updateSlot(state.slots[0].slotId, { skillId: 'vt-101' });
  state = store.getState();
  assert.equal(state.evaluation.startValue, 12.4);

  // Switch back to FX -> cached (no extra fetch!) and FX draft preserved
  await store.setApparatus('fx');
  assert.equal(env.getFetchCalls(), 3);
  state = store.getState();
  assert.equal(state.slots[1].skillId, 'fx-3-24');
  assert.equal(state.evaluation.startValue, 12.2);

  // Re-create store from localStorage -> restores apparatus & drafts intact
  const restoredStore = createStore();
  await restoredStore.init();
  const restored = restoredStore.getState();
  assert.equal(restored.apparatus, 'fx');
  assert.equal(restored.slots[1].skillId, 'fx-3-24');
  assert.equal(restored.cvBonus, 0.2);
  assert.equal(restored.neutralDeductions, 0.5);
  assert.equal(restored.stuckDismount, true);
  assert.equal(restored.evaluation.startValue, 12.2);
});

test('Store save/load/delete and export/import JSON validate skill IDs', async () => {
  createMockGlobals();
  const store = createStore();
  await store.init();

  const initialSlots = store.getState().slots;
  store.updateSlot(initialSlots[0].slotId, { skillId: 'fx-1-1' });
  store.updateSlot(initialSlots[7].slotId, { skillId: 'fx-3-3' });

  const saved = store.saveRoutine('My FX Routine');
  assert.equal(store.getState().savedRoutines.length, 1);

  const exportedJson = store.exportRoutineJson();

  await store.setApparatus('hb');
  assert.equal(store.getState().apparatus, 'hb');

  await store.loadSavedRoutine(saved.id);
  assert.equal(store.getState().apparatus, 'fx');
  assert.equal(store.getState().routineName, 'My FX Routine');
  assert.equal(store.getState().slots[7].skillId, 'fx-3-3');

  // Import invalid skillId throws clean validation error
  const badPayload = JSON.parse(exportedJson);
  badPayload.slots[0].skillId = 'fx-99-999';
  await assert.rejects(
    () => store.importRoutineJson(JSON.stringify(badPayload)),
    /Unknown skill ID/
  );

  // Import valid JSON works
  await store.importRoutineJson(exportedJson);
  assert.equal(store.getState().slots[0].skillId, 'fx-1-1');

  store.deleteSavedRoutine(saved.id);
  assert.equal(store.getState().savedRoutines.length, 0);
});

test('Store applyCustomCatalog updates DVs, flags removed skills, persists to localStorage, and resetCustomCatalog restores built-in', async () => {
  const env = createMockGlobals();
  const store = createStore();
  await store.init();

  const initialSlots = store.getState().slots;
  store.updateSlot(initialSlots[0].slotId, { skillId: 'fx-1-1' }); // A (0.1)
  store.updateSlot(initialSlots[7].slotId, { skillId: 'fx-3-3' }); // C (0.3)

  const beforeSv = store.getState().evaluation.startValue;
  const fullCatalog = await store.getFullCatalog();

  // Upgrade fx-1-1 from 0.1 to 0.3 (C) and remove fx-3-3 in custom catalog
  const customFx = fullCatalog.fx
    .filter((s) => s.id !== 'fx-3-3')
    .map((s) => (s.id === 'fx-1-1' ? { ...s, letter: 'C', dv: 0.3 } : s));

  const applySummary = store.applyCustomCatalog(
    { ...fullCatalog, fx: customFx },
    { sourceFilename: 'MAG_CoP_2026.pdf' }
  );

  assert.equal(applySummary.removedInActiveDraft.length, 1);
  assert.equal(applySummary.removedInActiveDraft[0].skillId, 'fx-3-3');

  const updatedState = store.getState();
  assert.equal(updatedState.customCatalogMeta.sourceFilename, 'MAG_CoP_2026.pdf');
  assert.equal(updatedState.missingSlotSkills.length, 1);
  assert.equal(updatedState.missingSlotSkills[0].skillId, 'fx-3-3');
  assert.equal(updatedState.evaluation.difficultyValue, 0.3);
  assert.notEqual(updatedState.evaluation.startValue, beforeSv);
  assert.ok(env.storage.has('cop_custom_catalog_v1'));

  // Reload store -> restores custom catalog from localStorage automatically
  const reloadedStore = createStore();
  await reloadedStore.init();
  assert.equal(reloadedStore.getState().customCatalogMeta.sourceFilename, 'MAG_CoP_2026.pdf');
  assert.equal(reloadedStore.getState().evaluation.difficultyValue, 0.3);

  // Reset to built-in
  await reloadedStore.resetCustomCatalog();
  const resetState = reloadedStore.getState();
  assert.equal(resetState.customCatalogMeta, null);
  assert.equal(resetState.missingSlotSkills.length, 0);
  assert.equal(resetState.evaluation.difficultyValue, 0.4); // fx-1-1 (0.1) + fx-3-3 (0.3)
  assert.equal(resetState.evaluation.startValue, beforeSv);
  assert.ok(!env.storage.has('cop_custom_catalog_v1'));
});
