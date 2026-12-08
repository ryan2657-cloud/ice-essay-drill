import { formatRichText } from './math.js';
import { loadState, saveState } from './storage.js';

let examData = null;
let state = loadState();
let activeImageIndexBySub = {};
let revealedHints = {}; // { [graphKey]: Set<number> }
let derivationStepsShown = {}; // { [derivId]: number }
let activeGraphCategory = 'all';
let graphCollapsed = false;
let gradingOpenBySub = {}; // { [subId]: boolean }
let quickHintOpenBySub = {}; // { [subId]: boolean }

const EBBINGHAUS_MS = [24 * 3600e3, 72 * 3600e3, 168 * 3600e3];

function byId(id) {
  return document.getElementById(id);
}

function probBadgeClass(tier) {
  if (tier === 'S+') return 'badge-splus';
  if (tier === 'S') return 'badge-s';
  return 'badge-a';
}

function persistState() {
  return saveState(state);
}

function getGraphById(graphId) {
  return (examData?.graphs || []).find((g) => g.id === graphId) || null;
}

function getAllSubQuestionsFlat() {
  const list = [];
  for (const mq of examData?.majorQuestions || []) {
    for (const sq of mq.subQuestions || []) {
      list.push({ mq, sq });
    }
  }
  return list;
}

function updateReviewMetaForSub(sq) {
  if (!sq) return;
  if (!state.reviewMeta) state.reviewMeta = {};
  const totalRubric = (sq.rubric || []).length;
  const checkedCount = (sq.rubric || []).filter((r) => state.rubricChecks[r.id]).length;
  const prev = state.reviewMeta[sq.id] || { lastGradedAt: 0, passCount: 0, mastery: 'new' };
  const now = Date.now();

  if (totalRubric > 0 && checkedCount === totalRubric) {
    const shouldIncrement =
      (prev.mastery !== 'review' && prev.mastery !== 'mastered') || now - (prev.lastGradedAt || 0) > 3600e3;
    const passCount = shouldIncrement ? (prev.passCount || 0) + 1 : prev.passCount || 1;
    state.reviewMeta[sq.id] = {
      lastGradedAt: now,
      passCount,
      mastery: passCount >= 2 ? 'mastered' : 'review',
    };
  } else if (checkedCount > 0) {
    state.reviewMeta[sq.id] = {
      lastGradedAt: now,
      passCount: prev.passCount || 0,
      mastery: 'weak',
    };
  }
}

function getEbbinghausStatus(subId) {
  const meta = state.reviewMeta?.[subId];
  if (!meta || !meta.lastGradedAt || (meta.passCount || 0) <= 0) {
    return { due: false, daysOverdue: 0, intervalDays: 0 };
  }
  const intervalIdx = Math.min(meta.passCount - 1, EBBINGHAUS_MS.length - 1);
  const intervalMs = EBBINGHAUS_MS[intervalIdx];
  const elapsed = Date.now() - meta.lastGradedAt;
  return {
    due: elapsed >= intervalMs,
    daysOverdue: Math.max(0, Math.floor((elapsed - intervalMs) / (24 * 3600e3))),
    intervalDays: Math.round(intervalMs / (24 * 3600e3)),
  };
}

function getReviewSubQuestions() {
  const list = [];
  for (const mq of examData?.majorQuestions || []) {
    for (const sq of mq.subQuestions || []) {
      const checkedCount = (sq.rubric || []).filter((r) => state.rubricChecks[r.id]).length;
      const totalRubric = (sq.rubric || []).length;
      const isBookmarked = state.bookmarks.includes(sq.id);
      const missedItems = (sq.rubric || []).filter((r) => !state.rubricChecks[r.id]);
      const missedZeroRisk = missedItems.some((r) => r.isZeroRisk);
      const hasMissedAfterAttempt = checkedCount > 0 && checkedCount < totalRubric;
      const eb = getEbbinghausStatus(sq.id);

      if (isBookmarked || hasMissedAfterAttempt || eb.due) {
        let priority = 40;
        let reasonLabel = '★ 북마크';
        if (hasMissedAfterAttempt && missedZeroRisk) {
          priority = 100;
          reasonLabel = '🚨 0점 주의 누락';
        } else if (hasMissedAfterAttempt) {
          priority = 80;
          reasonLabel = `⚠️ 루브릭 ${missedItems.length}개 누락`;
        } else if (eb.due) {
          priority = 60;
          reasonLabel = `⏰ 복습 주기(${eb.intervalDays}일) 도래`;
        }
        list.push({
          mq,
          sq,
          isBookmarked,
          checkedCount,
          totalRubric,
          missedZeroRisk,
          eb,
          priority,
          reasonLabel,
        });
      }
    }
  }
  list.sort((a, b) => b.priority - a.priority || b.eb.daysOverdue - a.eb.daysOverdue);
  return list;
}

function getTodayRecommendations(limit = 3) {
  const recs = [...getReviewSubQuestions()].slice(0, limit);
  if (recs.length < limit) {
    const existingIds = new Set(recs.map((x) => x.sq.id));
    for (const mq of examData?.majorQuestions || []) {
      for (const sq of mq.subQuestions || []) {
        if (recs.length >= limit) break;
        if (existingIds.has(sq.id)) continue;
        const checkedCount = (sq.rubric || []).filter((r) => state.rubricChecks[r.id]).length;
        if (checkedCount === 0) {
          recs.push({
            mq,
            sq,
            isBookmarked: false,
            checkedCount: 0,
            totalRubric: (sq.rubric || []).length,
            missedZeroRisk: false,
            eb: { due: false, daysOverdue: 0, intervalDays: 0 },
            priority: 10,
            reasonLabel: '🆕 미학습 핵심 문항',
          });
        }
      }
    }
  }
  return recs.slice(0, limit);
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.theme);
  const btn = byId('theme-toggle-btn');
  if (btn) btn.textContent = state.theme === 'dark' ? '☀️ 라이트' : '🌙 다크';
}

