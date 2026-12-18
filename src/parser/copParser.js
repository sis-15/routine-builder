const LETTER_VALUES = {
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

const COLUMNS = ['A', 'B', 'C', 'D', 'E', 'F'];

const ROMAN_TO_GROUP = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
};

const MULTI_SALTO_PATTERN = /\b(double|triple|dbl\.?)\s+salto\b/i;
const SALTO_VAULT_PATTERN =
  /salto|double|cuervo|tsukahara|yurchenko|kasamatsu|roche|dragulescu|melissanidis/i;

const APPARATUS_SECTION_PATTERNS = [
  { apparatus: 'fx', pattern: /\bfloor\s+exercise\b/i },
  { apparatus: 'ph', pattern: /\bpommel\s+horse\b/i },
  { apparatus: 'sr', pattern: /\bstill\s+rings\b/i },
  { apparatus: 'vt', pattern: /\bvault\b/i },
  { apparatus: 'pb', pattern: /\bparallel\s+bars\b/i },
  { apparatus: 'hb', pattern: /\bhorizontal\s+bar\b/i },
];

const EG_TITLE_APPARATUS_RULES = [
  { apparatus: 'fx', pattern: /non[\s-]*acrobatic|acrobatic\s+elements\s+(forward|backward)|single\s+salto\s+forward\s+and\s+backward/i },
  { apparatus: 'ph', pattern: /single\s+leg\s+swings|circle\s+and\s+flairs|travel\s+type\s+elements/i },
  { apparatus: 'sr', pattern: /kip\s+and\s+swing|strength\s+elements|swing\s+to\s+strength/i },
  { apparatus: 'vt', pattern: /single\s+salto\s+vaults|handspring\s+salto\s+vaults|handspring\s+sideways|round\s+off\s+entry/i },
  { apparatus: 'pb', pattern: /upper\s+arm\s+position|support\s+or\s+through\s+support|long\s+swings\s+in\s+hang/i },
  { apparatus: 'hb', pattern: /long\s+hang\s+swings|flight\s+elements|in\s+bar\s+and\s+adler/i },
];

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
 * Coalesce adjacent text runs on the same horizontal baseline (e.g. "40" + "2" + "." -> "402.").
 * Keeps distinct font sizes (like 14pt badges or 12pt vault values) separate from 6pt body text.
 */
function coalescePageItems(rawItems) {
  const cleaned = rawItems
    .filter((it) => typeof it?.str === 'string' && it.str.trim().length > 0)
    .map((it) => ({
      str: it.str,
      x: Number(it.x),
      y: Number(it.y),
      width: Number(it.width ?? 0),
      height: Number(it.height ?? 0),
      fontName: it.fontName ?? '',
    }))
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const lines = [];
  for (const item of cleaned) {
    const existingLine = lines.find((line) => Math.abs(line.y - item.y) <= 2.2);
    if (existingLine) {
      existingLine.items.push(item);
    } else {
      lines.push({ y: item.y, items: [item] });
    }
  }

  const result = [];
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    let current = null;

    for (const item of line.items) {
      if (!current) {
        current = { ...item };
        continue;
      }

      const gap = item.x - (current.x + current.width);
      const sameSize = Math.abs(item.height - current.height) <= 1.5;
      const prevTrim = current.str.trim();
      const nextTrim = item.str.trim();

      const nextStartsSkillNum = /^\d{1,3}\./.test(nextTrim);
      const prevIsDigitsOnly = /^\d+$/.test(prevTrim);
      const blockSkillNumMerge = nextStartsSkillNum && !prevIsDigitsOnly;

      const isNumericJoin = /^[\d.]+$/.test(prevTrim) && /^[\d.]+$/.test(nextTrim) && gap <= 0.65;
      const isEgHeaderJoin = /^EG\s*I*$/i.test(prevTrim) && /^[IV:]+$/i.test(nextTrim) && gap <= 0.65;
      const isHyphenOrFractionJoin =
        (prevTrim.endsWith('-') || nextTrim.startsWith('-') || nextTrim.startsWith('/')) &&
        gap <= 0.35;
      const isShortStemSplit =
        !prevTrim.includes(' ') &&
        prevTrim.length <= 4 &&
        !/[.)]$/.test(prevTrim) &&
        gap <= 0.15;

      const shouldMerge =
        sameSize &&
        !blockSkillNumMerge &&
        (isNumericJoin || isEgHeaderJoin || isHyphenOrFractionJoin || isShortStemSplit);

      if (shouldMerge) {
        current.str += item.str;
        current.width = Math.max(current.width, item.x + item.width - current.x);
      } else {
        result.push(current);
        current = { ...item };
      }
    }
    if (current) result.push(current);
  }

  return result;
}

