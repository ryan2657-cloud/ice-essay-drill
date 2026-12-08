import assert from 'node:assert/strict';
import { migrateState, createDefaultState } from '../public/js/storage.js';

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

console.log('check-legacy.mjs PASS');