function openLightbox(graph) {
  if (!graph) return;
  byId('lightbox-meta').textContent = graph.page;
  byId('lightbox-title').textContent = graph.title;
  byId('lightbox-img').src = `./images/${graph.file}`;
  const warnEl = byId('lightbox-warning');
  if (graph.slideWarning) {
    warnEl.textContent = `⚠️ ${graph.slideWarning}`;
    warnEl.classList.remove('hidden');
  } else {
    warnEl.classList.add('hidden');
  }
  byId('lightbox-modal').showModal();
}

function renderSummaryStrip() {
  const allRubrics = (examData.majorQuestions || []).flatMap((m) =>
    (m.subQuestions || []).flatMap((s) => s.rubric || [])
  );
  const checkedRubrics = allRubrics.filter((r) => state.rubricChecks[r.id]).length;
  const rubricPct = allRubrics.length ? Math.round((checkedRubrics / allRubrics.length) * 100) : 0;
  const derivDoneCount = state.derivationDone.length;
  const derivTotal = (examData.derivations || []).length;
  const reviewItems = getReviewSubQuestions();
  const topRec = getTodayRecommendations(1)[0];

  byId('review-badge').textContent = String(reviewItems.length);

  byId('summary-strip').innerHTML = `
    <span class="summary-text">
      루브릭 <strong>${rubricPct}%</strong> (${checkedRubrics}/${allRubrics.length})
      · 수식 유도 <strong>${derivDoneCount}/${derivTotal}</strong>
      · 복습 <strong>${reviewItems.length}</strong>문항
    </span>
    ${
      topRec
        ? `<button type="button" class="btn btn-xs btn-primary" data-quick-rec="${topRec.mq.id}|${topRec.sq.id}">🎯 추천 1순위 →</button>`
        : ''
    }
  `;

  byId('summary-strip')
    .querySelector('[data-quick-rec]')
    ?.addEventListener('click', (ev) => {
      const [mqId, sqId] = ev.currentTarget.dataset.quickRec.split('|');
      state.activeMajorId = mqId;
      state.activeSubId = sqId;
      gradingOpenBySub[sqId] = false;
      switchTab('exam');
      window.scrollTo(0, 0);
    });
}

function renderGradingPanelHtml(sq) {
  const checkedCount = (sq.rubric || []).filter((r) => state.rubricChecks[r.id]).length;
  const flowItems =
    Array.isArray(sq.flowPoints) && sq.flowPoints.length
      ? sq.flowPoints
      : String(sq.hintLogicFlow || '')
          .split(/\s*\/\s*/)
          .filter(Boolean);
  const answerSteps = Array.isArray(sq.answerSteps) ? sq.answerSteps : [];

  const flowHtml = flowItems.length
    ? `<div class="principle-list">
        ${flowItems
          .map(
            (pt, idx) => `
          <div class="principle-item">
            <span class="principle-num">${idx + 1}</span>
            <div class="principle-text">${formatRichText(pt)}</div>
          </div>
        `
          )
          .join('')}
      </div>`
    : `<div class="principle-text">${formatRichText(sq.hintLogicFlow)}</div>`;

  const stepsHtml = answerSteps.length
    ? `<div class="exam-step-list">
        ${answerSteps
          .map(
            (st) => `
          <div class="exam-step-card">
            <div class="exam-step-title">${formatRichText(st.title)}</div>
            ${
              Array.isArray(st.keywords) && st.keywords.length
                ? `<div class="kw-chip-list">
                    ${st.keywords.map((kw) => `<span class="kw-chip">🔑 ${kw}</span>`).join('')}
                  </div>`
                : ''
            }
            <div class="exam-step-body">${formatRichText(st.answerText)}</div>
            ${
              st.easyNote
                ? `<div class="exam-easy-note">💡 <strong>쉬운 이해:</strong> ${formatRichText(st.easyNote)}</div>`
                : ''
            }
          </div>
        `
          )
          .join('')}
      </div>`
    : `<div class="exam-step-body">${formatRichText(sq.shortAnswer || sq.modelAnswer)}</div>`;

  return `
    <div class="grading-head">
      <span class="badge badge-accent">채점 · 모범답안</span>
      <button type="button" class="btn btn-xs btn-ghost" id="toggle-grading-btn">🙈 다시 가리기 (풀이 모드로)</button>
    </div>

    <div class="hint-box">
      <strong>① 필수 키워드</strong>
      <div class="chip-list" style="margin-top:6px;">
        ${(sq.hintKeywords || []).map((k) => `<span class="chip">${k}</span>`).join('')}
      </div>
    </div>

    <div class="hint-box">
      <strong>② 핵심 원리 · 한눈에 보는 인과 흐름</strong>
      ${flowHtml}
    </div>

    <div class="hint-box model-answer">
      <strong>③ 시험지 핵심 답안 (단계별 정리)</strong>
      ${stepsHtml}
      ${
        sq.modelAnswer
          ? `<details class="detail-answer"><summary>📖 상세 만점 해설 · 한줄 개조식 참고하기</summary><div class="detail-answer-body">${
              sq.shortAnswer ? `<div style="margin-bottom:10px;"><strong>[한줄 개조식 요약]</strong><br />${formatRichText(sq.shortAnswer)}</div>` : ''
            }<div><strong>[원문 만점 해설]</strong><br />${formatRichText(sq.modelAnswer)}</div></div></details>`
          : ''
      }
    </div>

    <div class="rubric-box">
      <div class="rubric-head">
        <strong>④ 이정우 교수님 채점 기준 자가 체크</strong>
        <span class="muted">달성 <strong id="rubric-count-${sq.id}">${checkedCount}/${(sq.rubric || []).length}</strong></span>
      </div>
      ${(sq.rubric || [])
        .map(
          (r) => `
          <label class="rubric-item">
            <input type="checkbox" data-rubric-id="${r.id}" ${state.rubricChecks[r.id] ? 'checked' : ''} />
            <span>${r.text}${r.isZeroRisk ? '<span class="zero-tag">0점/대량감점 주의</span>' : ''}</span>
          </label>
        `
        )
        .join('')}
    </div>
  `;
}

