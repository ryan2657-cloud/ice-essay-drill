import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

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
const subMap = new Map();
for (const mq of data.majorQuestions) {
  assert.ok(Array.isArray(mq.imageIds) && mq.imageIds.length >= 1, `Major ${mq.id} missing images`);
  for (const gid of mq.imageIds) {
    assert.ok(graphMap.has(gid), `Unknown graphId ${gid} in ${mq.id}`);
  }
  for (const sq of mq.subQuestions) {
    subCount += 1;
    subMap.set(sq.id, sq);
    assert.ok(sq.prompt && sq.shortAnswer && sq.modelAnswer, `Missing prompt/shortAnswer/modelAnswer in ${sq.id}`);
    assert.ok(Array.isArray(sq.flowPoints) && sq.flowPoints.length >= 2, `Missing flowPoints in ${sq.id}`);
    assert.ok(Array.isArray(sq.answerSteps) && sq.answerSteps.length >= 2, `Missing answerSteps in ${sq.id}`);
    for (const st of sq.answerSteps) {
      assert.ok(st.title && st.answerText && Array.isArray(st.keywords) && st.easyNote, `Incomplete answerStep in ${sq.id}`);
    }
    assert.ok(Array.isArray(sq.rubric) && sq.rubric.length >= 2, `Missing rubric in ${sq.id}`);
  }
}
assert.equal(subCount, 17, 'Expected 17 subQuestions');

// 4. Lecture HTML, launcher, JSON, MP3s & exact chalk mark targets
const lectureHtmlPath = path.join(PUBLIC, 'lecture.html');
assert.ok(fs.existsSync(lectureHtmlPath), 'Missing public/lecture.html');
const lectureHtml = fs.readFileSync(lectureHtmlPath, 'utf8');
const scriptMatch = lectureHtml.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(scriptMatch, 'Missing inline script in public/lecture.html');
new vm.Script(scriptMatch[1], { filename: 'public/lecture.html' });

assert.ok(fs.existsSync(path.join(ROOT, '강의실행.bat')), 'Missing 강의실행.bat');

const lectureData = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'ice-lecture.json'), 'utf8'));
const expectedTopIds = new Set(
  Array.from(subMap.values())
    .filter((sq) => sq.probTier === 'S+' || sq.probTier === 'S')
    .map((sq) => sq.id)
);
assert.equal(lectureData.lectures.length, 12, 'Expected 12 S+~S lectures');
const lectureSubIds = new Set();

function stripFormatting(raw) {
  return String(raw || '')
    .replace(/\$\$[\s\S]+?\$\$/g, ' ')
    .replace(/\$[^$\n]+?\$/g, ' ')
    .replace(/`[^`]+`/g, ' ')
    .replace(/\*\*([^*]+)\*\*/g, '$1');
}

let beatCount = 0;
let markCount = 0;
for (const lec of lectureData.lectures) {
  assert.ok(subMap.has(lec.subQuestionId), `Unknown subQuestionId ${lec.subQuestionId} in ${lec.id}`);
  assert.ok(expectedTopIds.has(lec.subQuestionId), `Non-S+/S subQuestion ${lec.subQuestionId} in ${lec.id}`);
  assert.ok(!lectureSubIds.has(lec.subQuestionId), `Duplicate lecture for ${lec.subQuestionId}`);
  lectureSubIds.add(lec.subQuestionId);

  assert.ok(Array.isArray(lec.graphIds) && lec.graphIds.length >= 1, `Missing graphIds in ${lec.id}`);
  for (const gid of lec.graphIds) {
    assert.ok(graphMap.has(gid), `Unknown graphId ${gid} in ${lec.id}`);
  }

  const sq = subMap.get(lec.subQuestionId);
  assert.ok(Array.isArray(lec.answerSteps) && lec.answerSteps.length === 3, `Expected 3 answerSteps in ${lec.id}`);
  assert.ok(Array.isArray(lec.beats) && lec.beats.length === 5, `Expected 5 beats in ${lec.id}`);
  assert.deepEqual(
    lec.beats.map((b) => b.focus),
    ['prompt', 'flow', 'step-0', 'step-1', 'step-2'],
    `Unexpected beat focuses in ${lec.id}`
  );

  for (const beat of lec.beats) {
    beatCount += 1;
    assert.ok(beat.speech && beat.speech.trim().length > 10, `Empty speech in ${beat.id}`);
    assert.ok(beat.audio && beat.audio.startsWith('./audio/lecture/'), `Invalid audio path in ${beat.id}`);
    const mp3Path = path.join(PUBLIC, beat.audio.slice(2));
    assert.ok(fs.existsSync(mp3Path), `Missing MP3: ${beat.audio}`);
    assert.ok(fs.statSync(mp3Path).size > 1000, `MP3 too small: ${beat.audio}`);

    for (const mk of beat.marks || []) {
      markCount += 1;
      let rawTargetText = '';
      if (mk.scope === 'flow') {
        rawTargetText = lec.flowPoints[mk.index];
      } else if (mk.scope === 'step') {
        rawTargetText = lec.answerSteps[mk.index] && lec.answerSteps[mk.index].answerText;
      } else {
        assert.fail(`Unsupported mark scope "${mk.scope}" in ${beat.id}`);
      }
      const plain = stripFormatting(rawTargetText);
      assert.ok(
        plain.includes(mk.target),
        `Dead mark target "${mk.target}" in ${beat.id} (scope=${mk.scope}, index=${mk.index})`
      );
    }
  }
}
assert.equal(lectureSubIds.size, expectedTopIds.size, 'Lecture coverage mismatch with S+~S subQuestions');

const mp3Files = fs.readdirSync(path.join(PUBLIC, 'audio', 'lecture')).filter((f) => f.endsWith('.mp3'));
assert.equal(mp3Files.length, 60, `Expected exactly 60 MP3 files, found ${mp3Files.length}`);

console.log(
  `check.mjs PASS (16 PNGs, 6 derivations, 6 majorQuestions, ${subCount} subQuestions, ${lectureData.lectures.length} lectures, ${beatCount} MP3s, ${markCount} marks)`
);
