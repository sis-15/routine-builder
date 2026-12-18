import { APPARATUSES } from '../engine/constants.js';
import { evaluateRoutine } from '../engine/scorer.js';
import { resolveApparatusRule } from '../engine/validators.js';

const WORKSPACE_STORAGE_KEY = 'mag_routine_builder.workspace.v1';
const SAVED_ROUTINES_STORAGE_KEY = 'mag_routine_builder.saved.v1';
const CUSTOM_CATALOG_STORAGE_KEY = 'cop_custom_catalog_v1';
const DEFAULT_NON_VT_SLOTS = 8;

const VALID_LEVELS = new Set(['mdp-8', 'mdp-9', 'mdp-10', 'fig']);

let nextSlotCounter = 1;
function createSlot(elementGroupFilter = 'all', skillId = '') {
  const slotId = `slot-${Date.now().toString(36)}-${nextSlotCounter}`;
  nextSlotCounter += 1;
  return { slotId, elementGroupFilter, skillId };
}

function createEmptyDraft(apparatus) {
  const count = apparatus === 'vt' ? 1 : DEFAULT_NON_VT_SLOTS;
  const slots = [];
  for (let i = 0; i < count; i += 1) {
    slots.push(createSlot('all', ''));
  }
  return {
    routineName: '',
    slots,
    cvBonus: 0,
    neutralDeductions: 0,
    stuckDismount: false,
  };
}

function createInitialDrafts() {
  const drafts = {};
  for (const app of APPARATUSES) {
    drafts[app] = createEmptyDraft(app);
  }
  return drafts;
}

function safeParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Decoupled reactive store with in-memory data caching and localStorage persistence.
 */
