export const STORAGE_KEY = 'ice_essay_drill_state_v1';

export function createDefaultState() {
  return {
    schemaVersion: 1,
    activeTab: 'exam',
    activeMajorId: 'm1',
    theme: 'light',
    answers: {},
    rubricChecks: {},
    bookmarks: [],
    derivationDone: [],
  };
}

export function migrateState(raw) {
  const base = createDefaultState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }

  const state = { ...base };
  if (typeof raw.activeTab === 'string' && ['exam', 'derivations', 'graphs', 'review'].includes(raw.activeTab)) {
    state.activeTab = raw.activeTab;
  }
  if (typeof raw.activeMajorId === 'string' && raw.activeMajorId.trim()) {
    state.activeMajorId = raw.activeMajorId.trim();
  }
  if (raw.theme === 'dark' || raw.theme === 'light') {
    state.theme = raw.theme;
  }
  if (raw.answers && typeof raw.answers === 'object' && !Array.isArray(raw.answers)) {
    for (const [k, v] of Object.entries(raw.answers)) {
      if (typeof v === 'string') state.answers[k] = v;
    }
  }
  if (raw.rubricChecks && typeof raw.rubricChecks === 'object' && !Array.isArray(raw.rubricChecks)) {
    for (const [k, v] of Object.entries(raw.rubricChecks)) {
      if (typeof v === 'boolean') state.rubricChecks[k] = v;
    }
  }
  if (Array.isArray(raw.bookmarks)) {
    state.bookmarks = Array.from(new Set(raw.bookmarks.filter((id) => typeof id === 'string' && id.trim())));
  }
  if (Array.isArray(raw.derivationDone)) {
    state.derivationDone = Array.from(new Set(raw.derivationDone.filter((id) => typeof id === 'string' && id.trim())));
  }
  return state;
}

export function loadState(storage = globalThis.localStorage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return createDefaultState();
    const rawText = storage.getItem(STORAGE_KEY);
    if (!rawText) return createDefaultState();
    return migrateState(JSON.parse(rawText));
  } catch {
    return createDefaultState();
  }
}

export function saveState(state, storage = globalThis.localStorage) {
  try {
    if (!storage || typeof storage.setItem !== 'function') return;
    storage.setItem(STORAGE_KEY, JSON.stringify(migrateState(state)));
  } catch {
    // ignore quota errors
  }
}