function renderExamTab() {
  const container = byId('tab-exam');
  const majors = examData.majorQuestions || [];
  let activeMajor = majors.find((m) => m.id === state.activeMajorId) || majors[0];
  if (!activeMajor) return;
  state.activeMajorId = activeMajor.id;

  const subsInMajor = activeMajor.subQuestions || [];
  let sq = subsInMajor.find((s) => s.id === state.activeSubId) || subsInMajor[0];
  if (!sq) return;
  state.activeSubId = sq.id;

  const allSubs = getAllSubQuestionsFlat();
  const globalIdx = allSubs.findIndex((x) => x.sq.id === sq.id);
  const prevEntry = globalIdx > 0 ? allSubs[globalIdx - 1] : null;
  const nextEntry = globalIdx >= 0 && globalIdx < allSubs.length - 1 ? allSubs[globalIdx + 1] : null;

  const majorOptionsHtml = majors
    .map((mq) => {
      const rubrics = (mq.subQuestions || []).flatMap((s) => s.rubric || []);
      const done = rubrics.filter((r) => state.rubricChecks[r.id]).length;
      const pct = rubrics.length ? Math.round((done / rubrics.length) * 100) : 0;
      const shortTitle = mq.title.replace(/^대문항 \d+\.\s*/, '');
      const probTag = mq.probLabel ? `[${mq.probLabel}] ` : '';
      return `<option value="${mq.id}" ${mq.id === activeMajor.id ? 'selected' : ''}>${probTag}대문항 ${mq.number}. ${shortTitle} (${pct}%)</option>`;
    })
    .join('');

  const subPillsHtml = subsInMajor
    .map((item) => {
      const total = (item.rubric || []).length;
      const done = (item.rubric || []).filter((r) => state.rubricChecks[r.id]).length;
      const allDone = total > 0 && done === total;
      return `
        <button type="button" class="sub-pill ${item.id === sq.id ? 'active' : ''}" data-sub-id="${item.id}">
          ${item.label}${allDone ? ' ✓' : ''}
        </button>
      `;
    })
    .join('');

  const imgs = (activeMajor.imageIds || []).map(getGraphById).filter(Boolean);
  if (activeImageIndexBySub[sq.id] === undefined && sq.primaryGraphId) {
    const matchIdx = imgs.findIndex((g) => g.id === sq.primaryGraphId);
    activeImageIndexBySub[sq.id] = matchIdx >= 0 ? matchIdx : 0;
  }
  const imgIdx = Math.min(activeImageIndexBySub[sq.id] || 0, Math.max(0, imgs.length - 1));
  const curImg = imgs[imgIdx];

  const imgTabsHtml =
    imgs.length > 1
      ? imgs
          .map(
            (g, i) => `
          <button type="button" class="image-tab-btn ${i === imgIdx ? 'active' : ''}" data-img-idx="${i}">
            ${i + 1}. ${g.page}
          </button>
        `
          )
          .join('')
      : '';

  const isBookmarked = state.bookmarks.includes(sq.id);
  const isGrading = Boolean(gradingOpenBySub[sq.id]);
  const isQuickHint = Boolean(quickHintOpenBySub[sq.id]);

  const answerAreaHtml = isGrading
    ? renderGradingPanelHtml(sq)
    : `
      <div class="solve-prompt-box">
        <p class="muted" style="margin:0 0 10px;">노트앱에 손풀이를 마친 뒤 아래 채점 버튼을 눌러 확인하세요.</p>
        <button type="button" class="btn btn-primary btn-lg btn-block" id="toggle-grading-btn">✅ 손풀이 완료 · 채점 시작</button>
        <div style="margin-top:8px;text-align:right;">
          <button type="button" class="btn btn-xs btn-ghost" id="quick-hint-btn">
            ${isQuickHint ? '▼ 키워드 힌트 숨기기' : '💡 막힐 때 키워드 힌트만 보기'}
          </button>
        </div>
        ${
          isQuickHint
            ? `<div class="hint-box"><div class="chip-list">${(sq.hintKeywords || [])
                .map((k) => `<span class="chip">${k}</span>`)
                .join('')}</div></div>`
            : ''
        }
      </div>
    `;

  container.innerHTML = `
    <div class="exam-nav-bar">
      <select id="major-select" class="major-select" aria-label="대문항 선택">${majorOptionsHtml}</select>
      <div class="sub-pills" role="group" aria-label="세부문항 선택">${subPillsHtml}</div>
    </div>

    ${
      curImg
        ? `
      <div class="exam-images-box ${state.graphPinned ? 'is-pinned' : ''} ${graphCollapsed ? 'is-collapsed' : ''}" id="exam-images-box">
        <div class="exam-images-header">
          <div class="badge-row">
            <span class="badge badge-primary" id="exam-img-page">${curImg.page}</span>
            ${imgTabsHtml ? `<div class="image-tabs">${imgTabsHtml}</div>` : ''}
          </div>
          <div class="graph-actions">
            <button type="button" id="graph-pin-btn" class="btn btn-xs ${state.graphPinned ? 'btn-primary' : ''}">
              ${state.graphPinned ? '📌 고정 ON' : '📌 고정 OFF'}
            </button>
            <button type="button" id="graph-collapse-btn" class="btn btn-xs">
              ${graphCollapsed ? '▼ 그래프 보기' : '▲ 접기'}
            </button>
          </div>
        </div>
        <div id="exam-image-body" class="${graphCollapsed ? 'hidden' : ''}">
          <div id="exam-img-warning" class="alert-warn ${curImg.slideWarning ? '' : 'hidden'}">${curImg.slideWarning ? `⚠️ ${curImg.slideWarning}` : ''}</div>
          <div class="exam-image-stage">
            <img src="./images/${curImg.file}" alt="${curImg.title}" id="active-exam-img" title="탭하면 크게 확대" />
          </div>
          ${sq.graphGuide ? `<div class="graph-guide">${formatRichText(sq.graphGuide)}</div>` : ''}
        </div>
      </div>
    `
        : ''
    }

    <article class="card focus-card" id="subq-${sq.id}">
      <div class="subq-head">
        <div class="badge-row">
          ${sq.probLabel ? `<span class="badge ${probBadgeClass(sq.probTier)}">${sq.probLabel}</span>` : ''}
          <span class="badge badge-primary">세부문항 ${sq.label}</span>
          <span class="badge badge-accent">${sq.type}</span>
          <span class="badge badge-warn">${sq.points}점</span>
        </div>
        <button type="button" class="btn btn-xs ${isBookmarked ? 'btn-primary' : 'btn-ghost'}" data-bookmark-id="${sq.id}">
          ${isBookmarked ? '★ 북마크됨' : '☆ 북마크'}
        </button>
      </div>

      <div class="subq-prompt">${formatRichText(sq.prompt)}</div>

      <div id="subq-answer-area">${answerAreaHtml}</div>

      <div class="focus-pager">
        <button type="button" class="btn" id="prev-sub-btn" ${prevEntry ? '' : 'disabled'}>◀ 이전 문항</button>
        <span class="muted">${globalIdx + 1} / ${allSubs.length}</span>
        <button type="button" class="btn btn-primary" id="next-sub-btn" ${nextEntry ? '' : 'disabled'}>다음 문항 ▶</button>
      </div>
    </article>
  `;

  byId('major-select')?.addEventListener('change', (ev) => {
    state.activeMajorId = ev.currentTarget.value;
    const nextMajor = majors.find((m) => m.id === state.activeMajorId);
    state.activeSubId = nextMajor?.subQuestions?.[0]?.id || '';
    persistState();
    renderExamTab();
    window.scrollTo(0, 0);
  });

  container.querySelectorAll('[data-sub-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeSubId = btn.dataset.subId;
      persistState();
      renderExamTab();
      window.scrollTo(0, 0);
    });
  });

  container.querySelectorAll('[data-img-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextIdx = Number(btn.dataset.imgIdx);
      const nextImg = imgs[nextIdx];
      if (!nextImg) return;
      activeImageIndexBySub[sq.id] = nextIdx;
      container.querySelectorAll('[data-img-idx]').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.imgIdx) === nextIdx);
      });
      const pageEl = byId('exam-img-page');
      if (pageEl) pageEl.textContent = nextImg.page;
      const warnEl = byId('exam-img-warning');
      if (warnEl) {
        if (nextImg.slideWarning) {
          warnEl.textContent = `⚠️ ${nextImg.slideWarning}`;
          warnEl.classList.remove('hidden');
        } else {
          warnEl.textContent = '';
          warnEl.classList.add('hidden');
        }
      }
      const imgEl = byId('active-exam-img');
      if (imgEl) {
        imgEl.src = `./images/${nextImg.file}`;
        imgEl.alt = nextImg.title;
      }
    });
  });

  byId('graph-pin-btn')?.addEventListener('click', (ev) => {
    state.graphPinned = !state.graphPinned;
    persistState();
    byId('exam-images-box')?.classList.toggle('is-pinned', state.graphPinned);
    ev.currentTarget.classList.toggle('btn-primary', state.graphPinned);
    ev.currentTarget.textContent = state.graphPinned ? '📌 고정 ON' : '📌 고정 OFF';
  });

  byId('graph-collapse-btn')?.addEventListener('click', (ev) => {
    graphCollapsed = !graphCollapsed;
    byId('exam-images-box')?.classList.toggle('is-collapsed', graphCollapsed);
    byId('exam-image-body')?.classList.toggle('hidden', graphCollapsed);
    ev.currentTarget.textContent = graphCollapsed ? '▼ 그래프 보기' : '▲ 접기';
  });

  byId('active-exam-img')?.addEventListener('click', () => {
    const currentIdx = Math.min(activeImageIndexBySub[sq.id] || 0, Math.max(0, imgs.length - 1));
    openLightbox(imgs[currentIdx]);
  });

  container.querySelector('[data-bookmark-id]')?.addEventListener('click', (ev) => {
    const isNowBookmarked = !state.bookmarks.includes(sq.id);
    if (isNowBookmarked) {
      state.bookmarks.push(sq.id);
    } else {
      state.bookmarks = state.bookmarks.filter((x) => x !== sq.id);
    }
    persistState();
    ev.currentTarget.classList.toggle('btn-primary', isNowBookmarked);
    ev.currentTarget.classList.toggle('btn-ghost', !isNowBookmarked);
    ev.currentTarget.textContent = isNowBookmarked ? '★ 북마크됨' : '☆ 북마크';
    renderSummaryStrip();
  });

  const bindGradingControls = () => {
    byId('toggle-grading-btn')?.addEventListener('click', () => {
      gradingOpenBySub[sq.id] = !gradingOpenBySub[sq.id];
      const open = gradingOpenBySub[sq.id];
      const area = byId('subq-answer-area');
      if (!area) return;
      if (open) {
        area.innerHTML = renderGradingPanelHtml(sq);
      } else {
        const hintOpen = Boolean(quickHintOpenBySub[sq.id]);
        area.innerHTML = `
          <div class="solve-prompt-box">
            <p class="muted" style="margin:0 0 10px;">노트앱에 손풀이를 마친 뒤 아래 채점 버튼을 눌러 확인하세요.</p>
            <button type="button" class="btn btn-primary btn-lg btn-block" id="toggle-grading-btn">✅ 손풀이 완료 · 채점 시작</button>
            <div style="margin-top:8px;text-align:right;">
              <button type="button" class="btn btn-xs btn-ghost" id="quick-hint-btn">
                ${hintOpen ? '▼ 키워드 힌트 숨기기' : '💡 막힐 때 키워드 힌트만 보기'}
              </button>
            </div>
            ${
              hintOpen
                ? `<div class="hint-box"><div class="chip-list">${(sq.hintKeywords || [])
                    .map((k) => `<span class="chip">${k}</span>`)
                    .join('')}</div></div>`
                : ''
            }
          </div>
        `;
      }
      bindGradingControls();
    });

    byId('quick-hint-btn')?.addEventListener('click', () => {
      quickHintOpenBySub[sq.id] = !quickHintOpenBySub[sq.id];
      const hintOpen = quickHintOpenBySub[sq.id];
      const area = byId('subq-answer-area');
      if (!area) return;
      area.innerHTML = `
        <div class="solve-prompt-box">
          <p class="muted" style="margin:0 0 10px;">노트앱에 손풀이를 마친 뒤 아래 채점 버튼을 눌러 확인하세요.</p>
          <button type="button" class="btn btn-primary btn-lg btn-block" id="toggle-grading-btn">✅ 손풀이 완료 · 채점 시작</button>
          <div style="margin-top:8px;text-align:right;">
            <button type="button" class="btn btn-xs btn-ghost" id="quick-hint-btn">
              ${hintOpen ? '▼ 키워드 힌트 숨기기' : '💡 막힐 때 키워드 힌트만 보기'}
            </button>
          </div>
          ${
            hintOpen
              ? `<div class="hint-box"><div class="chip-list">${(sq.hintKeywords || [])
                  .map((k) => `<span class="chip">${k}</span>`)
                  .join('')}</div></div>`
              : ''
          }
        </div>
      `;
      bindGradingControls();
    });

    container.querySelectorAll('[data-rubric-id]').forEach((chk) => {
      chk.addEventListener('change', () => {
        state.rubricChecks[chk.dataset.rubricId] = chk.checked;
        updateReviewMetaForSub(sq);
        persistState();

        const checkedCount = (sq.rubric || []).filter((r) => state.rubricChecks[r.id]).length;
        const total = (sq.rubric || []).length;
        const cntEl = byId(`rubric-count-${sq.id}`);
        if (cntEl) cntEl.textContent = `${checkedCount}/${total}`;

        const subPill = container.querySelector(`[data-sub-id="${sq.id}"]`);
        if (subPill) {
          subPill.textContent = `${sq.label}${total > 0 && checkedCount === total ? ' ✓' : ''}`;
        }

        const majorRubrics = subsInMajor.flatMap((s) => s.rubric || []);
        const majorDone = majorRubrics.filter((r) => state.rubricChecks[r.id]).length;
        const majorPct = majorRubrics.length ? Math.round((majorDone / majorRubrics.length) * 100) : 0;
        const opt = byId('major-select')?.querySelector(`option[value="${activeMajor.id}"]`);
        if (opt) {
          const shortTitle = activeMajor.title.replace(/^대문항 \d+\.\s*/, '');
          const probTag = activeMajor.probLabel ? `[${activeMajor.probLabel}] ` : '';
          opt.textContent = `${probTag}대문항 ${activeMajor.number}. ${shortTitle} (${majorPct}%)`;
        }

        renderSummaryStrip();
      });
    });
  };

  bindGradingControls();

  byId('prev-sub-btn')?.addEventListener('click', () => {
    if (!prevEntry) return;
    state.activeMajorId = prevEntry.mq.id;
    state.activeSubId = prevEntry.sq.id;
    persistState();
    renderExamTab();
    window.scrollTo(0, 0);
  });

  byId('next-sub-btn')?.addEventListener('click', () => {
    if (!nextEntry) return;
    state.activeMajorId = nextEntry.mq.id;
    state.activeSubId = nextEntry.sq.id;
    persistState();
    renderExamTab();
    window.scrollTo(0, 0);
  });
}

