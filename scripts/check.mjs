import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');

// 1. JS syntax checks
for (const rel of ['public/js/storage.js', 'public/js/math.js', 'public/js/app.js', 'scripts/serve.mjs']) {
  execFileSync(process.execPath, ['--check', path.join(ROOT, rel)], { stdio: 'inherit' });
}

// 2. Legacy state compatibility tests
execFileSync(process.execPath, [path.join(ROOT, 'tests', 'check-legacy.mjs')], { stdio: 'inherit' });

// 3. JSON schema & 16 PNG image integrity
const data = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'ice-final-exam.json'), 'utf8'));
assert.equal(data.graphs.length, 16, 'Expected 16 graphs');
assert.equal(data.derivations.length, 6, 'Expected 6 derivations');
assert.equal(data.majorQuestions.length, 6, 'Expected 6 majorQuestions');

const graphMap = new Map(data.graphs.map((g) => [g.id, g]));
for (const g of data.graphs) {
  const imgPath = path.join(PUBLIC, 'images', g.file);
  assert.ok(fs.existsSync(imgPath), `Missing image: ${g.file}`);
  assert.ok(fs.statSync(imgPath).size > 50000, `Image too small: ${g.file}`);
}

let subCount = 0;
for (const mq of data.majorQuestions) {
  assert.ok(Array.isArray(mq.imageIds) && mq.imageIds.length >= 1, `Major ${mq.id} missing images`);
  for (const gid of mq.imageIds) {
    assert.ok(graphMap.has(gid), `Unknown graphId ${gid} in ${mq.id}`);
  }
  for (const sq of mq.subQuestions) {
    subCount += 1;
    assert.ok(sq.prompt && sq.shortAnswer && sq.modelAnswer, `Missing prompt/shortAnswer/modelAnswer in ${sq.id}`);
    assert.ok(Array.isArray(sq.rubric) && sq.rubric.length >= 2, `Missing rubric in ${sq.id}`);
  }
}
assert.equal(subCount, 17, 'Expected 17 subQuestions');

console.log(`check.mjs PASS (16 PNGs, 6 derivations, 6 majorQuestions, ${subCount} subQuestions)`);
