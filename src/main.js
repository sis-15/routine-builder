import { createStore } from './state/store.js';
import { createBuilderView } from './ui/builderView.js';
import { createScorecardView } from './ui/scorecardView.js';

function bootstrap() {
  const store = createStore();

  const builderView = createBuilderView(
    {
      apparatusSelect: document.getElementById('apparatus-select'),
      levelSelect: document.getElementById('level-select'),
      routineNameInput: document.getElementById('routine-name'),
      apparatusTitle: document.getElementById('apparatus-title'),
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

  store.subscribe((state) => {
    builderView.render(state);
    scorecardView.render(state);
  });

  store.init();
}

bootstrap();
