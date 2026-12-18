import { createStore } from './state/store.js';
import { createBuilderView } from './ui/builderView.js';
import { createCopImportModal } from './ui/copImportModal.js';
import { createScorecardView } from './ui/scorecardView.js';

function bootstrap() {
  const store = createStore();

  const builderView = createBuilderView(
    {
      apparatusSelect: document.getElementById('apparatus-select'),
      levelSelect: document.getElementById('level-select'),
      routineNameInput: document.getElementById('routine-name'),
      apparatusTitle: document.getElementById('apparatus-title'),
      catalogSourceBadge: document.getElementById('catalog-source-badge'),
      slotCountSelect: document.getElementById('slot-count-select'),
      addSkillBtn: document.getElementById('add-skill-btn'),
      clearRoutineBtn: document.getElementById('clear-routine-btn'),
      rowsContainer: document.getElementById('routine-rows'),
      cvBonusInput: document.getElementById('cv-bonus'),
      neutralDeductionsInput: document.getElementById('neutral-deductions'),
      stuckDismountInput: document.getElementById('stuck-dismount'),
      stickBonusNote: document.getElementById('stick-bonus-note'),
      saveRoutineBtn: document.getElementById('save-routine-btn'),
      savedRoutinesSelect: document.getElementById('saved-routines-select'),
      loadRoutineBtn: document.getElementById('load-routine-btn'),
      deleteRoutineBtn: document.getElementById('delete-routine-btn'),
      exportJsonBtn: document.getElementById('export-json-btn'),
      importJsonBtn: document.getElementById('import-json-btn'),
      importFileInput: document.getElementById('import-file-input'),
      statusBanner: document.getElementById('status-banner'),
    },
    store
  );

  const scorecardView = createScorecardView({
    metaSubtitle: document.getElementById('scorecard-subtitle'),
    body: document.getElementById('scorecard-body'),
    totalSv: document.getElementById('total-start-value'),
    printBtn: document.getElementById('print-routine-btn'),
  });

  const copImportModal = createCopImportModal(
    {
      modal: document.getElementById('cop-modal'),
      openBtn: document.getElementById('open-cop-modal-btn'),
      closeBtn: document.getElementById('cop-modal-close-btn'),
      dropzone: document.getElementById('cop-dropzone'),
      browseBtn: document.getElementById('cop-browse-btn'),
      fileInput: document.getElementById('cop-pdf-input'),
      progressWrap: document.getElementById('cop-progress-wrap'),
      progressLabel: document.getElementById('cop-progress-label'),
      progressBar: document.getElementById('cop-progress-bar'),
      errorBox: document.getElementById('cop-error-box'),
      reviewPanel: document.getElementById('cop-review-panel'),
      applyBtn: document.getElementById('cop-apply-btn'),
      downloadZipBtn: document.getElementById('cop-download-zip-btn'),
      resetBtn: document.getElementById('cop-reset-btn'),
    },
    store
  );

  store.subscribe((state) => {
    builderView.render(state);
    scorecardView.render(state);
    copImportModal.render(state);
  });

  store.init();
}

bootstrap();
