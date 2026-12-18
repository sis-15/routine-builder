import { APPARATUSES } from '../engine/constants.js';

/**
 * Diff two skill catalogs keyed by apparatus ({ fx, ph, sr, vt, pb, hb }).
 * Pure function with zero DOM or Node dependencies.
 *
 * @param {Record<string, Array<object>>} currentByApparatus
 * @param {Record<string, Array<object>>} parsedByApparatus
 */
export function diffSkillCatalogs(currentByApparatus = {}, parsedByApparatus = {}) {
  const byApparatus = {};
  const added = [];
  const removed = [];
  const dvChanged = [];
  const descriptionChanged = [];

  const totals = {
    current: 0,
    parsed: 0,
    added: 0,
    removed: 0,
    dvChanged: 0,
    descriptionChanged: 0,
  };

  for (const apparatus of APPARATUSES) {
    const currentList = Array.isArray(currentByApparatus[apparatus])
      ? currentByApparatus[apparatus]
      : [];
    const parsedList = Array.isArray(parsedByApparatus[apparatus])
      ? parsedByApparatus[apparatus]
      : [];

    const currentMap = new Map(currentList.map((s) => [s.id, s]));
    const parsedMap = new Map(parsedList.map((s) => [s.id, s]));

    const appAdded = [];
    const appRemoved = [];
    const appDvChanged = [];
    const appDescChanged = [];

    for (const [id, parsed] of parsedMap) {
      const current = currentMap.get(id);
      if (!current) {
        const entry = { apparatus, skill: parsed };
        appAdded.push(entry);
        added.push(entry);
        continue;
      }

      if (
        parsed.dv !== current.dv ||
        parsed.letter !== current.letter ||
        parsed.elementGroup !== current.elementGroup
      ) {
        const entry = {
          apparatus,
          id,
          description: parsed.description,
          fromDv: current.dv,
          toDv: parsed.dv,
          fromLetter: current.letter,
          toLetter: parsed.letter,
          fromEg: current.elementGroup,
          toEg: parsed.elementGroup,
        };
        appDvChanged.push(entry);
        dvChanged.push(entry);
      }

      if (String(parsed.description ?? '').trim() !== String(current.description ?? '').trim()) {
        const entry = {
          apparatus,
          id,
          fromDescription: current.description,
          toDescription: parsed.description,
        };
        appDescChanged.push(entry);
        descriptionChanged.push(entry);
      }
    }

    for (const [id, current] of currentMap) {
      if (!parsedMap.has(id)) {
        const entry = { apparatus, skill: current };
        appRemoved.push(entry);
        removed.push(entry);
      }
    }

    const counts = {
      current: currentList.length,
      parsed: parsedList.length,
      added: appAdded.length,
      removed: appRemoved.length,
      dvChanged: appDvChanged.length,
      descriptionChanged: appDescChanged.length,
    };

    byApparatus[apparatus] = {
      added: appAdded,
      removed: appRemoved,
      dvChanged: appDvChanged,
      descriptionChanged: appDescChanged,
      counts,
    };

    totals.current += counts.current;
    totals.parsed += counts.parsed;
    totals.added += counts.added;
    totals.removed += counts.removed;
    totals.dvChanged += counts.dvChanged;
    totals.descriptionChanged += counts.descriptionChanged;
  }

  return {
    byApparatus,
    totals,
    added,
    removed,
    dvChanged,
    descriptionChanged,
  };
}