function renderDerivationStepsHtml(d, shown) {
  const totalSteps = (d.steps || []).length + 1;
  const stepsHtml = (d.steps || [])
    .slice(0, shown)
    .map(
      (st, idx) => `
      <div class="deriv-step">
        <strong>Step ${idx + 1}. ${st.note}</strong>
        <div>${formatRichText(st.formula)}</div>
      </div>
    `
    )
    .join('');

  const finalHtml =
    shown >= totalSteps
      ? `
      <div class="hint-box model-answer">
        <strong>[최종 식]</strong>
        ${formatRichText(d.finalFormula)}
        <p><strong>물리적 의미:</strong> ${formatRichText(d.physicalMeaning)}</p>
        <div class="alert-warn">⚠️ 감점 함정: ${d.trapWarning}</div>
      </div>
    `
      : '';

  return `${stepsHtml}${finalHtml}`;
}

function renderDerivationsTab() {
  const container = byId('tab-derivations');
  const derivList = examData.derivations || [];
  const derivMap = new Map(derivList.map((d) => [d.id, d]));

  const jumpBarHtml = `
    <div class="deriv-jump-bar">
      ${derivList
        .map((d, idx) => {
          const isDone = state.derivationDone.includes(d.id);
          return `<button type="button" class="btn btn-xs ${isDone ? 'btn-accent' : ''}" data-deriv-jump="${d.id}">${idx + 1}${isDone ? ' ✓' : ''}</button>`;
        })
        .join('')}
    </div>
  `;

  const html = derivList
    .map((d) => {
      const isDone = state.derivationDone.includes(d.id);
      const shown = derivationStepsShown[d.id] || 0;
      const totalSteps = (d.steps || []).length + 1;

      return `
        <article class="card" id="deriv-card-${d.id}">
          <div class="subq-head">
            <div class="badge-row">
              <span class="badge ${probBadgeClass(d.probTier)}">${d.priority}</span>
              <h3 style="margin:0;font-size:1.02rem;">${d.title}</h3>
            </div>
            <button type="button" class="btn btn-xs ${isDone ? 'btn-accent' : ''}" data-deriv-done="${d.id}">
              ${isDone ? '✅ 백지 유도 완료' : '⬜ 완료 체크'}
            </button>
          </div>
          <div class="hint-box">
            <strong>전제 가정:</strong>
            <ul style="margin:4px 0 0 18px;padding:0;">
              ${(d.assumptions || []).map((a) => `<li>${a}</li>`).join('')}
            </ul>
          </div>
          <div id="deriv-steps-${d.id}">${renderDerivationStepsHtml(d, shown)}</div>
          <div class="deriv-controls-stack">
            <button type="button" class="btn btn-primary btn-lg btn-block" data-deriv-next="${d.id}" ${shown >= totalSteps ? 'disabled' : ''}>
              ${shown >= totalSteps ? '모든 단계 공개됨' : `다음 스텝 보기 (${shown}/${totalSteps})`}
            </button>
            <div class="deriv-sub-actions">
              <button type="button" class="btn btn-xs" data-deriv-all="${d.id}">전체 펼치기</button>
              <button type="button" class="btn btn-xs btn-ghost" data-deriv-reset="${d.id}">접기</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  container.innerHTML = `${jumpBarHtml}${html}`;

  container.querySelectorAll('[data-deriv-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      byId(`deriv-card-${btn.dataset.derivJump}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  const syncDerivationView = (id) => {
    const d = derivMap.get(id);
    if (!d) return;
    const shown = derivationStepsShown[id] || 0;
    const totalSteps = (d.steps || []).length + 1;
    const stepsEl = byId(`deriv-steps-${id}`);
    if (stepsEl) stepsEl.innerHTML = renderDerivationStepsHtml(d, shown);
    const nextBtn = container.querySelector(`[data-deriv-next="${id}"]`);
    if (nextBtn) {
      nextBtn.disabled = shown >= totalSteps;
      nextBtn.textContent = shown >= totalSteps ? '모든 단계 공개됨' : `다음 스텝 보기 (${shown}/${totalSteps})`;
    }
  };

  container.querySelectorAll('[data-deriv-next]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.derivNext;
      derivationStepsShown[id] = (derivationStepsShown[id] || 0) + 1;
      syncDerivationView(id);
    });
  });
  container.querySelectorAll('[data-deriv-all]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.derivAll;
      const item = derivMap.get(id);
      derivationStepsShown[id] = (item?.steps?.length || 0) + 1;
      syncDerivationView(id);
    });
  });
  container.querySelectorAll('[data-deriv-reset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.derivReset;
      derivationStepsShown[id] = 0;
      syncDerivationView(id);
    });
  });
  container.querySelectorAll('[data-deriv-done]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.derivDone;
      const isNowDone = !state.derivationDone.includes(id);
      if (isNowDone) {
        state.derivationDone.push(id);
      } else {
        state.derivationDone = state.derivationDone.filter((x) => x !== id);
      }
      persistState();
      btn.classList.toggle('btn-accent', isNowDone);
      btn.textContent = isNowDone ? '✅ 백지 유도 완료' : '⬜ 완료 체크';
      const idx = derivList.findIndex((x) => x.id === id);
      const jumpBtn = container.querySelector(`[data-deriv-jump="${id}"]`);
      if (jumpBtn && idx >= 0) {
        jumpBtn.classList.toggle('btn-accent', isNowDone);
        jumpBtn.textContent = `${idx + 1}${isNowDone ? ' ✓' : ''}`;
      }
      renderSummaryStrip();
    });
  });
}

