export const STORAGE_KEY = 'ice_essay_drill_state_v1';

export function createDefaultState() {
  return {
    schemaVersion: 1,
    activeTab: 'exam',
    activeMajorId: 'm1',
    activeSubId: '',
    graphPinned: true,
    studyStep: 1,
    splitView: true,
    theme: 'light',
    penOnly: false,
    inputModes: {},
    answers: {},
    drawings: {},
    rubricChecks: {},
    reviewMeta: {},
    bookmarks: [],
    derivationDone: [],
  };
}

function sanitizeDrawing(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const height = Number.isFinite(raw.height) ? Math.max(220, Math.min(1600, Math.round(raw.height))) : 340;
  const normalized = Boolean(raw.normalized);
  const strokes = [];
  if (Array.isArray(raw.strokes)) {
    for (const s of raw.strokes) {
      if (!s || typeof s !== 'object' || !Array.isArray(s.points) || s.points.length === 0) continue;
      const points = [];
      for (const pt of s.points) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const x = Number(pt[0]);
        const y = Number(pt[1]);
        const p = pt.length >= 3 && Number.isFinite(Number(pt[2])) ? Number(pt[2]) : 0.5;
        if (Number.isFinite(x) && Number.isFinite(y)) {
          if (normalized) {
            const cx = Math.max(0, Math.min(1, x));
            const cy = Math.max(0, Math.min(1, y));
            points.push([Math.round(cx * 10000) / 10000, Math.round(cy * 10000) / 10000, Math.round(p * 100) / 100]);
          } else {
            points.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(p * 100) / 100]);
          }
        }
      }
      if (points.length === 0) continue;
      strokes.push({
        color: typeof s.color === 'string' && s.color ? s.color : '#0f172a',
        width: Number.isFinite(Number(s.width)) ? Math.max(1, Math.min(40, Number(s.width))) : 2.2,
        eraser: Boolean(s.eraser),
        points,
      });
    }
  }
  return normalized ? { height, normalized: true, strokes } : { height, strokes };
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
  if (typeof raw.activeSubId === 'string' && raw.activeSubId.trim()) {
    state.activeSubId = raw.activeSubId.trim();
  }
  if (typeof raw.graphPinned === 'boolean') {
    state.graphPinned = raw.graphPinned;
  }
  if (raw.studyStep === 1 || raw.studyStep === 2 || raw.studyStep === 3) {
    state.studyStep = raw.studyStep;
  }
  if (typeof raw.splitView === 'boolean') {
    state.splitView = raw.splitView;
  }
  if (raw.theme === 'dark' || raw.theme === 'light') {
    state.theme = raw.theme;
  }
  if (typeof raw.penOnly === 'boolean') {
    state.penOnly = raw.penOnly;
  }
  if (raw.inputModes && typeof raw.inputModes === 'object' && !Array.isArray(raw.inputModes)) {
    for (const [k, v] of Object.entries(raw.inputModes)) {
      if (v === 'pen' || v === 'text') state.inputModes[k] = v;
    }
  }
  if (raw.answers && typeof raw.answers === 'object' && !Array.isArray(raw.answers)) {
    for (const [k, v] of Object.entries(raw.answers)) {
      if (typeof v === 'string') state.answers[k] = v;
    }
  }
  if (raw.drawings && typeof raw.drawings === 'object' && !Array.isArray(raw.drawings)) {
    for (const [k, v] of Object.entries(raw.drawings)) {
      const clean = sanitizeDrawing(v);
      if (clean && (clean.strokes.length > 0 || (!clean.normalized && clean.height !== 340))) {
        state.drawings[k] = clean;
      }
    }
  }
  if (raw.rubricChecks && typeof raw.rubricChecks === 'object' && !Array.isArray(raw.rubricChecks)) {
    for (const [k, v] of Object.entries(raw.rubricChecks)) {
      if (typeof v === 'boolean') state.rubricChecks[k] = v;
    }
  }
  if (raw.reviewMeta && typeof raw.reviewMeta === 'object' && !Array.isArray(raw.reviewMeta)) {
    for (const [k, v] of Object.entries(raw.reviewMeta)) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      state.reviewMeta[k] = {
        lastGradedAt: Number.isFinite(v.lastGradedAt) ? Math.max(0, Math.round(v.lastGradedAt)) : 0,
        passCount: Number.isFinite(v.passCount) ? Math.max(0, Math.round(v.passCount)) : 0,
        mastery: ['new', 'weak', 'review', 'mastered'].includes(v.mastery) ? v.mastery : 'new',
      };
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
    if (!storage || typeof storage.setItem !== 'function') {
      return { ok: false, quotaExceeded: false };
    }
    storage.setItem(STORAGE_KEY, JSON.stringify(migrateState(state)));
    return { ok: true, quotaExceeded: false };
  } catch (err) {
    const quotaExceeded =
      err?.name === 'QuotaExceededError' ||
      err?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err?.code === 22 ||
      err?.code === 1014;
    return { ok: false, quotaExceeded };
  }
}
