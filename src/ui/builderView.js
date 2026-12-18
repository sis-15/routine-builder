import { DROP_REASONS } from '../engine/constants.js';

const APPARATUS_LABELS = {
  fx: 'Floor Exercise (FX)',
  ph: 'Pommel Horse (PH)',
  sr: 'Still Rings (SR)',
  vt: 'Vault (VT)',
  pb: 'Parallel Bars (PB)',
  hb: 'Horizontal Bar (HB)',
};

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function filterSkills(skills, egFilter, query, selectedSkillId, isVault) {
  const normalizedQuery = query.trim().toLowerCase();
  const numericEg = egFilter !== 'all' ? Number(egFilter) : null;

  const matches = skills.filter((skill) => {
    if (!isVault && numericEg !== null && skill.elementGroup !== numericEg) {
      return false;
    }
    if (!normalizedQuery) return true;
    const haystack = [
      skill.description,
      String(skill.number),
      skill.letter ?? '',
      skill.dv.toFixed(1),
      skill.id,
      ...(skill.tags ?? []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  if (selectedSkillId && !matches.some((s) => s.id === selectedSkillId)) {
    const selected = skills.find((s) => s.id === selectedSkillId);
    if (selected) {
      return [selected, ...matches];
    }
  }
  return matches;
}

function formatSkillOptionLabel(skill, isVault) {
  if (isVault) {
    return `#${skill.number} · SV ${skill.dv.toFixed(1)} — ${skill.description}`;
  }
  return `EG${skill.elementGroup} · #${skill.number} · ${skill.letter} (${skill.dv.toFixed(1)}) — ${skill.description}`;
}

function computeSlotStatuses(slots, evaluation, countingLimit) {
  const statuses = new Map();
  if (!evaluation) return statuses;

  const countingSet = new Set(evaluation.countingSkillIds);
  const nonDupDropReasonById = new Map();
  for (const dropped of evaluation.droppedSkills) {
    if (dropped.reason !== DROP_REASONS.DUPLICATE && !nonDupDropReasonById.has(dropped.skill.id)) {
      nonDupDropReasonById.set(dropped.skill.id, dropped.reason);
    }
  }

  const seenSkillIds = new Set();
  for (const slot of slots) {
    if (!slot.skillId) {
      statuses.set(slot.slotId, null);
      continue;
    }
    if (seenSkillIds.has(slot.skillId)) {
      statuses.set(slot.slotId, {
        label: 'Dropped: Duplicate',
        tone: 'danger',
      });
      continue;
    }
    seenSkillIds.add(slot.skillId);

    if (evaluation.dismountSkillId === slot.skillId) {
      statuses.set(slot.slotId, { label: 'Dismount', tone: 'dismount' });
    } else if (countingSet.has(slot.skillId)) {
      statuses.set(slot.slotId, { label: 'Counting', tone: 'success' });
    } else {
      const reason = nonDupDropReasonById.get(slot.skillId);
      if (reason === DROP_REASONS.EG_CAP) {
        statuses.set(slot.slotId, { label: 'Dropped: EG Cap', tone: 'warning' });
      } else if (reason === DROP_REASONS.OUTSIDE_TOP_N) {
        statuses.set(slot.slotId, {
          label: `Dropped: Outside Top ${countingLimit}`,
          tone: 'muted',
        });
      } else {
        statuses.set(slot.slotId, null);
      }
    }
  }

  return statuses;
}

/**
 * Interactive routine builder view controller.
 */
export function createBuilderView(elements, store) {
  const searchQueries = new Map();
  let showingMissingSkillBanner = false;

  function setStatusMessage(message, isError = false) {
    showingMissingSkillBanner = false;
    elements.statusBanner.textContent = message;
    elements.statusBanner.className = message
      ? `status-banner ${isError ? 'status-banner--error' : 'status-banner--info'}`
      : 'status-banner hidden';
  }

  function renderSkillOptionsIntoSelect(selectEl, skills, slot, isVault) {
    const query = searchQueries.get(slot.slotId) ?? '';
    const filtered = filterSkills(
      skills,
      slot.elementGroupFilter,
      query,
      slot.skillId,
      isVault
    );

    const placeholder = isVault ? '-- Select Vault --' : '-- Select Skill --';
    const optionsHtml = [`<option value="">${placeholder}</option>`];
    const hasSelected = Boolean(slot.skillId);
    const selectedExists = hasSelected && skills.some((s) => s.id === slot.skillId);
    if (hasSelected && !selectedExists) {
      optionsHtml.push(
        `<option value="${escapeHtml(slot.skillId)}" selected>[Removed in CoP] ${escapeHtml(
          slot.skillId
        )}</option>`
      );
    }
    for (const skill of filtered) {
      const selectedAttr = skill.id === slot.skillId ? ' selected' : '';
      optionsHtml.push(
        `<option value="${escapeHtml(skill.id)}"${selectedAttr}>${escapeHtml(
          formatSkillOptionLabel(skill, isVault)
        )}</option>`
      );
    }
    selectEl.innerHTML = optionsHtml.join('');
    selectEl.value = slot.skillId;
  }

  function renderSavedRoutines(state) {
    const listEl = elements.savedRoutinesSelect;
    const prevVal = listEl.value;
    const options = ['<option value="">-- Saved Routines --</option>'];
    for (const item of state.savedRoutines) {
      const label = `${item.name} (${item.apparatus.toUpperCase()} · ${item.level.toUpperCase()})`;
      options.push(
        `<option value="${escapeHtml(item.id)}">${escapeHtml(label)}</option>`
      );
    }
    listEl.innerHTML = options.join('');
    if (state.savedRoutines.some((r) => r.id === prevVal)) {
      listEl.value = prevVal;
    }
    const hasSelection = Boolean(listEl.value);
    elements.loadRoutineBtn.disabled = !hasSelection;
    elements.deleteRoutineBtn.disabled = !hasSelection;
  }

  function render(state) {
    const isVault = state.apparatus === 'vt';
    const rule = state.apparatusRule;
    const countingLimit = rule?.countingSkills ?? 8;

    elements.apparatusSelect.value = state.apparatus;
    elements.levelSelect.value = state.level;

    if (document.activeElement !== elements.routineNameInput) {
      elements.routineNameInput.value = state.routineName;
    }
    if (document.activeElement !== elements.cvBonusInput) {
      elements.cvBonusInput.value = String(state.cvBonus);
    }
    if (document.activeElement !== elements.neutralDeductionsInput) {
      elements.neutralDeductionsInput.value = String(state.neutralDeductions);
    }

    const stickEnabled = Boolean(rule?.stickBonus?.enabled);
    elements.stuckDismountInput.checked = state.stuckDismount;
    elements.stuckDismountInput.disabled = !stickEnabled;

    if (!stickEnabled) {
      elements.stickBonusNote.textContent = isVault
        ? 'Not applicable on Vault.'
        : `Excluded on ${state.apparatus.toUpperCase()} under ${rule?.rulesetName ?? state.level}.`;
      elements.stickBonusNote.classList.remove('hidden');
    } else {
      elements.stickBonusNote.textContent = 'Requires dismount DV ≥ 0.3 (C+).';
      elements.stickBonusNote.classList.remove('hidden');
    }

    elements.addSkillBtn.disabled = isVault;
    elements.slotCountSelect.disabled = isVault;
    if (!isVault && state.slots.length >= 1 && state.slots.length <= 15) {
      elements.slotCountSelect.value = String(state.slots.length);
    }

    elements.apparatusTitle.textContent =
      APPARATUS_LABELS[state.apparatus] ?? state.apparatus.toUpperCase();

    if (elements.catalogSourceBadge) {
      if (state.customCatalogMeta) {
        elements.catalogSourceBadge.textContent = `Custom: ${state.customCatalogMeta.sourceFilename}`;
        elements.catalogSourceBadge.className = 'catalog-badge catalog-badge--custom';
      } else {
        elements.catalogSourceBadge.textContent = 'Built-in 2025–2028';
        elements.catalogSourceBadge.className = 'catalog-badge';
      }
    }

    renderSavedRoutines(state);

    if (state.error) {
      setStatusMessage(state.error, true);
    } else if (state.missingSlotSkills?.length > 0) {
      const missingIds = state.missingSlotSkills.map((m) => m.skillId).join(', ');
      setStatusMessage(
        `Active routine references skill ID(s) removed in the active catalog: ${missingIds}. Please choose replacements.`,
        true
      );
      showingMissingSkillBanner = true;
    } else if (showingMissingSkillBanner) {
      setStatusMessage('');
    }

    if (state.loading && state.skills.length === 0) {
      elements.rowsContainer.innerHTML =
        '<p class="empty-state">Loading skills and ruleset...</p>';
      return;
    }

    const skillById = new Map(state.skills.map((s) => [s.id, s]));
    const missingSlotSet = new Set(
      (state.missingSlotSkills ?? []).map((m) => m.slotId)
    );
    const slotStatuses = computeSlotStatuses(
      state.slots,
      state.evaluation,
      countingLimit
    );

    const rowsFragment = document.createDocumentFragment();
    state.slots.forEach((slot, index) => {
      const isLast = index === state.slots.length - 1;
      const isDismountSlot = !isVault && isLast;
      const selectedSkill = slot.skillId ? skillById.get(slot.skillId) : null;
      const isMissingSkill = missingSlotSet.has(slot.slotId);
      const status = isMissingSkill
        ? { label: 'Removed in CoP', tone: 'danger' }
        : slotStatuses.get(slot.slotId);
      const query = searchQueries.get(slot.slotId) ?? '';

      const card = document.createElement('div');
      card.className = `slot-card${isDismountSlot ? ' slot-card--dismount' : ''}`;
      card.dataset.slotId = slot.slotId;

      const header = document.createElement('div');
      header.className = 'slot-card__header';

      const titleGroup = document.createElement('div');
      titleGroup.className = 'slot-card__title-group';

      const slotBadge = document.createElement('span');
      slotBadge.className = `slot-index${isDismountSlot ? ' slot-index--dismount' : ''}`;
      slotBadge.textContent = isVault
        ? 'VAULT'
        : isDismountSlot
          ? `Skill ${index + 1} · DISMOUNT`
          : `Skill ${index + 1}`;
      titleGroup.appendChild(slotBadge);

      if (selectedSkill) {
        const dvPill = document.createElement('span');
        dvPill.className = 'pill pill--dv';
        dvPill.textContent = isVault
          ? `SV ${selectedSkill.dv.toFixed(1)}`
          : `${selectedSkill.letter} (${selectedSkill.dv.toFixed(1)})`;
        titleGroup.appendChild(dvPill);
      }

      if (status) {
        const statusPill = document.createElement('span');
        statusPill.className = `pill pill--${status.tone}`;
        statusPill.textContent = status.label;
        titleGroup.appendChild(statusPill);
      }

      header.appendChild(titleGroup);

      if (!isVault) {
        const actions = document.createElement('div');
        actions.className = 'slot-card__actions no-print';

        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'btn btn--icon';
        upBtn.textContent = '↑';
        upBtn.title = 'Move up';
        upBtn.setAttribute('aria-label', `Move skill ${index + 1} up`);
        upBtn.disabled = index === 0;
        upBtn.addEventListener('click', () => store.moveSlot(slot.slotId, -1));

        const downBtn = document.createElement('button');
        downBtn.type = 'button';
        downBtn.className = 'btn btn--icon';
        downBtn.textContent = '↓';
        downBtn.title = 'Move down';
        downBtn.setAttribute('aria-label', `Move skill ${index + 1} down`);
        downBtn.disabled = isLast;
        downBtn.addEventListener('click', () => store.moveSlot(slot.slotId, 1));

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn btn--danger-ghost';
        removeBtn.textContent = 'Remove';
        removeBtn.setAttribute('aria-label', `Remove skill ${index + 1}`);
        removeBtn.addEventListener('click', () => {
          searchQueries.delete(slot.slotId);
          store.removeSlot(slot.slotId);
        });

        actions.append(upBtn, downBtn, removeBtn);
        header.appendChild(actions);
      }

      card.appendChild(header);

      const controls = document.createElement('div');
      controls.className = `slot-card__controls${isVault ? ' slot-card__controls--vault' : ''} no-print`;

      if (!isVault) {
        const egSelect = document.createElement('select');
        egSelect.className = 'eg-filter-select';
        egSelect.setAttribute('aria-label', `Element group filter for skill ${index + 1}`);
        egSelect.innerHTML = `
          <option value="all">All EGs</option>
          <option value="1">EG 1</option>
          <option value="2">EG 2</option>
          <option value="3">EG 3</option>
          <option value="4">EG 4</option>
        `;
        egSelect.value = slot.elementGroupFilter;
        egSelect.addEventListener('change', (e) => {
          store.updateSlot(slot.slotId, { elementGroupFilter: e.target.value });
        });
        controls.appendChild(egSelect);
      }

      const searchInput = document.createElement('input');
      searchInput.type = 'search';
      searchInput.className = 'skill-search-input';
      searchInput.placeholder = isVault
        ? 'Search vault (keyword, #, SV)...'
        : 'Filter (keyword, #, letter)...';
      searchInput.setAttribute('aria-label', `Filter skills for row ${index + 1}`);
      searchInput.value = query;

      const skillSelect = document.createElement('select');
      skillSelect.className = 'skill-select';
      skillSelect.setAttribute('aria-label', `Select skill for row ${index + 1}`);
      renderSkillOptionsIntoSelect(skillSelect, state.skills, slot, isVault);

      searchInput.addEventListener('input', (e) => {
        searchQueries.set(slot.slotId, e.target.value);
        renderSkillOptionsIntoSelect(skillSelect, state.skills, slot, isVault);
      });

      skillSelect.addEventListener('change', (e) => {
        store.updateSlot(slot.slotId, { skillId: e.target.value });
      });

      controls.append(searchInput, skillSelect);
      card.appendChild(controls);

      const printSummary = document.createElement('div');
      printSummary.className = 'print-only slot-print-line';
      printSummary.textContent = selectedSkill
        ? formatSkillOptionLabel(selectedSkill, isVault)
        : '(Empty slot)';
      card.appendChild(printSummary);

      rowsFragment.appendChild(card);
    });

    elements.rowsContainer.innerHTML = '';
    elements.rowsContainer.appendChild(rowsFragment);
  }

  function bindStaticEvents() {
    elements.apparatusSelect.addEventListener('change', (e) => {
      setStatusMessage('');
      store.setApparatus(e.target.value);
    });

    elements.levelSelect.addEventListener('change', (e) => {
      setStatusMessage('');
      store.setLevel(e.target.value);
    });

    elements.routineNameInput.addEventListener('input', (e) => {
      store.updateDraftFields({ routineName: e.target.value });
    });

    elements.cvBonusInput.addEventListener('input', (e) => {
      store.updateDraftFields({ cvBonus: e.target.value });
    });

    elements.neutralDeductionsInput.addEventListener('input', (e) => {
      store.updateDraftFields({ neutralDeductions: e.target.value });
    });

    elements.stuckDismountInput.addEventListener('change', (e) => {
      store.updateDraftFields({ stuckDismount: e.target.checked });
    });

    elements.addSkillBtn.addEventListener('click', () => {
      store.addSlot();
    });

    elements.slotCountSelect.addEventListener('change', (e) => {
      store.setSlotCount(e.target.value);
    });

    elements.clearRoutineBtn.addEventListener('click', () => {
      searchQueries.clear();
      store.clearRoutine();
      setStatusMessage('Cleared active apparatus routine.');
    });

    elements.saveRoutineBtn.addEventListener('click', () => {
      try {
        const saved = store.saveRoutine(elements.routineNameInput.value);
        setStatusMessage(`Saved "${saved.name}".`);
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : String(err), true);
      }
    });

    elements.savedRoutinesSelect.addEventListener('change', () => {
      const hasVal = Boolean(elements.savedRoutinesSelect.value);
      elements.loadRoutineBtn.disabled = !hasVal;
      elements.deleteRoutineBtn.disabled = !hasVal;
    });

    elements.loadRoutineBtn.addEventListener('click', async () => {
      const id = elements.savedRoutinesSelect.value;
      if (!id) return;
      searchQueries.clear();
      await store.loadSavedRoutine(id);
      setStatusMessage('Loaded saved routine.');
    });

    elements.deleteRoutineBtn.addEventListener('click', () => {
      const id = elements.savedRoutinesSelect.value;
      if (!id) return;
      store.deleteSavedRoutine(id);
      setStatusMessage('Deleted saved routine.');
    });

    elements.exportJsonBtn.addEventListener('click', () => {
      const json = store.exportRoutineJson();
      const state = store.getState();
      const slug = (state.routineName || state.apparatus)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug || 'routine'}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusMessage('Exported routine JSON.');
    });

    elements.importJsonBtn.addEventListener('click', () => {
      elements.importFileInput.value = '';
      elements.importFileInput.click();
    });

    elements.importFileInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        searchQueries.clear();
        await store.importRoutineJson(text);
        setStatusMessage(`Imported "${file.name}".`);
      } catch (err) {
        setStatusMessage(err instanceof Error ? err.message : String(err), true);
      }
    });
  }

  bindStaticEvents();

  return { render };
}