function renderGraphsTab() {
  const container = byId('tab-graphs');
  const cats = [
    { id: 'all', label: '전체 (16)' },
    { id: 'cycle', label: '사이클 P-V' },
    { id: 'diesel', label: '디젤·스월·HRR' },
    { id: 'egr_phit', label: 'ID-ID·EGR·Φ-T' },
    { id: 'rcci', label: 'RCCI 실측파형' },
    { id: 'paper_fuel', label: '선박DF·수소·암모니아' },
  ];

  const filtered =
    activeGraphCategory === 'all'
      ? examData.graphs
      : examData.graphs.filter((g) => g.category === activeGraphCategory);

  const filterHtml = cats
    .map(
      (c) => `
      <button type="button" class="btn btn-xs ${activeGraphCategory === c.id ? 'btn-primary' : ''}" data-gcat="${c.id}">
        ${c.label}
      </button>
    `
    )
    .join('');

  const cardsHtml = filtered
    .map((g) => {
      const isRevealed = revealedHints[`graph-${g.id}`]?.has(1);
      return `
        <article class="card">
          <div class="subq-head">
            <div class="badge-row">
              ${g.probLabel ? `<span class="badge ${probBadgeClass(g.probTier)}">${g.probLabel}</span>` : ''}
              <span class="badge badge-primary">${g.page}</span>
            </div>
            <button type="button" class="btn btn-xs" data-jump-major="${g.linkedMajorId}">연계 대문항 →</button>
          </div>
          <h3 style="margin:0 0 8px;font-size:0.96rem;">${g.title}</h3>
          ${g.slideWarning ? `<div class="alert-warn">⚠️ ${g.slideWarning}</div>` : ''}
          <img class="graph-thumb" src="./images/${g.file}" alt="${g.title}" data-zoom-gid="${g.id}" />
          <div class="hint-controls">
            <button type="button" class="btn btn-xs btn-accent" data-graph-reveal="${g.id}">
              ${isRevealed ? '▼ 예상 문제·키워드 접기' : '▶ 예상 세부문제 & 3초 키워드 보기'}
            </button>
          </div>
          ${
            isRevealed
              ? `
            <div class="hint-box">
              <p style="margin:0 0 8px;"><strong>예상 출제 질문:</strong> ${g.expectedQuestion}</p>
              <div class="chip-list">${(g.keyRecallChips || []).map((c) => `<span class="chip">${c}</span>`).join('')}</div>
            </div>
          `
              : ''
          }
        </article>
      `;
    })
    .join('');

  container.innerHTML = `<div class="filter-bar">${filterHtml}</div><div class="graphs-grid">${cardsHtml}</div>`;

  container.querySelectorAll('[data-gcat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeGraphCategory = btn.dataset.gcat;
      renderGraphsTab();
    });
  });
  container.querySelectorAll('[data-zoom-gid]').forEach((img) => {
    img.addEventListener('click', () => openLightbox(getGraphById(img.dataset.zoomGid)));
  });
  container.querySelectorAll('[data-graph-reveal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = `graph-${btn.dataset.graphReveal}`;
      if (!revealedHints[key]) revealedHints[key] = new Set();
      if (revealedHints[key].has(1)) revealedHints[key].delete(1);
      else revealedHints[key].add(1);
      renderGraphsTab();
    });
  });
  container.querySelectorAll('[data-jump-major]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mqId = btn.dataset.jumpMajor;
      const mq = (examData.majorQuestions || []).find((m) => m.id === mqId);
      state.activeMajorId = mqId;
      state.activeSubId = mq?.subQuestions?.[0]?.id || '';
      switchTab('exam');
      window.scrollTo(0, 0);
    });
  });
}