function isNoiseItem(item) {
  const s = item.str.trim();
  if (!s) return true;
  if (/Men[’']s Artistic Gymnastics/i.test(s)) return true;
  if (/2025-2028\s+Code\s+of\s+Points/i.test(s)) return true;
  if (/^Prohibited\s+for\s+juniors?\.?$/i.test(s)) return true;
  return false;
}

function detectPageContext(items, pageHeight, currentApparatus) {
  const bodyItems = items.filter((it) => it.y >= 42 && !isNoiseItem(it));
  const topBandY = pageHeight * 0.82;
  const topItems = bodyItems.filter((it) => it.y >= topBandY);

  // Detect Value Headers (A = 0,1 ... F = 0,6)
  const valueHeaders = new Map();
  for (const it of topItems) {
    const text = it.str.trim();
    const match = text.match(/^([A-F])\s*=\s*0[,.]\d/);
    if (match && !valueHeaders.has(match[1])) {
      valueHeaders.set(match[1], it);
    }
  }

  // Detect EG Header (e.g. "EG IV: Dismounts")
  let egNumber = null;
  let egTitle = '';
  let egHeaderY = null;
  let attributionFontName = null;

  const egStartItem = topItems.find((it) =>
    /^EG\s*(IV|V|III|II|I)\s*:?/i.test(it.str.trim())
  );

  if (egStartItem) {
    attributionFontName = egStartItem.fontName;
    egHeaderY = egStartItem.y;
    const egLineItems = bodyItems
      .filter((it) => Math.abs(it.y - egStartItem.y) <= 3.5 && !/^([A-F])\s*=/.test(it.str.trim()))
      .sort((a, b) => a.x - b.x);
    const fullEgText = egLineItems.map((it) => it.str.trim()).join(' ').replace(/\s+/g, ' ');
    const egMatch = fullEgText.match(/^EG\s*(IV|V|III|II|I)\s*:?\s*(.*)$/i);
    if (egMatch) {
      egNumber = ROMAN_TO_GROUP[egMatch[1].toUpperCase()] ?? null;
      egTitle = egMatch[2].trim();
    }
  }

  // Check if page is Vault table
  const hasValueHeaderRow = valueHeaders.size >= 4;
  const hasVaultTitle = /vault|tsukahara|handspring\s+salto|round\s+off\s+entry/i.test(
    egTitle
  );
  const largeDecimals = bodyItems.filter(
    (it) => it.height >= 10 && /^\d\.\d$/.test(it.str.trim())
  );
  const threeDigitSkills = bodyItems.filter(
    (it) => it.height < 9 && /^\d{3}\./.test(it.str.trim())
  );

  const isVaultTable =
    !hasValueHeaderRow &&
    (hasVaultTitle || (largeDecimals.length >= 2 && threeDigitSkills.length >= 2));

  if (!hasValueHeaderRow && !isVaultTable) {
    // Check if section cover page hints next apparatus
    const fullText = bodyItems.map((it) => it.str.trim()).join(' ');
    let hintedApparatus = currentApparatus;
    for (const rule of APPARATUS_SECTION_PATTERNS) {
      if (rule.pattern.test(fullText) && bodyItems.length < 30) {
        hintedApparatus = rule.apparatus;
        break;
      }
    }
    return {
      isTablePage: false,
      apparatus: hintedApparatus,
      egNumber: null,
      egTitle: '',
      egHeaderY: null,
      attributionFontName: null,
      valueHeaders,
      isVaultTable: false,
      bodyItems,
    };
  }

  let detectedApparatus = isVaultTable ? 'vt' : null;
  if (!detectedApparatus && egTitle) {
    for (const rule of EG_TITLE_APPARATUS_RULES) {
      if (rule.pattern.test(egTitle)) {
        detectedApparatus = rule.apparatus;
        break;
      }
    }
  }
  if (!detectedApparatus) {
    detectedApparatus = currentApparatus;
  }

  // Fallback attributionFontName from large bold DV items on Vault
  if (!attributionFontName && largeDecimals.length > 0) {
    attributionFontName = largeDecimals[0].fontName;
  }

  return {
    isTablePage: true,
    apparatus: detectedApparatus,
    egNumber,
    egTitle,
    egHeaderY,
    attributionFontName,
    valueHeaders,
    isVaultTable,
    bodyItems,
  };
}

/**
 * Calibrate the 6 column bounds [minX, maxX) dynamically from page headers and skill anchors.
 */
function calibrateStandardColumns(ctx, pageWidth) {
  const headerXs = COLUMNS.map((letter, idx) => {
    const hdr = ctx.valueHeaders.get(letter);
    if (hdr) return hdr.x;
    // Interpolate if one header was missed
    return 70 + idx * 127;
  });

  // Expected left edge of each column relative to header center
  const approxStarts = headerXs.map((hx, idx) => (idx < 5 ? hx - 44 : hx - 8));

  const bodyAnchorItems = ctx.bodyItems.filter(
    (it) =>
      it.height < 9 &&
      (ctx.egHeaderY === null || it.y < ctx.egHeaderY - 4) &&
      /^\d{1,3}\s*\./.test(it.str.trim())
  );

  const colAnchors = [[], [], [], [], [], []];
  for (const it of bodyAnchorItems) {
    let bestCol = 0;
    let bestDist = Infinity;
    for (let c = 0; c < 6; c += 1) {
      const dist = Math.abs(it.x - approxStarts[c]);
      if (dist < bestDist) {
        bestDist = dist;
        bestCol = c;
      }
    }
    if (bestDist < 55) {
      colAnchors[bestCol].push(it.x);
    }
  }

  const colStarts = approxStarts.map((fallback, c) => {
    if (colAnchors[c].length === 0) return fallback;
    const sorted = [...colAnchors[c]].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const inCluster = sorted.filter((x) => Math.abs(x - median) <= 15);
    return inCluster.length > 0 ? Math.min(...inCluster) : median;
  });

  return colStarts.map((startX, c) => ({
    index: c,
    letter: COLUMNS[c],
    minX: c === 0 ? 0 : colStarts[c] - 4,
    maxX: c === 5 ? pageWidth + 10 : colStarts[c + 1] - 4,
  }));
}

function clusterPositions(values, tolerance = 8) {
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const clusters = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i += 1) {
    const lastCluster = clusters[clusters.length - 1];
    if (sorted[i] - lastCluster[lastCluster.length - 1] <= tolerance) {
      lastCluster.push(sorted[i]);
    } else {
      clusters.push([sorted[i]]);
    }
  }
  return clusters.map((c) => c.reduce((sum, v) => sum + v, 0) / c.length);
}

function isSkillNumberToken(item) {
  return item.height < 9 && /^\d{1,3}\s*\./.test(item.str.trim());
}

function isAttributionItem(item, attributionFontName) {
  if (!attributionFontName || item.fontName !== attributionFontName) return false;
  if (item.height >= 9) return false;
  // Never drop a skill-number starter that happens to share bold/italic font
  if (isSkillNumberToken(item)) return false;
  return true;
}

function joinCellLines(items) {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of sorted) {
    const line = lines.find((l) => Math.abs(l.y - it.y) <= 2.5);
    if (line) {
      line.items.push(it);
    } else {
      lines.push({ y: it.y, items: [it] });
    }
  }
  return lines
    .map((line) =>
      line.items
        .sort((a, b) => a.x - b.x)
        .map((it) => it.str.trim())
        .join(' ')
    )
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseStandardPage(ctx, page, warnings) {
  const cols = calibrateStandardColumns(ctx, page.pageWidth);
  const minHeaderY = ctx.egHeaderY !== null ? ctx.egHeaderY - 4 : page.pageHeight * 0.85;

  const contentItems = ctx.bodyItems.filter(
    (it) =>
      it.y < minHeaderY &&
      !/^([A-F])\s*=\s*0[,.]\d/.test(it.str.trim()) &&
      !/^I\s*=\s*0[,.]9/.test(it.str.trim())
  );

  // Locate row bands from numbered skill anchors across all 6 columns
  const skillAnchors = contentItems.filter((it) => isSkillNumberToken(it));
  const rowTops = clusterPositions(
    skillAnchors.map((a) => a.y),
    7
  ).sort((a, b) => b - a);

  const skills = [];

  for (let r = 0; r < rowTops.length; r += 1) {
    const rowTop = rowTops[r] + 4;
    const rowBottom = r + 1 < rowTops.length ? rowTops[r + 1] + 4 : 40;

    for (const col of cols) {
      const cellItems = contentItems.filter(
        (it) =>
          it.x >= col.minX &&
          it.x < col.maxX &&
          it.y <= rowTop &&
          it.y > rowBottom
      );

      if (cellItems.length === 0) continue;

      let anchor = cellItems
        .filter((it) => isSkillNumberToken(it))
        .sort((a, b) => b.y - a.y || a.x - b.x)[0];

      let skillNumber = null;
      if (anchor) {
        const numMatch = anchor.str.trim().match(/^(\d{1,3})\s*\./);
        if (numMatch) skillNumber = Number(numMatch[1]);
      } else {
        // Fallback for PDF typos missing the period after the skill number (e.g. "4 Any travel...")
        const topLineCandidates = cellItems
          .filter((it) => Math.abs(it.y - rowTops[r]) <= 3.5 && it.height < 9)
          .sort((a, b) => a.x - b.x);
        if (topLineCandidates.length >= 2) {
          const first = topLineCandidates[0].str.trim();
          const second = topLineCandidates[1].str.trim();
          if (/^\d{1,3}$/.test(first) && /^[A-Z]/.test(second)) {
            skillNumber = Number(first);
            anchor = topLineCandidates[0];
          }
        }
      }

      if (skillNumber === null) continue;

      // Determine letter value (F+ column checks for large G/H/I/J badge)
      let letter = col.letter;
      if (col.index === 5) {
        const badge = cellItems.find(
          (it) => it.height >= 11.5 && /^[FGHIJ]$/.test(it.str.trim())
        );
        if (badge) {
          letter = badge.str.trim();
        }
      }

      const descItems = cellItems.filter(
        (it) =>
          !(it.height >= 11.5 && /^[FGHIJ]$/.test(it.str.trim())) &&
          !isAttributionItem(it, ctx.attributionFontName) &&
          !(Math.abs(it.y - anchor.y) <= 2.5 && it.x < anchor.x - 2)
      );

      let fullText = joinCellLines(descItems);
      // Strip leading "<num>." (including space before dot or missing dot fallback)
      fullText = fullText
        .replace(new RegExp(`^${skillNumber}\\s*\\.*\\s*`), '')
        .trim();

      if (!fullText || !/[a-zA-Z]{2,}/.test(fullText)) {
        // Empty numbered grid slot or punctuation/diagram marker only
        continue;
      }

      if (/\b\d{1,3}\.\s+[A-Z]/.test(fullText)) {
        warnings.push(
          `Page ${page.pageNumber} (${ctx.apparatus} EG${ctx.egNumber} #${skillNumber}): Possible merged skill number in description: "${fullText}"`
        );
      }

      skills.push({
        apparatus: ctx.apparatus,
        elementGroup: ctx.egNumber,
        number: skillNumber,
        description: fullText,
        letter,
        dv: LETTER_VALUES[letter] ?? null,
      });
    }
  }

  return skills;
}

function parseVaultPage(ctx, page, warnings) {
  const minHeaderY = ctx.egHeaderY !== null ? ctx.egHeaderY - 4 : page.pageHeight * 0.85;
  const contentItems = ctx.bodyItems.filter((it) => it.y < minHeaderY);

  const skillAnchors = contentItems.filter(
    (it) => it.height < 9 && /^\d{3}\./.test(it.str.trim())
  );
  const dvItems = contentItems.filter(
    (it) => it.height >= 10 && /^\d\.\d$/.test(it.str.trim())
  );

  // Calibrate up to 6 columns from both skill anchors and DV x-positions
  const colStarts = clusterPositions(
    [...skillAnchors.map((a) => a.x), ...dvItems.map((d) => d.x)],
    35
  ).sort((a, b) => a - b);

  if (colStarts.length === 0) return [];

  const cols = colStarts.map((startX, idx) => ({
    index: idx,
    minX: idx === 0 ? 0 : startX - 4,
    maxX: idx === colStarts.length - 1 ? page.pageWidth + 10 : colStarts[idx + 1] - 4,
  }));

  const rowTops = clusterPositions(
    skillAnchors.map((a) => a.y),
    8
  ).sort((a, b) => b - a);

  const skills = [];

  for (let r = 0; r < rowTops.length; r += 1) {
    const rowTop = rowTops[r] + 4;
    const rowBottom = r + 1 < rowTops.length ? rowTops[r + 1] + 4 : 40;

    for (const col of cols) {
      const cellItems = contentItems.filter(
        (it) =>
          it.x >= col.minX &&
          it.x < col.maxX &&
          it.y <= rowTop &&
          it.y > rowBottom
      );
      if (cellItems.length === 0) continue;

      const anchor = cellItems
        .filter((it) => it.height < 9 && /^\d{3}\./.test(it.str.trim()))
        .sort((a, b) => b.y - a.y || a.x - b.x)[0];

      if (!anchor) continue;

      const numMatch = anchor.str.trim().match(/^(\d{3})\./);
      if (!numMatch) continue;
      const skillNumber = Number(numMatch[1]);

      const dvItem = cellItems.find(
        (it) => it.height >= 10 && /^\d\.\d$/.test(it.str.trim())
      );

      const descItems = cellItems.filter(
        (it) =>
          it !== dvItem &&
          it.height < 9.5 &&
          !isAttributionItem(it, ctx.attributionFontName) &&
          !(Math.abs(it.y - anchor.y) <= 2.5 && it.x < anchor.x - 2)
      );

      let fullText = joinCellLines(descItems);
      fullText = fullText.replace(new RegExp(`^${skillNumber}\\.+\\s*`), '').trim();

      if (!fullText || !/[a-zA-Z]{2,}/.test(fullText)) {
        continue;
      }

      if (!dvItem) {
        warnings.push(
          `Page ${page.pageNumber} (vt #${skillNumber}): Missing numeric DV for "${fullText}".`
        );
        continue;
      }

      const dv = Number.parseFloat(dvItem.str.trim());
      if (!Number.isFinite(dv)) {
        warnings.push(
          `Page ${page.pageNumber} (vt #${skillNumber}): Unparseable DV "${dvItem.str}".`
        );
        continue;
      }

      skills.push({
        apparatus: 'vt',
        elementGroup: null,
        number: skillNumber,
        description: fullText,
        letter: null,
        dv,
      });
    }
  }

  return skills;
}

/**
 * Parse extracted PDF pages from a FIG Men's Artistic Gymnastics Code of Points
 * into normalized skill libraries. Pure function (zero DOM or fs dependencies).
 *
 * @param {Array<{ pageNumber: number, pageWidth: number, pageHeight: number, items: Array<object> }>} pages
 * @param {object} [overrides={}] - Optional overrides keyed by normalized skill ID
 * @returns {{ skillsByApparatus: Record<string, Array<object>>, warnings: string[], stats: object }}
 */
export function parseCodeOfPointsPages(pages, overrides = {}) {
  const skillsByApparatus = {
    fx: [],
    ph: [],
    sr: [],
    vt: [],
    pb: [],
    hb: [],
  };
  const warnings = [];
  const stats = {
    totalPages: pages.length,
    parsedPages: 0,
    skippedPages: 0,
    overridesApplied: 0,
    countsByApparatus: { fx: 0, ph: 0, sr: 0, vt: 0, pb: 0, hb: 0 },
  };

  let currentApparatus = null;
  const rawCollected = [];

  for (const page of pages) {
    const coalesced = coalescePageItems(page.items ?? []);
    const ctx = detectPageContext(
      coalesced,
      page.pageHeight || 595,
      currentApparatus
    );

    if (!ctx.isTablePage || !ctx.apparatus) {
      stats.skippedPages += 1;
      currentApparatus = ctx.apparatus ?? currentApparatus;
      continue;
    }

    currentApparatus = ctx.apparatus;
    stats.parsedPages += 1;

    const pageSkills = ctx.isVaultTable
      ? parseVaultPage(ctx, page, warnings)
      : parseStandardPage(ctx, page, warnings);

    for (const s of pageSkills) {
      rawCollected.push({ ...s, pageNumber: page.pageNumber });
    }
  }

  // Assign deterministic IDs, disambiguate duplicates, tag, and apply overrides
  const seenBaseIds = new Map();
  const overrideMap =
    overrides && typeof overrides.skills === 'object' ? overrides.skills : overrides ?? {};

  for (const raw of rawCollected) {
    const baseId =
      raw.apparatus === 'vt'
        ? `vt-${raw.number}`
        : `${raw.apparatus}-${raw.elementGroup}-${raw.number}`;

    const count = (seenBaseIds.get(baseId) ?? 0) + 1;
    seenBaseIds.set(baseId, count);

    let id = baseId;
    if (count > 1) {
      id = `${baseId}-${count}`;
      warnings.push(
        `Page ${raw.pageNumber}: Duplicate skill ID "${baseId}" disambiguated to "${id}" (${raw.description}).`
      );
    }

    let skill = {
      id,
      apparatus: raw.apparatus,
      number: raw.number,
      description: raw.description,
      letter: raw.letter,
      dv: raw.dv,
      elementGroup: raw.elementGroup,
      tags: extractTags(raw.apparatus, raw.description),
    };

    const patch = overrideMap[id];
    if (patch && typeof patch === 'object') {
      skill = {
        ...skill,
        ...patch,
        id,
      };
      if (patch.letter && patch.dv === undefined && LETTER_VALUES[patch.letter]) {
        skill.dv = LETTER_VALUES[patch.letter];
      }
      if (patch.description && patch.tags === undefined) {
        skill.tags = extractTags(skill.apparatus, skill.description);
      }
      stats.overridesApplied += 1;
    }

    if (typeof skill.dv !== 'number' || !Number.isFinite(skill.dv)) {
      warnings.push(`Skill "${skill.id}" has invalid numeric dv "${skill.dv}".`);
    }

    skillsByApparatus[skill.apparatus].push(skill);
    stats.countsByApparatus[skill.apparatus] += 1;
  }

  return { skillsByApparatus, warnings, stats };
}
