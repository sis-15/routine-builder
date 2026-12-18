import { APPARATUSES } from '../engine/constants.js';
import { extractPdfPagesFromFile } from '../parser/browserPdfExtractor.js';
import { parseCodeOfPointsPages } from '../parser/copParser.js';
import { diffSkillCatalogs } from '../parser/diff.js';
import { buildSkillsZipBlob } from '../parser/zipExport.js';

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function fetchOverridesSafe() {
  try {
    const res = await fetch('./data/skills/overrides.json');
    if (!res.ok) return {};
    return await res.json();
  } catch {
    return {};
  }
}

/**
 * Modal controller for drag-and-drop FIG Code of Points PDF updates.
 */
export function createCopImportModal(elements, store) {
  let latestParse = null; // { filename, parsed, diff }
  let isBusy = false;

  function setError(message) {
    if (!message) {
      elements.errorBox.textContent = '';
      elements.errorBox.classList.add('hidden');
      return;
    }
    elements.errorBox.textContent = message;
    elements.errorBox.classList.remove('hidden');
  }

  function setProgress(visible, label = '', value = 0, max = 1) {
    if (!visible) {
      elements.progressWrap.classList.add('hidden');
      return;
    }
    elements.progressWrap.classList.remove('hidden');
    elements.progressLabel.textContent = label;
    elements.progressBar.max = max;
    elements.progressBar.value = value;
  }

  function renderResetVisibility(state) {
    if (state.customCatalogMeta) {
      elements.resetBtn.classList.remove('hidden');
    } else {
      elements.resetBtn.classList.add('hidden');
    }
  }

  function renderDiffReview() {
    if (!latestParse) {
      elements.reviewPanel.classList.add('hidden');
      elements.reviewPanel.innerHTML = '';
      elements.applyBtn.disabled = true;
      elements.downloadZipBtn.disabled = true;
      return;
    }

    const { filename, parsed, diff } = latestParse;
    const { totals, byApparatus } = diff;
    const warningCount = parsed.warnings.length;

    const appRowsHtml = APPARATUSES.map((app) => {
      const appDiff = byApparatus[app];
      const c = appDiff.counts;
      return `
        <div class="cop-diff-row">
          <strong>${app.toUpperCase()}</strong>
          <div class="cop-diff-badges">
            <span class="pill pill--muted">${c.parsed} skills</span>
            ${c.added > 0 ? `<span class="pill pill--success">+${c.added} Added</span>` : ''}
            ${c.removed > 0 ? `<span class="pill pill--danger">-${c.removed} Removed</span>` : ''}
            ${c.dvChanged > 0 ? `<span class="pill pill--warning">~${c.dvChanged} DV</span>` : ''}
            ${
              c.added === 0 && c.removed === 0 && c.dvChanged === 0
                ? '<span class="pill pill--dv">No ID/DV changes</span>'
                : ''
            }
          </div>
        </div>
      `;
    }).join('');

    const detailItems = [
      ...diff.added.map(
        (item) =>
          `<li class="diff-item diff-item--added">+ [${item.apparatus.toUpperCase()}] <strong>${escapeHtml(
            item.skill.id
          )}</strong> (${item.skill.letter ?? item.skill.dv}): ${escapeHtml(
            item.skill.description
          )}</li>`
      ),
      ...diff.removed.map(
        (item) =>
          `<li class="diff-item diff-item--removed">- [${item.apparatus.toUpperCase()}] <strong>${escapeHtml(
            item.skill.id
          )}</strong> (${item.skill.letter ?? item.skill.dv}): ${escapeHtml(
            item.skill.description
          )}</li>`
      ),
      ...diff.dvChanged.map(
        (item) =>
          `<li class="diff-item diff-item--changed">~ [${item.apparatus.toUpperCase()}] <strong>${escapeHtml(
            item.id
          )}</strong>: ${item.fromLetter ?? ''}(${item.fromDv}) → ${
            item.toLetter ?? ''
          }(${item.toDv}) — ${escapeHtml(item.description)}</li>`
      ),
    ];

    const warningsHtml =
      warningCount === 0
        ? ''
        : `<details class="cop-details" open>
            <summary>Parser Warnings (${warningCount})</summary>
            <ul class="cop-detail-list">
              ${parsed.warnings
                .map((w) => `<li class="diff-item diff-item--warning">${escapeHtml(w)}</li>`)
                .join('')}
            </ul>
          </details>`;

    const detailsHtml =
      detailItems.length === 0
        ? '<p class="muted-text">No skill additions, removals, or DV changes detected compared to active catalog.</p>'
        : `<details class="cop-details">
            <summary>Inspect Changes (${detailItems.length} ID/DV items, ${totals.descriptionChanged} description diffs)</summary>
            <ul class="cop-detail-list">${detailItems.join('')}</ul>
          </details>`;

    elements.reviewPanel.innerHTML = `
      <div class="cop-review-summary">
        <div>
          <strong>${escapeHtml(filename)}</strong>
          <p class="muted-text">
            Parsed ${parsed.stats.parsedPages} table pages (skipped ${parsed.stats.skippedPages} non-table pages) · Total ${totals.parsed} skills
          </p>
        </div>
        <div class="cop-diff-badges">
          <span class="pill pill--success">+${totals.added} Added</span>
          <span class="pill pill--danger">-${totals.removed} Removed</span>
          <span class="pill pill--warning">~${totals.dvChanged} DV Changed</span>
          <span class="pill ${warningCount > 0 ? 'pill--warning' : 'pill--muted'}">${warningCount} Warnings</span>
        </div>
      </div>
      <div class="cop-diff-table">${appRowsHtml}</div>
      ${warningsHtml}
      ${detailsHtml}
    `;

    elements.reviewPanel.classList.remove('hidden');
    elements.applyBtn.disabled = totals.parsed === 0;
    elements.downloadZipBtn.disabled = totals.parsed === 0;
  }

  async function processPdfFile(file) {
    if (!file || isBusy) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setError('Please select a valid .pdf file.');
      return;
    }

    isBusy = true;
    setError('');
    latestParse = null;
    renderDiffReview();
    setProgress(true, 'Loading PDF engine...', 0, 1);

    try {
      const [pages, overrides, currentCatalog] = await Promise.all([
        extractPdfPagesFromFile(file, ({ pageNumber, totalPages }) => {
          setProgress(
            true,
            `Scanning page ${pageNumber} of ${totalPages}...`,
            pageNumber,
            totalPages
          );
        }),
        fetchOverridesSafe(),
        store.getFullCatalog(),
      ]);

      setProgress(true, 'Parsing Code of Points tables...', pages.length, pages.length);
      const parsed = parseCodeOfPointsPages(pages, overrides);
      const diff = diffSkillCatalogs(currentCatalog, parsed.skillsByApparatus);

      if (diff.totals.parsed === 0) {
        setError(
          'No MAG Code of Points element tables were detected in this PDF. Make sure it is a FIG MAG CoP PDF with standard landscape tables.'
        );
      }

      latestParse = { filename: file.name, parsed, diff };
      setProgress(false);
      renderDiffReview();
    } catch (err) {
      setProgress(false);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      isBusy = false;
    }
  }

  function open() {
    setError('');
    renderResetVisibility(store.getState());
    elements.modal.classList.remove('hidden');
  }

  function close() {
    if (isBusy) return;
    elements.modal.classList.add('hidden');
  }

  function bindEvents() {
    elements.openBtn.addEventListener('click', open);
    elements.closeBtn.addEventListener('click', close);

    elements.modal.addEventListener('click', (e) => {
      if (e.target === elements.modal) close();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !elements.modal.classList.contains('hidden')) {
        close();
      }
    });

    elements.browseBtn.addEventListener('click', () => {
      elements.fileInput.value = '';
      elements.fileInput.click();
    });

    elements.fileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) processPdfFile(file);
    });

    elements.dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      elements.dropzone.classList.add('cop-dropzone--active');
    });

    elements.dropzone.addEventListener('dragleave', () => {
      elements.dropzone.classList.remove('cop-dropzone--active');
    });

    elements.dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      elements.dropzone.classList.remove('cop-dropzone--active');
      const file = e.dataTransfer?.files?.[0];
      if (file) processPdfFile(file);
    });

    elements.applyBtn.addEventListener('click', () => {
      if (!latestParse) return;
      const summary = store.applyCustomCatalog(
        latestParse.parsed.skillsByApparatus,
        { sourceFilename: latestParse.filename }
      );
      renderResetVisibility(store.getState());
      const removedTotal =
        summary.removedInActiveDraft.length + summary.removedInSavedRoutines.length;
      if (removedTotal > 0) {
        setError(
          `Applied "${latestParse.filename}". Note: ${summary.removedInActiveDraft.length} active slot(s) and ${summary.removedInSavedRoutines.length} saved routine slot(s) reference removed skill IDs.`
        );
      } else {
        close();
      }
    });

    elements.downloadZipBtn.addEventListener('click', () => {
      if (!latestParse) return;
      const blob = buildSkillsZipBlob(latestParse.parsed.skillsByApparatus);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'cop-skills.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });

    elements.resetBtn.addEventListener('click', async () => {
      await store.resetCustomCatalog();
      latestParse = null;
      renderDiffReview();
      renderResetVisibility(store.getState());
      close();
    });
  }

  bindEvents();

  return {
    render: renderResetVisibility,
  };
}