function renderReviewTab() {
  const container = byId('tab-review');
  const recs = getTodayRecommendations(3);
  const recHtml = `
    <div class="card">
      <h3 style="margin:0 0 4px;">🔥 오늘의 추천 복습 TOP 3</h3>
      <p class="muted" style="margin-bottom:8px;">0점 주의 누락 → 루브릭 누락 → 에빙하우스 주기(1·3·7일) → 미학습 순</p>
      <div class="rec-list">
        ${recs
          .map(
            (item) => `
          <div class="rec-row">
            <div>
              <div class="badge-row" style="margin-bottom:4px;">
                ${item.sq.probLabel ? `<span class="badge ${probBadgeClass(item.sq.probTier)}">${item.sq.probLabel}</span>` : ''}
                <span class="badge badge-primary">대문항 ${item.mq.number} · 세부 ${item.sq.label}</span>
                <span class="badge ${item.missedZeroRisk ? 'badge-danger' : 'badge-warn'}">${item.reasonLabel}</span>
              </div>
              <div class="rec-prompt">${item.sq.prompt.slice(0, 68)}${item.sq.prompt.length > 68 ? '…' : ''}</div>
            </div>
            <button type="button" class="btn btn-xs btn-primary" data-rev-jump-sub="${item.mq.id}|${item.sq.id}">풀기 →</button>
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;

  const items = getReviewSubQuestions();
  const listHtml =
    items.length === 0
      ? `
      <div class="card">
        <h3>🎯 약점 · 놓친 루브릭 없음</h3>
        <p class="muted">실전 시험지 탭에서 문항을 북마크하거나, 자가 채점 루브릭 중 빠뜨린 항목이 생기면 이곳에 모입니다.</p>
      </div>
    `
      : items
          .map(({ mq, sq, isBookmarked, checkedCount, totalRubric, reasonLabel }) => {
            const missed = (sq.rubric || []).filter((r) => !state.rubricChecks[r.id]);
            const mastery = state.reviewMeta?.[sq.id]?.mastery;
            const masteryBadge =
              mastery === 'mastered'
                ? '<span class="badge badge-accent">숙달 완료</span>'
                : mastery === 'review'
                  ? '<span class="badge badge-primary">복습 대기</span>'
                  : '';
            return `
              <article class="card">
                <div class="subq-head">
                  <div class="badge-row">
                    ${sq.probLabel ? `<span class="badge ${probBadgeClass(sq.probTier)}">${sq.probLabel}</span>` : ''}
                    <span class="badge badge-primary">대문항 ${mq.number} · 세부 ${sq.label}</span>
                    <span class="badge badge-warn">${reasonLabel}</span>
                    ${isBookmarked ? '<span class="badge badge-warn">★ 북마크</span>' : ''}
                    ${masteryBadge}
                    <span class="badge badge-danger">달성 ${checkedCount}/${totalRubric}</span>
                  </div>
                  <button type="button" class="btn btn-xs btn-primary" data-rev-jump-sub="${mq.id}|${sq.id}">이동 →</button>
                </div>
                <div class="subq-prompt">${formatRichText(sq.prompt)}</div>
                ${
                  missed.length > 0
                    ? `
                  <div class="rubric-box">
                    <strong>⚠️ 아직 체크되지 않은 채점 포인트 (${missed.length}개):</strong>
                    ${missed
                      .map(
                        (r) => `
                      <label class="rubric-item">
                        <input type="checkbox" data-rev-rubric="${r.id}" data-rev-sq="${sq.id}" />
                        <span>${r.text}${r.isZeroRisk ? '<span class="zero-tag">0점/대량감점 주의</span>' : ''}</span>
                      </label>
                    `
                      )
                      .join('')}
                  </div>
                `
                    : ''
                }
              </article>
            `;
          })
          .join('');

  container.innerHTML = `${recHtml}${listHtml}`;

  const sqMap = new Map();
  for (const mq of examData?.majorQuestions || []) {
    for (const sq of mq.subQuestions || []) sqMap.set(sq.id, sq);
  }

  container.querySelectorAll('[data-rev-jump-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [mqId, sqId] = btn.dataset.revJumpSub.split('|');
      state.activeMajorId = mqId;
      state.activeSubId = sqId;
      gradingOpenBySub[sqId] = false;
      switchTab('exam');
      window.scrollTo(0, 0);
    });
  });
  container.querySelectorAll('[data-rev-rubric]').forEach((chk) => {
    chk.addEventListener('change', () => {
      state.rubricChecks[chk.dataset.revRubric] = chk.checked;
      const sq = sqMap.get(chk.dataset.revSq);
      if (sq) updateReviewMetaForSub(sq);
      persistState();
      renderSummaryStrip();
      renderReviewTab();
    });
  });
}