export function createStore() {
  const listeners = new Set();

  let rulebook = null;
  const skillsCache = new Map();
  const inflightSkills = new Map();
  let inflightRulebook = null;

  let state = {
    apparatus: 'fx',
    level: 'mdp-10',
    drafts: createInitialDrafts(),
    savedRoutines: [],
    customCatalogMeta: null,
    loading: true,
    error: null,
  };

  function emit() {
    for (const listener of listeners) {
      listener(getPublicState());
    }
  }

  function persistWorkspace() {
    try {
      const payload = {
        version: 1,
        apparatus: state.apparatus,
        level: state.level,
        drafts: state.drafts,
      };
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private browsing errors cleanly.
    }
  }

  function persistSavedRoutines() {
    try {
      localStorage.setItem(
        SAVED_ROUTINES_STORAGE_KEY,
        JSON.stringify(state.savedRoutines)
      );
    } catch {
      // Ignore storage errors cleanly.
    }
  }

  function restoreFromStorage() {
    try {
      const rawWorkspace = localStorage.getItem(WORKSPACE_STORAGE_KEY);
      if (rawWorkspace) {
        const parsed = safeParseJson(rawWorkspace);
        if (parsed && typeof parsed === 'object') {
          if (APPARATUSES.includes(parsed.apparatus)) {
            state.apparatus = parsed.apparatus;
          }
          if (VALID_LEVELS.has(parsed.level)) {
            state.level = parsed.level;
          }
          if (parsed.drafts && typeof parsed.drafts === 'object') {
            for (const app of APPARATUSES) {
              const d = parsed.drafts[app];
              if (d && Array.isArray(d.slots) && d.slots.length > 0) {
                state.drafts[app] = {
                  routineName: typeof d.routineName === 'string' ? d.routineName : '',
                  slots: d.slots.map((s) =>
                    createSlot(
                      s.elementGroupFilter ?? 'all',
                      typeof s.skillId === 'string' ? s.skillId : ''
                    )
                  ),
                  cvBonus: Number.isFinite(Number(d.cvBonus)) ? Math.max(0, Number(d.cvBonus)) : 0,
                  neutralDeductions: Number.isFinite(Number(d.neutralDeductions))
                    ? Math.max(0, Number(d.neutralDeductions))
                    : 0,
                  stuckDismount: Boolean(d.stuckDismount),
                };
              }
            }
          }
        }
      }

      const rawSaved = localStorage.getItem(SAVED_ROUTINES_STORAGE_KEY);
      if (rawSaved) {
        const parsedSaved = safeParseJson(rawSaved);
        if (Array.isArray(parsedSaved)) {
          state.savedRoutines = parsedSaved.filter(
            (r) =>
              r &&
              typeof r === 'object' &&
              typeof r.id === 'string' &&
              typeof r.name === 'string' &&
              APPARATUSES.includes(r.apparatus)
          );
        }
      }

      const rawCustomCatalog = localStorage.getItem(CUSTOM_CATALOG_STORAGE_KEY);
      if (rawCustomCatalog) {
        const parsedCatalog = safeParseJson(rawCustomCatalog);
        if (
          parsedCatalog &&
          typeof parsedCatalog === 'object' &&
          parsedCatalog.skillsByApparatus &&
          typeof parsedCatalog.skillsByApparatus === 'object'
        ) {
          state.customCatalogMeta = {
            sourceFilename:
              typeof parsedCatalog.sourceFilename === 'string'
                ? parsedCatalog.sourceFilename
                : 'Custom PDF',
            importedAt:
              typeof parsedCatalog.importedAt === 'string'
                ? parsedCatalog.importedAt
                : new Date().toISOString(),
          };
          for (const app of APPARATUSES) {
            const list = parsedCatalog.skillsByApparatus[app];
            if (Array.isArray(list)) {
              skillsCache.set(app, list);
            }
          }
        }
      }
    } catch {
      // Ignore malformed localStorage data.
    }
  }

  async function ensureRulebook() {
    if (rulebook) return rulebook;
    if (!inflightRulebook) {
      inflightRulebook = fetch('./data/rulesets/mag-2025-2028.json')
        .then((res) => {
          if (!res.ok) throw new Error(`Failed to load rulebook (${res.status})`);
          return res.json();
        })
        .then((json) => {
          rulebook = json;
          return json;
        })
        .finally(() => {
          inflightRulebook = null;
        });
    }
    return inflightRulebook;
  }

  async function ensureApparatusSkills(apparatus) {
    if (skillsCache.has(apparatus)) {
      return skillsCache.get(apparatus);
    }
    if (!inflightSkills.has(apparatus)) {
      const promise = fetch(`./data/skills/${apparatus}.json`)
        .then((res) => {
          if (!res.ok) {
            throw new Error(`Failed to load ${apparatus} skills (${res.status})`);
          }
          return res.json();
        })
        .then((list) => {
          skillsCache.set(apparatus, list);
          return list;
        })
        .finally(() => {
          inflightSkills.delete(apparatus);
        });
      inflightSkills.set(apparatus, promise);
    }
    return inflightSkills.get(apparatus);
  }

  function getActiveDraft() {
    return state.drafts[state.apparatus];
  }

  function getEvaluation() {
    const draft = getActiveDraft();
    const skillsList = skillsCache.get(state.apparatus);
    if (!rulebook || !skillsList) return null;

    const skillMap = new Map(skillsList.map((s) => [s.id, s]));
    const selectedSkills = draft.slots
      .map((slot) => (slot.skillId ? skillMap.get(slot.skillId) : null))
      .filter(Boolean);

    return evaluateRoutine(
      {
        apparatus: state.apparatus,
        rulesetId: state.level,
        skills: selectedSkills,
        cvBonus: draft.cvBonus,
        neutralDeductions: draft.neutralDeductions,
        stuckDismount: draft.stuckDismount,
      },
      rulebook
    );
  }

  function getApparatusRule() {
    if (!rulebook) return null;
    return resolveApparatusRule(rulebook, state.level, state.apparatus);
  }

  function getMissingSlotSkills() {
    const skillsList = skillsCache.get(state.apparatus);
    if (!skillsList) return [];
    const validIds = new Set(skillsList.map((s) => s.id));
    const draft = getActiveDraft();
    const missing = [];
    draft.slots.forEach((slot, idx) => {
      if (slot.skillId && !validIds.has(slot.skillId)) {
        missing.push({
          slotId: slot.slotId,
          slotNumber: idx + 1,
          skillId: slot.skillId,
        });
      }
    });
    return missing;
  }

  function getPublicState() {
    const draft = getActiveDraft();
    return {
      apparatus: state.apparatus,
      level: state.level,
      routineName: draft.routineName,
      slots: draft.slots,
      cvBonus: draft.cvBonus,
      neutralDeductions: draft.neutralDeductions,
      stuckDismount: draft.stuckDismount,
      drafts: state.drafts,
      savedRoutines: state.savedRoutines,
      customCatalogMeta: state.customCatalogMeta,
      missingSlotSkills: getMissingSlotSkills(),
      skills: skillsCache.get(state.apparatus) ?? [],
      rulebook,
      apparatusRule: getApparatusRule(),
      evaluation: getEvaluation(),
      loading: state.loading,
      error: state.error,
    };
  }

  async function init() {
    restoreFromStorage();
    state.loading = true;
    state.error = null;
    emit();

    try {
      await Promise.all([ensureRulebook(), ensureApparatusSkills(state.apparatus)]);
      state.loading = false;
      emit();
    } catch (err) {
      state.loading = false;
      state.error = err instanceof Error ? err.message : String(err);
      emit();
    }
  }

  async function setApparatus(apparatus) {
    if (!APPARATUSES.includes(apparatus) || apparatus === state.apparatus) return;
    state.apparatus = apparatus;
    state.error = null;
    if (!skillsCache.has(apparatus)) {
      state.loading = true;
      emit();
      try {
        await ensureApparatusSkills(apparatus);
        state.loading = false;
      } catch (err) {
        state.loading = false;
        state.error = err instanceof Error ? err.message : String(err);
      }
    }
    persistWorkspace();
    emit();
  }

  function setLevel(level) {
    if (!VALID_LEVELS.has(level) || level === state.level) return;
    state.level = level;
    persistWorkspace();
    emit();
  }

  function updateDraftFields(patch) {
    const draft = getActiveDraft();
    if (patch.routineName !== undefined) {
      draft.routineName = String(patch.routineName);
    }
    if (patch.cvBonus !== undefined) {
      const parsed = Number.parseFloat(patch.cvBonus);
      draft.cvBonus = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    }
    if (patch.neutralDeductions !== undefined) {
      const parsed = Number.parseFloat(patch.neutralDeductions);
      draft.neutralDeductions = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    }
    if (patch.stuckDismount !== undefined) {
      draft.stuckDismount = Boolean(patch.stuckDismount);
    }
    persistWorkspace();
    emit();
  }

  function addSlot() {
    if (state.apparatus === 'vt') return;
    const draft = getActiveDraft();
    draft.slots.push(createSlot('all', ''));
    persistWorkspace();
    emit();
  }

  function removeSlot(slotId) {
    if (state.apparatus === 'vt') return;
    const draft = getActiveDraft();
    if (draft.slots.length <= 1) {
      draft.slots[0] = createSlot('all', '');
    } else {
      draft.slots = draft.slots.filter((s) => s.slotId !== slotId);
    }
    persistWorkspace();
    emit();
  }

  function moveSlot(slotId, direction) {
    if (state.apparatus === 'vt') return;
    const draft = getActiveDraft();
    const idx = draft.slots.findIndex((s) => s.slotId === slotId);
    if (idx === -1) return;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= draft.slots.length) return;
    const copy = [...draft.slots];
    const [item] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, item);
    draft.slots = copy;
    persistWorkspace();
    emit();
  }

  function updateSlot(slotId, patch) {
    const draft = getActiveDraft();
    const slot = draft.slots.find((s) => s.slotId === slotId);
    if (!slot) return;
    if (patch.elementGroupFilter !== undefined) {
      slot.elementGroupFilter = patch.elementGroupFilter;
    }
    if (patch.skillId !== undefined) {
      slot.skillId = patch.skillId;
    }
    persistWorkspace();
    emit();
  }

  function setSlotCount(targetCount) {
    if (state.apparatus === 'vt') return;
    const count = Math.max(1, Math.min(15, Number.parseInt(targetCount, 10) || 1));
    const draft = getActiveDraft();
    if (draft.slots.length < count) {
      while (draft.slots.length < count) {
        draft.slots.push(createSlot('all', ''));
      }
    } else if (draft.slots.length > count) {
      draft.slots = draft.slots.slice(0, count);
    }
    persistWorkspace();
    emit();
  }

  function clearRoutine() {
    state.drafts[state.apparatus] = createEmptyDraft(state.apparatus);
    persistWorkspace();
    emit();
  }

  function saveRoutine(nameInput) {
    const draft = getActiveDraft();
    const name = (nameInput ?? draft.routineName).trim();
    if (!name) {
      throw new Error('Please enter a routine name before saving.');
    }
    draft.routineName = name;

    const existingIdx = state.savedRoutines.findIndex(
      (r) => r.name.toLowerCase() === name.toLowerCase() && r.apparatus === state.apparatus
    );
    const record = {
      id:
        existingIdx >= 0
          ? state.savedRoutines[existingIdx].id
          : `rt-${Date.now().toString(36)}`,
      name,
      apparatus: state.apparatus,
      level: state.level,
      slots: draft.slots.map((s) => ({
        elementGroupFilter: s.elementGroupFilter,
        skillId: s.skillId,
      })),
      cvBonus: draft.cvBonus,
      neutralDeductions: draft.neutralDeductions,
      stuckDismount: draft.stuckDismount,
      updatedAt: new Date().toISOString(),
    };

    if (existingIdx >= 0) {
      state.savedRoutines[existingIdx] = record;
    } else {
      state.savedRoutines = [record, ...state.savedRoutines];
    }

    persistSavedRoutines();
    persistWorkspace();
    emit();
    return record;
  }

  async function loadSavedRoutine(id) {
    const record = state.savedRoutines.find((r) => r.id === id);
    if (!record) return;
    await ensureApparatusSkills(record.apparatus);

    state.apparatus = record.apparatus;
    if (VALID_LEVELS.has(record.level)) {
      state.level = record.level;
    }
    state.drafts[record.apparatus] = {
      routineName: record.name,
      slots:
        Array.isArray(record.slots) && record.slots.length > 0
          ? record.slots.map((s) =>
              createSlot(s.elementGroupFilter ?? 'all', s.skillId ?? '')
            )
          : createEmptyDraft(record.apparatus).slots,
      cvBonus: Number(record.cvBonus) || 0,
      neutralDeductions: Number(record.neutralDeductions) || 0,
      stuckDismount: Boolean(record.stuckDismount),
    };
    persistWorkspace();
    emit();
  }

  function deleteSavedRoutine(id) {
    state.savedRoutines = state.savedRoutines.filter((r) => r.id !== id);
    persistSavedRoutines();
    emit();
  }

  function exportRoutineJson() {
    const draft = getActiveDraft();
    const payload = {
      schema: 'mag-routine-v1',
      routineName: draft.routineName || `${state.apparatus.toUpperCase()} Routine`,
      apparatus: state.apparatus,
      level: state.level,
      cvBonus: draft.cvBonus,
      neutralDeductions: draft.neutralDeductions,
      stuckDismount: draft.stuckDismount,
      slots: draft.slots.map((s) => ({
        elementGroupFilter: s.elementGroupFilter,
        skillId: s.skillId,
      })),
      exportedAt: new Date().toISOString(),
    };
    return JSON.stringify(payload, null, 2);
  }

  async function importRoutineJson(jsonText) {
    const parsed = safeParseJson(jsonText);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid JSON file.');
    }
    if (!APPARATUSES.includes(parsed.apparatus)) {
      throw new Error(`Invalid or unsupported apparatus "${parsed.apparatus}".`);
    }
    if (!VALID_LEVELS.has(parsed.level)) {
      throw new Error(`Invalid or unsupported level "${parsed.level}".`);
    }
    if (!Array.isArray(parsed.slots) || parsed.slots.length === 0) {
      throw new Error('Imported routine must include a non-empty "slots" array.');
    }

    const apparatusSkills = await ensureApparatusSkills(parsed.apparatus);
    const validIds = new Set(apparatusSkills.map((s) => s.id));

    const validatedSlots = parsed.slots.map((slot, idx) => {
      if (!slot || typeof slot !== 'object') {
        throw new Error(`Invalid slot at index ${idx}.`);
      }
      const skillId = typeof slot.skillId === 'string' ? slot.skillId : '';
      if (skillId && !validIds.has(skillId)) {
        throw new Error(
          `Unknown skill ID "${skillId}" for apparatus "${parsed.apparatus}".`
        );
      }
      const egFilter =
        slot.elementGroupFilter === undefined ? 'all' : String(slot.elementGroupFilter);
      return createSlot(egFilter, skillId);
    });

    const cvBonus = Number(parsed.cvBonus ?? 0);
    const neutralDeductions = Number(parsed.neutralDeductions ?? 0);
    if (!Number.isFinite(cvBonus) || cvBonus < 0) {
      throw new Error('Invalid cvBonus in imported JSON.');
    }
    if (!Number.isFinite(neutralDeductions) || neutralDeductions < 0) {
      throw new Error('Invalid neutralDeductions in imported JSON.');
    }

    state.apparatus = parsed.apparatus;
    state.level = parsed.level;
    state.drafts[parsed.apparatus] = {
      routineName: typeof parsed.routineName === 'string' ? parsed.routineName : '',
      slots:
        parsed.apparatus === 'vt' ? [validatedSlots[0]] : validatedSlots,
      cvBonus,
      neutralDeductions,
      stuckDismount: Boolean(parsed.stuckDismount),
    };

    persistWorkspace();
    emit();
  }

  async function getFullCatalog() {
    await Promise.all(APPARATUSES.map((app) => ensureApparatusSkills(app)));
    const catalog = {};
    for (const app of APPARATUSES) {
      catalog[app] = skillsCache.get(app) ?? [];
    }
    return catalog;
  }

  function applyCustomCatalog(skillsByApparatus, meta = {}) {
    if (!skillsByApparatus || typeof skillsByApparatus !== 'object') {
      throw new Error('Custom catalog must be an object keyed by apparatus.');
    }

    const sourceFilename =
      typeof meta.sourceFilename === 'string' && meta.sourceFilename.trim()
        ? meta.sourceFilename.trim()
        : 'Custom CoP PDF';
    const importedAt =
      typeof meta.importedAt === 'string' ? meta.importedAt : new Date().toISOString();

    const normalizedCatalog = {};
    const validIdsByApp = {};
    for (const app of APPARATUSES) {
      const list = Array.isArray(skillsByApparatus[app]) ? skillsByApparatus[app] : [];
      normalizedCatalog[app] = list;
      skillsCache.set(app, list);
      validIdsByApp[app] = new Set(list.map((s) => s.id));
    }

    state.customCatalogMeta = { sourceFilename, importedAt };

    try {
      localStorage.setItem(
        CUSTOM_CATALOG_STORAGE_KEY,
        JSON.stringify({
          sourceFilename,
          importedAt,
          skillsByApparatus: normalizedCatalog,
        })
      );
    } catch {
      // Ignore storage quota errors while still updating in-memory cache.
    }

    const removedInActiveDraft = getMissingSlotSkills();
    const removedInSavedRoutines = [];
    for (const saved of state.savedRoutines) {
      const validIds = validIdsByApp[saved.apparatus] ?? new Set();
      for (const slot of saved.slots ?? []) {
        if (slot.skillId && !validIds.has(slot.skillId)) {
          removedInSavedRoutines.push({
            routineId: saved.id,
            routineName: saved.name,
            apparatus: saved.apparatus,
            skillId: slot.skillId,
          });
        }
      }
    }

    emit();
    return { removedInActiveDraft, removedInSavedRoutines };
  }

  async function resetCustomCatalog() {
    try {
      localStorage.removeItem(CUSTOM_CATALOG_STORAGE_KEY);
    } catch {
      // Ignore storage errors cleanly.
    }
    state.customCatalogMeta = null;
    skillsCache.clear();
    inflightSkills.clear();
    state.loading = true;
    state.error = null;
    emit();

    try {
      await ensureApparatusSkills(state.apparatus);
      state.loading = false;
    } catch (err) {
      state.loading = false;
      state.error = err instanceof Error ? err.message : String(err);
    }
    emit();
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return {
    init,
    subscribe,
    getState: getPublicState,
    getFullCatalog,
    applyCustomCatalog,
    resetCustomCatalog,
    setApparatus,
    setLevel,
    updateDraftFields,
    addSlot,
    removeSlot,
    moveSlot,
    updateSlot,
    setSlotCount,
    clearRoutine,
    saveRoutine,
    loadSavedRoutine,
    deleteSavedRoutine,
    exportRoutineJson,
    importRoutineJson,
  };
}
