import assert from 'node:assert/strict';
import { migrateState, createDefaultState, saveState } from '../public/js/storage.js';

// 1. Empty / invalid inputs fallback cleanly
assert.deepEqual(migrateState(null), createDefaultState());
assert.deepEqual(migrateState([]), createDefaultState());
assert.deepEqual(migrateState({}), createDefaultState());

// 2. Partial legacy v0 data migrates without losing valid fields
const partial = migrateState({
  activeTab: 'graphs',
  activeMajorId: 'm4',
  theme: 'dark',
  answers: { 'm1-1': '테스트 답안', 'bad': 123 },
  rubricChecks: { 'r1-1-1': true, 'bad': 'yes' },
  bookmarks: ['m1-1', 'm1-1', ''],
  derivationDone: ['d1', null],
});

assert.equal(partial.schemaVersion, 1);
assert.equal(partial.activeTab, 'graphs');
assert.equal(partial.activeMajorId, 'm4');
assert.equal(partial.theme, 'dark');
assert.deepEqual(partial.answers, { 'm1-1': '테스트 답안' });
assert.deepEqual(partial.rubricChecks, { 'r1-1-1': true });
assert.deepEqual(partial.bookmarks, ['m1-1']);
assert.deepEqual(partial.derivationDone, ['d1']);
assert.equal(partial.penOnly, false);
assert.deepEqual(partial.drawings, {});

// 3. Handwriting drawings & inputModes migrate cleanly
const withDrawings = migrateState({
  penOnly: true,
  inputModes: { 'm1-1': 'pen', 'm1-2': 'text', bad: 'voice' },
  drawings: {
    'm1-1': {
      height: 500,
      strokes: [
        { color: '#1d4ed8', width: 2.5, eraser: false, points: [[10.123, 20.456, 0.75], [30, 40]] },
        { points: [] },
      ],
    },
    invalid: 'nope',
  },
});

assert.equal(withDrawings.penOnly, true);
assert.deepEqual(withDrawings.inputModes, { 'm1-1': 'pen', 'm1-2': 'text' });
assert.equal(withDrawings.drawings['m1-1'].height, 500);
assert.equal(withDrawings.drawings['m1-1'].strokes.length, 1);
assert.deepEqual(withDrawings.drawings['m1-1'].strokes[0].points, [
  [10.1, 20.5, 0.75],
  [30, 40, 0.5],
]);
assert.equal(withDrawings.drawings.invalid, undefined);

// 4. Derivation drawings and saveState quota error reporting
const withDeriv = migrateState({
  drawings: {
    'deriv-d1': {
      height: 440,
      strokes: [{ color: '#0f172a', width: 2.4, eraser: false, points: [[5, 10, 0.5]] }],
    },
  },
});
assert.equal(withDeriv.drawings['deriv-d1'].height, 440);
assert.equal(withDeriv.drawings['deriv-d1'].strokes.length, 1);

const memStore = new Map();
const okRes = saveState(withDeriv, {
  setItem(k, v) {
    memStore.set(k, v);
  },
});
assert.deepEqual(okRes, { ok: true, quotaExceeded: false });

const quotaRes = saveState(withDeriv, {
  setItem() {
    const err = new Error('Quota exceeded');
    err.name = 'QuotaExceededError';
    throw err;
  },
});
assert.deepEqual(quotaRes, { ok: false, quotaExceeded: true });

// 5. studyStep, splitView, reviewMeta, and normalized graph overlay drawings
const withStudy = migrateState({
  studyStep: 2,
  splitView: false,
  reviewMeta: {
    'm1-1': { lastGradedAt: 1700000000000, passCount: 2, mastery: 'mastered' },
    'm1-2': { lastGradedAt: -5, passCount: 'bad', mastery: 'unknown' },
  },
  drawings: {
    'graph-g01': {
      normalized: true,
      strokes: [
        { color: '#b91c1c', width: 2.4, eraser: false, points: [[0.12345, 0.87654, 0.6], [1.4, -0.2]] },
      ],
    },
  },
});
assert.equal(withStudy.studyStep, 2);
assert.equal(withStudy.splitView, false);
assert.deepEqual(withStudy.reviewMeta['m1-1'], {
  lastGradedAt: 1700000000000,
  passCount: 2,
  mastery: 'mastered',
});
assert.deepEqual(withStudy.reviewMeta['m1-2'], {
  lastGradedAt: 0,
  passCount: 0,
  mastery: 'new',
});
assert.equal(withStudy.drawings['graph-g01'].normalized, true);
assert.deepEqual(withStudy.drawings['graph-g01'].strokes[0].points, [
  [0.1235, 0.8765, 0.6],
  [1, 0, 0.5],
]);
assert.equal(migrateState({ studyStep: 99 }).studyStep, 1);

// 6. Half-screen viewer preferences (activeSubId, graphPinned)
const withViewer = migrateState({
  activeSubId: 'm2-2',
  graphPinned: false,
});
assert.equal(withViewer.activeSubId, 'm2-2');
assert.equal(withViewer.graphPinned, false);
assert.equal(migrateState({ activeSubId: 123, graphPinned: 'yes' }).graphPinned, true);

console.log('check-legacy.mjs PASS');