function switchTab(tabName) {
  state.activeTab = tabName;
  persistState();
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tabName}`));

  if (tabName === 'exam') renderExamTab();
  else if (tabName === 'derivations') renderDerivationsTab();
  else if (tabName === 'graphs') renderGraphsTab();
  else if (tabName === 'review') renderReviewTab();
}

function initModals() {
  const lightbox = byId('lightbox-modal');
  byId('lightbox-close')?.addEventListener('click', () => lightbox?.close());
  byId('lightbox-img')?.addEventListener('click', () => lightbox?.close());
  lightbox?.addEventListener('click', (ev) => {
    if (ev.target === lightbox) lightbox.close();
  });

  byId('cheatsheet-close')?.addEventListener('click', () => byId('cheatsheet-modal')?.close());
  byId('cheatsheet-btn')?.addEventListener('click', () => {
    const cs = examData.cheatSheet;
    byId('cheatsheet-body').innerHTML = `
      <h4>🚨 절대 0점 방지 5계명 (중간 채점 비고 29명분 기반)</h4>
      <ul>${(cs.zeroPointRules || []).map((x) => `<li>${x}</li>`).join('')}</ul>
      <h4>🔥 기말고사 단골 함정 6선</h4>
      <ul>${(cs.commonTraps || []).map((x) => `<li>${x}</li>`).join('')}</ul>
    `;
    byId('cheatsheet-modal').showModal();
  });
}

async function boot() {
  applyTheme();
  initModals();

  byId('theme-toggle-btn')?.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    persistState();
    applyTheme();
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  const resp = await fetch('./data/ice-final-exam.json?v=20261209-2', { cache: 'no-store' });
  examData = await resp.json();

  if (!state.activeSubId && Object.keys(state.rubricChecks || {}).length === 0 && examData.majorQuestions?.[0]) {
    state.activeMajorId = examData.majorQuestions[0].id;
  }

  byId('app-title').textContent = '내연기관 기말 훈련';

  renderSummaryStrip();
  switchTab(state.activeTab || 'exam');
}

boot().catch((err) => {
  console.error(err);
  byId('tab-exam').innerHTML = `<div class="card"><h3>데이터 로드 오류</h3><p>${err.message}</p></div>`;
});
