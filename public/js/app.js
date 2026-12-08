import {
  attachHandwritingPad,
  DEFAULT_HEIGHT,
  HEIGHT_STEP,
  MAX_HEIGHT,
  MIN_HEIGHT,
  PEN_COLORS,
  PEN_WIDTHS,
} from './handwriting.js';
import { formatRichText } from './math.js';
import { loadState, saveState } from './storage.js';

let examData = null;
let state = loadState();
let activeImageIndexByMajor = {};
let revealedHints = {}; // { [subId]: Set<number> }
let derivationStepsShown = {}; // { [derivId]: number }
let activeGraphCategory = 'all';
let penTool = { color: PEN_COLORS[0].value, width: PEN_WIDTHS[1].value, eraser: false };
let activePads = new Map(); // { [subId]: padController }
let activeGraphPad = null;
let graphAnnotateOn = false;
let graphPenTool = { color: PEN_COLORS[2].value, width: PEN_WIDTHS[1].value, eraser: false };
let compareOpen = {}; // { [subId]: boolean }
let clozeRevealed = {}; // { [key]: boolean }
let pendingScrollSubId = null;

const EBBINGHAUS_MS = [24 * 3600e3, 72 * 3600e3, 168 * 3600e3];

// Pacing stopwatch
let timerSeconds = 0;
let timerInterval = null;

function byId(id) {
  return document.getElementById(id);
}

function persistState() {
  const res = saveState(state);
  let banner = byId('storage-warn-banner');
  if (!res.ok && res.quotaExceeded) {
    if (!banner) {
      const container = document.querySelector('main.container');
      const summaryStrip = byId('summary-strip');
      if (container) {
        banner = document.createElement('div');
        banner.id = 'storage-warn-banner';
        banner.className = 'storage-alert';
        banner.textContent =
          '⚠️ 브라우저 저장 공간이 가득 차 최근 필기가 저장되지 않았습니다. 불필요한 문항의 필기를 지우거나 정리해 주세요.';
        container.insertBefore(banner, summaryStrip || container.firstChild);
      }
    }
  } else if (res.ok && banner) {
    banner.remove();
  }
  return res;
}

function destroyActivePads() {
  for (const pad of activePads.values()) pad.destroy();
  activePads.clear();
  if (activeGraphPad) {
    activeGraphPad.destroy();
    activeGraphPad = null;
  }
}

function getDrawingHeight(padKey) {
  return state.drawings?.[padKey]?.height || DEFAULT_HEIGHT;
}

function renderPenToolsHtml(padKey) {
  const height = getDrawingHeight(padKey);
  return `
    <div class="pen-tool-group">
      ${PEN_COLORS.map(
        (c) => `
        <button type="button" class="pen-swatch ${!penTool.eraser && penTool.color === c.value ? 'active' : ''}"
          data-pen-color="${c.value}" title="${c.label}" aria-label="${c.label} 펜"
          style="--swatch:${c.value}"></button>
      `
      ).join('')}
      <span class="tool-sep"></span>
      ${PEN_WIDTHS.map(
        (w) => `
        <button type="button" class="btn btn-xs ${!penTool.eraser && penTool.width === w.value ? 'btn-primary' : ''}"
          data-pen-width="${w.value}">${w.label}</button>
      `
      ).join('')}
      <button type="button" class="btn btn-xs ${penTool.eraser ? 'btn-primary' : ''}" data-pen-eraser>🧹 지우개</button>
      <span class="tool-sep"></span>
      <button type="button" class="btn btn-xs" data-pad-undo="${padKey}">↩️ 취소</button>
      <button type="button" class="btn btn-xs" data-pad-clear="${padKey}">🗑️ 지우기</button>
      <button type="button" class="btn btn-xs" data-pad-shrink="${padKey}" ${height <= MIN_HEIGHT ? 'disabled' : ''}>➖ 칸 줄이기</button>
      <button type="button" class="btn btn-xs" data-pad-expand="${padKey}" ${height >= MAX_HEIGHT ? 'disabled' : ''}>➕ 칸 늘리기</button>
      <button type="button" class="btn btn-xs ${state.penOnly ? 'btn-accent' : ''}" data-pen-only
        title="켜면 손가락 터치는 스크롤만 되고 펜으로만 필기됩니다">
        ${state.penOnly ? '🖋️ 펜 전용 ON' : '👆 펜+터치'}
      </button>
    </div>
  `;
}

function bindPenPadsIn(container, { onCountChange } = {}) {
  const syncPenToolbars = () => {
    container.querySelectorAll('[data-pen-color]').forEach((b) => {
      b.classList.toggle('active', !penTool.eraser && b.dataset.penColor === penTool.color);
    });
    container.querySelectorAll('[data-pen-width]').forEach((b) => {
      b.classList.toggle('btn-primary', !penTool.eraser && Number(b.dataset.penWidth) === penTool.width);
    });
    container.querySelectorAll('[data-pen-eraser]').forEach((b) => {
      b.classList.toggle('btn-primary', penTool.eraser);
    });
    container.querySelectorAll('[data-pen-only]').forEach((b) => {
      b.classList.toggle('btn-accent', state.penOnly);
      b.textContent = state.penOnly ? '🖋️ 펜 전용 ON' : '👆 펜+터치';
    });
  };

  const syncHeightButtons = (padKey, height) => {
    const shrinkBtn = container.querySelector(`[data-pad-shrink="${padKey}"]`);
    const expandBtn = container.querySelector(`[data-pad-expand="${padKey}"]`);
    if (shrinkBtn) shrinkBtn.disabled = height <= MIN_HEIGHT;
    if (expandBtn) expandBtn.disabled = height >= MAX_HEIGHT;
  };

  container.querySelectorAll('[data-pad-id]').forEach((canvas) => {
    const id = canvas.dataset.padId;
    const pad = attachHandwritingPad({
      canvas,
      initialDrawing: state.drawings?.[id],
      getTool: () => penTool,
      getPenOnly: () => state.penOnly,
      isDarkTheme: () => state.theme === 'dark',
      onChange: (drawing) => {
        if (!state.drawings) state.drawings = {};
        if (drawing.strokes.length === 0 && drawing.height === DEFAULT_HEIGHT) {
          delete state.drawings[id];
        } else {
          state.drawings[id] = drawing;
        }
        persistState();
        const cnt = byId(`stroke-count-${id}`);
        if (cnt) cnt.textContent = String(drawing.strokes.length);
        syncHeightButtons(id, drawing.height);
        onCountChange?.();
      },
    });
    activePads.set(id, pad);
  });

  container.querySelectorAll('[data-pen-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      penTool.color = btn.dataset.penColor;
      penTool.eraser = false;
      syncPenToolbars();
    });
  });

  container.querySelectorAll('[data-pen-width]').forEach((btn) => {
    btn.addEventListener('click', () => {
      penTool.width = Number(btn.dataset.penWidth);
      penTool.eraser = false;
      syncPenToolbars();
    });
  });

  container.querySelectorAll('[data-pen-eraser]').forEach((btn) => {
    btn.addEventListener('click', () => {
      penTool.eraser = !penTool.eraser;
      syncPenToolbars();
    });
  });

  container.querySelectorAll('[data-pen-only]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.penOnly = !state.penOnly;
      persistState();
      syncPenToolbars();
      for (const pad of activePads.values()) pad.redraw();
    });
  });

  container.querySelectorAll('[data-pad-undo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activePads.get(btn.dataset.padUndo)?.undo();
    });
  });

  container.querySelectorAll('[data-pad-clear]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.padClear;
      const count = state.drawings?.[id]?.strokes?.length || 0;
      if (count === 0) return;
      if (count <= 5 || window.confirm('이 문항의 펜 필기를 모두 지울까요?')) {
        activePads.get(id)?.clear();
      }
    });
  });

  container.querySelectorAll('[data-pad-shrink]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activePads.get(btn.dataset.padShrink)?.shrinkHeight(HEIGHT_STEP);
    });
  });

  container.querySelectorAll('[data-pad-expand]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activePads.get(btn.dataset.padExpand)?.expandHeight(HEIGHT_STEP);
    });
  });
}

function getInputMode(subId) {
  const saved = state.inputModes?.[subId];
  if (saved === 'pen' || saved === 'text') return saved;
  const hasText = Boolean((state.answers?.[subId] || '').trim());
  const hasStrokes = (state.drawings?.[subId]?.strokes?.length || 0) > 0;
  if (hasText && !hasStrokes) return 'text';
  return 'pen';
}

function hasSubQuestionWork(subId) {
  return Boolean((state.answers?.[subId] || '').trim()) || (state.drawings?.[subId]?.strokes?.length || 0) > 0;
}

function getGraphById(graphId) {
  return (examData?.graphs || []).find((g) => g.id === graphId) || null;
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
  } else if (checkedCount > 0 || hasSubQuestionWork(sq.id)) {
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
      const hasAnswer = hasSubQuestionWork(sq.id);
      const checkedCount = (sq.rubric || []).filter((r) => state.rubricChecks[r.id]).length;
      const totalRubric = (sq.rubric || []).length;
      const isBookmarked = state.bookmarks.includes(sq.id);
      const missedItems = (sq.rubric || []).filter((r) => !state.rubricChecks[r.id]);
      const missedZeroRisk = missedItems.some((r) => r.isZeroRisk);
      const hasMissedAfterAttempt = (hasAnswer || checkedCount > 0) && checkedCount < totalRubric;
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
        if (!hasSubQuestionWork(sq.id) && checkedCount === 0) {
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

function updateTimerDisplay() {
  const mins = String(Math.floor(timerSeconds / 60)).padStart(2, '0');
  const secs = String(timerSeconds % 60).padStart(2, '0');
  const disp = byId('timer-display');
  const box = byId('timer-box');
  if (disp) disp.textContent = `${mins}:${secs}`;
  if (box) box.classList.toggle('over-10m', timerSeconds >= 600);
}

function initTimer() {
  const toggleBtn = byId('timer-toggle-btn');
  const resetBtn = byId('timer-reset-btn');
  toggleBtn?.addEventListener('click', () => {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
      toggleBtn.textContent = '재개';
    } else {
      timerInterval = setInterval(() => {
        timerSeconds += 1;
        updateTimerDisplay();
      }, 1000);
      toggleBtn.textContent = '일시정지';
    }
  });
  resetBtn?.addEventListener('click', () => {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    timerSeconds = 0;
    if (toggleBtn) toggleBtn.textContent = '시작';
    updateTimerDisplay();
  });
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
  const totalSubs = (examData.majorQuestions || []).reduce((acc, m) => acc + (m.subQuestions || []).length, 0);
  const writtenCount = (examData.majorQuestions || [])
    .flatMap((m) => m.subQuestions || [])
    .filter((s) => hasSubQuestionWork(s.id)).length;
  const allRubrics = (examData.majorQuestions || []).flatMap((m) =>
    (m.subQuestions || []).flatMap((s) => s.rubric || [])
  );
  const checkedRubrics = allRubrics.filter((r) => state.rubricChecks[r.id]).length;
  const rubricPct = allRubrics.length ? Math.round((checkedRubrics / allRubrics.length) * 100) : 0;
  const derivDoneCount = state.derivationDone.length;
  const reviewItems = getReviewSubQuestions();
  const topRec = getTodayRecommendations(1)[0];

  byId('review-badge').textContent = String(reviewItems.length);

  byId('summary-strip').innerHTML = `
    <div class="stat-card">
      <div class="stat-label">장문 답안 작성</div>
      <div class="stat-val">${writtenCount} / ${totalSubs} 문항</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">교수님 루브릭 달성률</div>
      <div class="stat-val">${rubricPct}% (${checkedRubrics}/${allRubrics.length})</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">핵심 수식 유도</div>
      <div class="stat-val">${derivDoneCount} / ${(examData.derivations || []).length} 완료</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">약점 · 북마크 복습</div>
      <div class="stat-val">${reviewItems.length} 문항</div>
      ${
        topRec
          ? `<button type="button" class="btn btn-xs btn-primary" style="margin-top:6px;" data-quick-rec="${topRec.mq.id}|${topRec.sq.id}">🎯 오늘 추천 바로 풀기 →</button>`
          : ''
      }
    </div>
  `;

  byId('summary-strip')
    .querySelector('[data-quick-rec]')
    ?.addEventListener('click', (ev) => {
      const [mqId, sqId] = ev.currentTarget.dataset.quickRec.split('|');
      state.activeMajorId = mqId;
      state.studyStep = 3;
      pendingScrollSubId = sqId;
      switchTab('exam');
    });
}

function renderSubQuestionHintsHtml(sq) {
  const hintSet = revealedHints[sq.id] || new Set();
  const h1 = hintSet.has(1)
    ? `<div class="hint-box"><div class="chip-list">${(sq.hintKeywords || [])
        .map((k) => `<span class="chip">${k}</span>`)
        .join('')}</div></div>`
    : '';
  const h2 = hintSet.has(2)
    ? `<div class="hint-box"><strong>인과 흐름 뼈대:</strong><br />${formatRichText(sq.hintLogicFlow)}</div>`
    : '';
  const h3 = hintSet.has(3)
    ? `<div class="hint-box model-answer"><strong>[만점 장문 모범답안]</strong><br /><br />${formatRichText(sq.modelAnswer)}</div>`
    : '';
  return `${h1}${h2}${h3}`;
}

function parseLogicFlowChain(flowText) {
  const tokens = String(flowText || '').split(/(\s*[→↔]\s*)/);
  const items = [];
  const seps = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (i % 2 === 0) {
      const trimmed = tokens[i].trim();
      if (trimmed) items.push(trimmed);
    } else {
      seps.push(tokens[i].trim());
    }
  }
  return { items, seps };
}

function renderStudyBarHtml() {
  const step = state.studyStep || 1;
  return `
    <div class="study-control-bar">
      <div class="study-steps-bar" role="group" aria-label="3단계 학습 흐름">
        <button type="button" class="study-step-btn ${step === 1 ? 'active' : ''}" data-study-step="1">① 감 잡기 (구조 훑기)</button>
        <button type="button" class="study-step-btn ${step === 2 ? 'active' : ''}" data-study-step="2">② 빈칸 인출 (인과·키워드)</button>
        <button type="button" class="study-step-btn ${step === 3 ? 'active' : ''}" data-study-step="3">③ 실전 쓰기 · 채점</button>
      </div>
      <button type="button" class="btn btn-xs ${state.splitView ? 'btn-primary' : ''}" data-toggle-split>
        ${state.splitView ? '◫ 좌우 분할 ON' : '▯ 상하 보기'}
      </button>
    </div>
  `;
}

function renderGraphAnnotateToolbarHtml(graphId) {
  return `
    <div id="graph-annotate-toolbar" class="graph-annotate-toolbar ${graphAnnotateOn ? '' : 'hidden'}">
      ${PEN_COLORS.slice()
        .reverse()
        .map(
          (c) => `
        <button type="button" class="pen-swatch ${!graphPenTool.eraser && graphPenTool.color === c.value ? 'active' : ''}"
          data-gpen-color="${c.value}" title="${c.label}" aria-label="그래프 ${c.label} 펜"
          style="--swatch:${c.value}"></button>
      `
        )
        .join('')}
      <span class="tool-sep"></span>
      ${PEN_WIDTHS.map(
        (w) => `
        <button type="button" class="btn btn-xs ${!graphPenTool.eraser && graphPenTool.width === w.value ? 'btn-primary' : ''}"
          data-gpen-width="${w.value}">${w.label}</button>
      `
      ).join('')}
      <button type="button" class="btn btn-xs ${graphPenTool.eraser ? 'btn-primary' : ''}" data-gpen-eraser>🧹 지우개</button>
      <span class="tool-sep"></span>
      <button type="button" class="btn btn-xs" data-gpad-undo>↩️ 취소</button>
      <button type="button" class="btn btn-xs" data-gpad-clear="${graphId}">🗑️ 지우기</button>
      <button type="button" class="btn btn-xs ${state.penOnly ? 'btn-accent' : ''}" data-gpen-only>
        ${state.penOnly ? '🖋️ 펜 전용 ON' : '👆 펜+터치'}
      </button>
    </div>
  `;
}

function renderExamTab() {
  destroyActivePads();

  const container = byId('tab-exam');
  const majors = examData.majorQuestions || [];
  let activeMajor = majors.find((m) => m.id === state.activeMajorId) || majors[0];
  if (!activeMajor) return;
  state.activeMajorId = activeMajor.id;
  const studyStep = state.studyStep || 1;

  const navHtml = majors
    .map((mq) => {
      const rubrics = (mq.subQuestions || []).flatMap((s) => s.rubric || []);
      const done = rubrics.filter((r) => state.rubricChecks[r.id]).length;
      const pct = rubrics.length ? Math.round((done / rubrics.length) * 100) : 0;
      return `
        <button type="button" class="major-pill ${mq.id === activeMajor.id ? 'active' : ''}" data-major-id="${mq.id}">
          <div class="major-pill-top">
            <span>대문항 ${mq.number} · ${mq.estimatedMinutes}분</span>
            <span id="major-pct-${mq.id}">루브릭 ${pct}%</span>
          </div>
          <div class="major-pill-title">${mq.title.replace(/^대문항 \d+\.\s*/, '')}</div>
        </button>
      `;
    })
    .join('');

  const imgs = (activeMajor.imageIds || []).map(getGraphById).filter(Boolean);
  const imgIdx = Math.min(activeImageIndexByMajor[activeMajor.id] || 0, Math.max(0, imgs.length - 1));
  const curImg = imgs[imgIdx];

  const imgTabsHtml = imgs
    .map(
      (g, i) => `
      <button type="button" class="image-tab-btn ${i === imgIdx ? 'active' : ''}" data-img-idx="${i}">
        ${g.page} · ${g.title.slice(0, 18)}${g.title.length > 18 ? '…' : ''}
      </button>
    `
    )
    .join('');

  let stepBannerHtml = '';
  if (studyStep === 1) {
    stepBannerHtml = `
      <div class="step-guide-banner">
        <span><strong>① 감 잡기:</strong> 그래프를 보며 필수 키워드 · 인과 흐름 뼈대 · 채점 포인트를 빠르게 훑으세요.</span>
        <button type="button" class="btn btn-xs btn-primary" data-study-step="2">다음: ② 빈칸 인출로 연습하기 →</button>
      </div>
    `;
  } else if (studyStep === 2) {
    stepBannerHtml = `
      <div class="step-guide-banner">
        <span><strong>② 빈칸 인출:</strong> 가려진 인과 조각과 키워드를 머릿속으로 떠올린 뒤 탭해서 확인하세요.</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-xs" data-cloze-all="hide">전체 가리기</button>
          <button type="button" class="btn btn-xs" data-cloze-all="show">전체 공개</button>
          <button type="button" class="btn btn-xs btn-primary" data-study-step="3">다음: ③ 실전 백지 쓰기 →</button>
        </div>
      </div>
    `;
  }

  const subHtml = (activeMajor.subQuestions || [])
    .map((sq) => {
      const isBookmarked = state.bookmarks.includes(sq.id);

      if (studyStep === 1) {
        return `
          <article class="card" id="subq-${sq.id}">
            <div class="subq-head">
              <div class="badge-row">
                <span class="badge badge-primary">세부문항 ${sq.label}</span>
                <span class="badge badge-accent">${sq.type}</span>
                <span class="badge badge-warn">권장 ${sq.recommendedMinutes}분 · ${sq.points}점</span>
              </div>
              <div style="display:flex;gap:6px;">
                <button type="button" class="btn btn-xs btn-primary" data-jump-write="${sq.id}">이 문항 ③ 실전 쓰기 →</button>
                <button type="button" class="btn btn-xs ${isBookmarked ? 'btn-primary' : 'btn-ghost'}" data-bookmark-id="${sq.id}">
                  ${isBookmarked ? '★ 북마크됨' : '☆ 북마크'}
                </button>
              </div>
            </div>
            <div class="subq-prompt">${formatRichText(sq.prompt)}</div>
            <div class="hint-box">
              <strong>🔑 필수 키워드</strong>
              <div class="chip-list" style="margin-top:6px;">
                ${(sq.hintKeywords || []).map((k) => `<span class="chip">${k}</span>`).join('')}
              </div>
            </div>
            <div class="hint-box">
              <strong>🔗 인과 흐름 뼈대</strong><br />
              ${formatRichText(sq.hintLogicFlow)}
            </div>
            <div class="rubric-box">
              <strong>📋 교수님 채점 포인트 미리보기</strong>
              <ul style="margin:6px 0 0 18px;padding:0;">
                ${(sq.rubric || [])
                  .map(
                    (r) =>
                      `<li style="margin:3px 0;">${r.text}${r.isZeroRisk ? '<span class="zero-tag">0점/대량감점 주의</span>' : ''}</li>`
                  )
                  .join('')}
              </ul>
            </div>
          </article>
        `;
      }

      if (studyStep === 2) {
        const { items: flowItems, seps: flowSeps } = parseLogicFlowChain(sq.hintLogicFlow);
        const flowHtml = flowItems
          .map((part, idx) => {
            const sepHtml = idx > 0 ? `<span class="cloze-arrow">${flowSeps[idx - 1] || '→'}</span>` : '';
            if (idx === 0) {
              return `<span class="cloze-cue">${formatRichText(part)}</span>`;
            }
            const key = `flow-${sq.id}-${idx}`;
            const revealed = Boolean(clozeRevealed[key]);
            return `${sepHtml}<button type="button" class="cloze-chip ${revealed ? 'revealed' : 'masked'}" data-cloze-key="${key}" data-cloze-kind="flow" data-cloze-sq="${sq.id}" data-cloze-idx="${idx}">${
              revealed ? formatRichText(part) : `[ 빈칸 ${idx} · 탭해서 확인 ]`
            }</button>`;
          })
          .join('');

        const kwHtml = (sq.hintKeywords || [])
          .map((kw, idx) => {
            const key = `kw-${sq.id}-${idx}`;
            const revealed = Boolean(clozeRevealed[key]);
            return `<button type="button" class="cloze-chip ${revealed ? 'revealed' : 'masked'}" data-cloze-key="${key}" data-cloze-kind="kw" data-cloze-sq="${sq.id}" data-cloze-idx="${idx}">${
              revealed ? kw : `🔑 키워드 ${idx + 1}`
            }</button>`;
          })
          .join('');

        return `
          <article class="card" id="subq-${sq.id}">
            <div class="subq-head">
              <div class="badge-row">
                <span class="badge badge-primary">세부문항 ${sq.label}</span>
                <span class="badge badge-accent">${sq.type}</span>
                <span class="badge badge-warn">권장 ${sq.recommendedMinutes}분 · ${sq.points}점</span>
              </div>
              <div style="display:flex;gap:6px;">
                <button type="button" class="btn btn-xs btn-primary" data-jump-write="${sq.id}">이 문항 ③ 실전 쓰기 →</button>
                <button type="button" class="btn btn-xs ${isBookmarked ? 'btn-primary' : 'btn-ghost'}" data-bookmark-id="${sq.id}">
                  ${isBookmarked ? '★ 북마크됨' : '☆ 북마크'}
                </button>
              </div>
            </div>
            <div class="subq-prompt">${formatRichText(sq.prompt)}</div>
            <div class="hint-box">
              <strong>🔗 인과 고리 빈칸 인출</strong>
              <div class="cloze-flow">${flowHtml}</div>
            </div>
            <div class="hint-box">
              <strong>🔑 핵심 키워드 인출</strong>
              <div class="chip-list" style="margin-top:8px;">${kwHtml}</div>
            </div>
          </article>
        `;
      }

      // studyStep === 3 (실전 쓰기 · 채점)
      const mode = getInputMode(sq.id);
      const savedText = state.answers[sq.id] || '';
      const strokeCount = state.drawings?.[sq.id]?.strokes?.length || 0;
      const hintSet = revealedHints[sq.id] || new Set();
      const checkedCount = (sq.rubric || []).filter((r) => state.rubricChecks[r.id]).length;
      const isComparing = Boolean(compareOpen[sq.id]);

      const penToolsHtml = mode === 'pen' ? renderPenToolsHtml(sq.id) : '';

      const editorHtml =
        mode === 'pen'
          ? `
            <div class="handwriting-wrap">
              <canvas class="handwriting-canvas" data-pad-id="${sq.id}"></canvas>
            </div>
            <div class="editor-meta">
              <span>필기 획수: <strong id="stroke-count-${sq.id}">${strokeCount}</strong>획 (자동 저장)</span>
              <span>루브릭 체크: <strong id="rubric-count-${sq.id}">${checkedCount}/${(sq.rubric || []).length}</strong></span>
            </div>
          `
          : `
            <textarea class="essay-editor" data-answer-id="${sq.id}" placeholder="여기에 시험지 답안처럼 논리 흐름·수식·키워드를 직접 써보세요. (종이에 손풀이한 뒤 아래 힌트/루브릭으로 바로 채점해도 됩니다)">${savedText.replace(/</g, '&lt;')}</textarea>
            <div class="editor-meta">
              <span>작성 분량: <strong id="char-count-${sq.id}">${savedText.length}</strong>자 (자동 저장)</span>
              <span>루브릭 체크: <strong id="rubric-count-${sq.id}">${checkedCount}/${(sq.rubric || []).length}</strong></span>
            </div>
          `;

      return `
        <article class="card" id="subq-${sq.id}">
          <div class="subq-head">
            <div class="badge-row">
              <span class="badge badge-primary">세부문항 ${sq.label}</span>
              <span class="badge badge-accent">${sq.type}</span>
              <span class="badge badge-warn">권장 ${sq.recommendedMinutes}분 · ${sq.points}점</span>
            </div>
            <button type="button" class="btn btn-xs ${isBookmarked ? 'btn-primary' : 'btn-ghost'}" data-bookmark-id="${sq.id}">
              ${isBookmarked ? '★ 북마크됨' : '☆ 북마크'}
            </button>
          </div>
          <div class="subq-prompt">${formatRichText(sq.prompt)}</div>

          <div class="answer-toolbar">
            <div class="mode-switch" role="group" aria-label="입력 방식 선택">
              <button type="button" class="btn btn-xs ${mode === 'pen' ? 'btn-primary' : 'btn-ghost'}" data-mode-id="${sq.id}" data-mode="pen">✏️ 펜 필기</button>
              <button type="button" class="btn btn-xs ${mode === 'text' ? 'btn-primary' : 'btn-ghost'}" data-mode-id="${sq.id}" data-mode="text">⌨️ 타이핑</button>
            </div>
            ${penToolsHtml}
          </div>

          <div class="answer-compare-shell ${isComparing ? 'comparing' : ''}" id="compare-shell-${sq.id}">
            <div class="answer-pane">${editorHtml}</div>
            <div class="compare-model-pane ${isComparing ? '' : 'hidden'}" id="compare-pane-${sq.id}">
              <div class="compare-model-head">
                <strong>⚖️ 만점 모범답안 · 키워드 대조</strong>
                <button type="button" class="btn btn-xs btn-ghost" data-compare-id="${sq.id}">닫기 ✕</button>
              </div>
              <div class="chip-list" style="margin-bottom:10px;">
                ${(sq.hintKeywords || []).map((k) => `<span class="chip">${k}</span>`).join('')}
              </div>
              <div class="compare-model-body">${formatRichText(sq.modelAnswer)}</div>
            </div>
          </div>

          <div class="hint-controls">
            <button type="button" class="btn btn-xs" data-hint-id="${sq.id}" data-hint-level="1">
              ${hintSet.has(1) ? '▼ 1단계 키워드 닫기' : '▶ 1단계: 필수 키워드'}
            </button>
            <button type="button" class="btn btn-xs" data-hint-id="${sq.id}" data-hint-level="2">
              ${hintSet.has(2) ? '▼ 2단계 인과 뼈대 닫기' : '▶ 2단계: 인과관계 뼈대'}
            </button>
            <button type="button" class="btn btn-xs btn-accent" data-hint-id="${sq.id}" data-hint-level="3">
              ${hintSet.has(3) ? '▼ 3단계 모범답안 닫기' : '▶ 3단계: 만점 장문 모범답안 & 수식'}
            </button>
            <button type="button" class="btn btn-xs ${isComparing ? 'btn-primary' : ''}" data-compare-btn="${sq.id}" data-compare-id="${sq.id}">
              ${isComparing ? '⚖️ 나란히 비교 닫기' : '⚖️ 내 필기·모범답안 나란히 비교'}
            </button>
          </div>

          <div class="hint-panels" id="hints-${sq.id}">${renderSubQuestionHintsHtml(sq)}</div>

          <div class="rubric-box">
            <strong>📋 이정우 교수님 채점 기준 자가 체크</strong>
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
        </article>
      `;
    })
    .join('');

  const leftPaneHtml = curImg
    ? `
      <aside class="exam-left-pane">
        <div class="exam-images-box">
          <div class="exam-images-header">
            <div>
              <span class="badge badge-primary">${activeMajor.badge}</span>
              <strong id="exam-img-counter"> 시험지 제시 그래프 (${imgs.length}장 중 ${imgIdx + 1}) — 클릭 시 확대</strong>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <button type="button" id="graph-annotate-toggle" class="btn btn-xs ${graphAnnotateOn ? 'btn-accent' : ''}">
                ${graphAnnotateOn ? '✅ 그래프 필기 중 (클릭확대 끔)' : '✏️ 그래프 위 필기'}
              </button>
              <div class="image-tabs">${imgTabsHtml}</div>
            </div>
          </div>
          ${renderGraphAnnotateToolbarHtml(curImg.id)}
          <div id="exam-img-warning" class="alert-warn ${curImg.slideWarning ? '' : 'hidden'}">${curImg.slideWarning ? `⚠️ ${curImg.slideWarning}` : ''}</div>
          <div class="exam-image-stage">
            <div class="graph-stage-inner">
              <img src="./images/${curImg.file}" alt="${curImg.title}" id="active-exam-img" />
              <canvas class="graph-annotate-canvas ${graphAnnotateOn ? 'annotating' : ''}" id="active-graph-canvas" data-graph-pad-id="graph-${curImg.id}"></canvas>
            </div>
          </div>
        </div>
      </aside>
    `
    : '';

  container.innerHTML = `
    <div class="major-nav">${navHtml}</div>
    ${renderStudyBarHtml()}
    <div class="exam-workspace ${state.splitView ? 'split-mode' : ''}">
      ${leftPaneHtml}
      <div class="exam-right-pane">
        ${stepBannerHtml}
        ${subHtml}
      </div>
    </div>
  `;

  const subQuestionMap = new Map((activeMajor.subQuestions || []).map((sq) => [sq.id, sq]));

  const mountGraphOverlayPad = (graphId) => {
    if (activeGraphPad) {
      activeGraphPad.destroy();
      activeGraphPad = null;
    }
    const gCanvas = byId('active-graph-canvas');
    const gImg = byId('active-exam-img');
    if (!gCanvas || !graphId) return;
    const padKey = `graph-${graphId}`;
    gCanvas.dataset.graphPadId = padKey;
    activeGraphPad = attachHandwritingPad({
      canvas: gCanvas,
      initialDrawing: state.drawings?.[padKey],
      getTool: () => graphPenTool,
      getPenOnly: () => state.penOnly,
      isDarkTheme: () => false,
      normalizedCoords: true,
      autoHeight: true,
      onChange: (drawing) => {
        if (!state.drawings) state.drawings = {};
        if (drawing.strokes.length === 0) {
          delete state.drawings[padKey];
        } else {
          state.drawings[padKey] = drawing;
        }
        persistState();
      },
    });
    if (gImg) {
      gImg.onload = () => activeGraphPad?.redraw();
      if (gImg.complete) requestAnimationFrame(() => activeGraphPad?.redraw());
    }
  };

  if (curImg) {
    mountGraphOverlayPad(curImg.id);
  }

  container.querySelectorAll('[data-major-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeMajorId = btn.dataset.majorId;
      persistState();
      renderExamTab();
    });
  });

  container.querySelectorAll('[data-study-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.studyStep = Number(btn.dataset.studyStep);
      persistState();
      renderExamTab();
    });
  });

  container.querySelector('[data-toggle-split]')?.addEventListener('click', (ev) => {
    state.splitView = !state.splitView;
    persistState();
    const ws = container.querySelector('.exam-workspace');
    ws?.classList.toggle('split-mode', state.splitView);
    ev.currentTarget.classList.toggle('btn-primary', state.splitView);
    ev.currentTarget.textContent = state.splitView ? '◫ 좌우 분할 ON' : '▯ 상하 보기';
    requestAnimationFrame(() => {
      activeGraphPad?.redraw();
      for (const pad of activePads.values()) pad.redraw();
    });
  });

  container.querySelectorAll('[data-jump-write]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.studyStep = 3;
      pendingScrollSubId = btn.dataset.jumpWrite;
      persistState();
      renderExamTab();
    });
  });

  container.querySelectorAll('[data-img-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextIdx = Number(btn.dataset.imgIdx);
      const nextImg = imgs[nextIdx];
      if (!nextImg) return;
      activeImageIndexByMajor[activeMajor.id] = nextIdx;
      container.querySelectorAll('[data-img-idx]').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.imgIdx) === nextIdx);
      });
      const counter = byId('exam-img-counter');
      if (counter) counter.textContent = ` 시험지 제시 그래프 (${imgs.length}장 중 ${nextIdx + 1}) — 클릭 시 확대`;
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
      const clearBtn = container.querySelector('[data-gpad-clear]');
      if (clearBtn) clearBtn.dataset.gpadClear = nextImg.id;
      const imgEl = byId('active-exam-img');
      if (imgEl) {
        imgEl.src = `./images/${nextImg.file}`;
        imgEl.alt = nextImg.title;
      }
      mountGraphOverlayPad(nextImg.id);
    });
  });

  const activeImgEl = byId('active-exam-img');
  if (activeImgEl) {
    activeImgEl.addEventListener('click', () => {
      if (graphAnnotateOn) return;
      const currentIdx = Math.min(activeImageIndexByMajor[activeMajor.id] || 0, Math.max(0, imgs.length - 1));
      openLightbox(imgs[currentIdx]);
    });
  }

  const syncGraphToolbar = () => {
    container.querySelectorAll('[data-gpen-color]').forEach((b) => {
      b.classList.toggle('active', !graphPenTool.eraser && b.dataset.gpenColor === graphPenTool.color);
    });
    container.querySelectorAll('[data-gpen-width]').forEach((b) => {
      b.classList.toggle('btn-primary', !graphPenTool.eraser && Number(b.dataset.gpenWidth) === graphPenTool.width);
    });
    container.querySelectorAll('[data-gpen-eraser]').forEach((b) => {
      b.classList.toggle('btn-primary', graphPenTool.eraser);
    });
    container.querySelectorAll('[data-gpen-only]').forEach((b) => {
      b.classList.toggle('btn-accent', state.penOnly);
      b.textContent = state.penOnly ? '🖋️ 펜 전용 ON' : '👆 펜+터치';
    });
  };

  byId('graph-annotate-toggle')?.addEventListener('click', (ev) => {
    graphAnnotateOn = !graphAnnotateOn;
    ev.currentTarget.classList.toggle('btn-accent', graphAnnotateOn);
    ev.currentTarget.textContent = graphAnnotateOn ? '✅ 그래프 필기 중 (클릭확대 끔)' : '✏️ 그래프 위 필기';
    byId('graph-annotate-toolbar')?.classList.toggle('hidden', !graphAnnotateOn);
    byId('active-graph-canvas')?.classList.toggle('annotating', graphAnnotateOn);
  });

  container.querySelectorAll('[data-gpen-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      graphPenTool.color = btn.dataset.gpenColor;
      graphPenTool.eraser = false;
      syncGraphToolbar();
    });
  });
  container.querySelectorAll('[data-gpen-width]').forEach((btn) => {
    btn.addEventListener('click', () => {
      graphPenTool.width = Number(btn.dataset.gpenWidth);
      graphPenTool.eraser = false;
      syncGraphToolbar();
    });
  });
  container.querySelectorAll('[data-gpen-eraser]').forEach((btn) => {
    btn.addEventListener('click', () => {
      graphPenTool.eraser = !graphPenTool.eraser;
      syncGraphToolbar();
    });
  });
  container.querySelectorAll('[data-gpen-only]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.penOnly = !state.penOnly;
      persistState();
      syncGraphToolbar();
      activeGraphPad?.redraw();
      for (const pad of activePads.values()) pad.redraw();
    });
  });
  container.querySelector('[data-gpad-undo]')?.addEventListener('click', () => {
    activeGraphPad?.undo();
  });
  container.querySelector('[data-gpad-clear]')?.addEventListener('click', (ev) => {
    const gid = ev.currentTarget.dataset.gpadClear;
    const count = state.drawings?.[`graph-${gid}`]?.strokes?.length || 0;
    if (count === 0) return;
    if (count <= 5 || window.confirm('이 그래프 위의 필기를 모두 지울까요?')) {
      activeGraphPad?.clear();
    }
  });

  container.querySelectorAll('[data-cloze-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.clozeKey;
      const sq = subQuestionMap.get(btn.dataset.clozeSq);
      if (!sq) return;
      const idx = Number(btn.dataset.clozeIdx);
      const isRevealed = !clozeRevealed[key];
      clozeRevealed[key] = isRevealed;
      btn.classList.toggle('revealed', isRevealed);
      btn.classList.toggle('masked', !isRevealed);
      if (btn.dataset.clozeKind === 'flow') {
        const { items } = parseLogicFlowChain(sq.hintLogicFlow);
        btn.innerHTML = isRevealed ? formatRichText(items[idx] || '') : `[ 빈칸 ${idx} · 탭해서 확인 ]`;
      } else {
        const kw = (sq.hintKeywords || [])[idx] || '';
        btn.textContent = isRevealed ? kw : `🔑 키워드 ${idx + 1}`;
      }
    });
  });

  container.querySelectorAll('[data-cloze-all]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const show = btn.dataset.clozeAll === 'show';
      container.querySelectorAll('[data-cloze-key]').forEach((chip) => {
        const key = chip.dataset.clozeKey;
        const sq = subQuestionMap.get(chip.dataset.clozeSq);
        if (!sq) return;
        const idx = Number(chip.dataset.clozeIdx);
        clozeRevealed[key] = show;
        chip.classList.toggle('revealed', show);
        chip.classList.toggle('masked', !show);
        if (chip.dataset.clozeKind === 'flow') {
          const { items } = parseLogicFlowChain(sq.hintLogicFlow);
          chip.innerHTML = show ? formatRichText(items[idx] || '') : `[ 빈칸 ${idx} · 탭해서 확인 ]`;
        } else {
          const kw = (sq.hintKeywords || [])[idx] || '';
          chip.textContent = show ? kw : `🔑 키워드 ${idx + 1}`;
        }
      });
    });
  });

  bindPenPadsIn(container, { onCountChange: renderSummaryStrip });

  container.querySelectorAll('[data-mode-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.inputModes) state.inputModes = {};
      state.inputModes[btn.dataset.modeId] = btn.dataset.mode;
      persistState();
      const y = window.scrollY;
      renderExamTab();
      window.scrollTo(0, y);
    });
  });

  container.querySelectorAll('[data-answer-id]').forEach((ta) => {
    ta.addEventListener('input', () => {
      const id = ta.dataset.answerId;
      state.answers[id] = ta.value;
      persistState();
      const cnt = byId(`char-count-${id}`);
      if (cnt) cnt.textContent = String(ta.value.length);
      renderSummaryStrip();
    });
  });

  container.querySelectorAll('[data-bookmark-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.bookmarkId;
      const isNowBookmarked = !state.bookmarks.includes(id);
      if (isNowBookmarked) {
        state.bookmarks.push(id);
      } else {
        state.bookmarks = state.bookmarks.filter((x) => x !== id);
      }
      persistState();
      btn.classList.toggle('btn-primary', isNowBookmarked);
      btn.classList.toggle('btn-ghost', !isNowBookmarked);
      btn.textContent = isNowBookmarked ? '★ 북마크됨' : '☆ 북마크';
      renderSummaryStrip();
    });
  });

  container.querySelectorAll('[data-compare-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.compareId;
      const open = !compareOpen[id];
      compareOpen[id] = open;
      byId(`compare-shell-${id}`)?.classList.toggle('comparing', open);
      byId(`compare-pane-${id}`)?.classList.toggle('hidden', !open);
      const toggleBtn = container.querySelector(`[data-compare-btn="${id}"]`);
      if (toggleBtn) {
        toggleBtn.classList.toggle('btn-primary', open);
        toggleBtn.textContent = open ? '⚖️ 나란히 비교 닫기' : '⚖️ 내 필기·모범답안 나란히 비교';
      }
    });
  });

  container.querySelectorAll('[data-hint-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.hintId;
      const lvl = Number(btn.dataset.hintLevel);
      if (!revealedHints[id]) revealedHints[id] = new Set();
      const isOpen = !revealedHints[id].has(lvl);
      if (isOpen) revealedHints[id].add(lvl);
      else revealedHints[id].delete(lvl);

      const sq = subQuestionMap.get(id);
      const hintsEl = byId(`hints-${id}`);
      if (sq && hintsEl) {
        hintsEl.innerHTML = renderSubQuestionHintsHtml(sq);
      }
      if (lvl === 1) btn.textContent = isOpen ? '▼ 1단계 키워드 닫기' : '▶ 1단계: 필수 키워드';
      else if (lvl === 2) btn.textContent = isOpen ? '▼ 2단계 인과 뼈대 닫기' : '▶ 2단계: 인과관계 뼈대';
      else if (lvl === 3) btn.textContent = isOpen ? '▼ 3단계 모범답안 닫기' : '▶ 3단계: 만점 장문 모범답안 & 수식';
    });
  });

  container.querySelectorAll('[data-rubric-id]').forEach((chk) => {
    chk.addEventListener('change', () => {
      state.rubricChecks[chk.dataset.rubricId] = chk.checked;
      const card = chk.closest('article.card');
      const sqId = card?.id?.replace(/^subq-/, '');
      const sq = sqId ? subQuestionMap.get(sqId) : null;
      if (sq) {
        updateReviewMetaForSub(sq);
        const checkedCount = (sq.rubric || []).filter((r) => state.rubricChecks[r.id]).length;
        const cntEl = byId(`rubric-count-${sq.id}`);
        if (cntEl) cntEl.textContent = `${checkedCount}/${(sq.rubric || []).length}`;
      }
      persistState();

      const majorRubrics = (activeMajor.subQuestions || []).flatMap((s) => s.rubric || []);
      const majorDone = majorRubrics.filter((r) => state.rubricChecks[r.id]).length;
      const majorPct = majorRubrics.length ? Math.round((majorDone / majorRubrics.length) * 100) : 0;
      const pctEl = byId(`major-pct-${activeMajor.id}`);
      if (pctEl) pctEl.textContent = `루브릭 ${majorPct}%`;

      renderSummaryStrip();
    });
  });

  if (pendingScrollSubId) {
    const targetId = pendingScrollSubId;
    pendingScrollSubId = null;
    requestAnimationFrame(() => {
      byId(`subq-${targetId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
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
  destroyActivePads();

  const container = byId('tab-derivations');
  const derivList = examData.derivations || [];
  const derivMap = new Map(derivList.map((d) => [d.id, d]));

  const html = derivList
    .map((d) => {
      const isDone = state.derivationDone.includes(d.id);
      const shown = derivationStepsShown[d.id] || 0;
      const totalSteps = (d.steps || []).length + 1; // +1 for final formula & meaning
      const padKey = `deriv-${d.id}`;
      const strokeCount = state.drawings?.[padKey]?.strokes?.length || 0;

      return `
        <article class="card">
          <div class="subq-head">
            <div class="badge-row">
              <span class="badge badge-primary">${d.priority}</span>
              <h3 style="margin:0;font-size:1.05rem;">${d.title}</h3>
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
          <div class="answer-toolbar" style="margin-top:12px;">
            <span class="pad-label">✏️ 백지 수식 유도 필기</span>
            ${renderPenToolsHtml(padKey)}
          </div>
          <div class="handwriting-wrap">
            <canvas class="handwriting-canvas" data-pad-id="${padKey}"></canvas>
          </div>
          <div class="editor-meta">
            <span>필기 획수: <strong id="stroke-count-${padKey}">${strokeCount}</strong>획 (자동 저장)</span>
            <span>백지 유도 연습용</span>
          </div>
          <div id="deriv-steps-${d.id}">${renderDerivationStepsHtml(d, shown)}</div>
          <div class="hint-controls" id="deriv-controls-${d.id}">
            <button type="button" class="btn btn-xs btn-primary" data-deriv-next="${d.id}" ${shown >= totalSteps ? 'disabled' : ''}>
              ${shown >= totalSteps ? '모든 단계 공개됨' : `다음 스텝 보기 (${shown}/${totalSteps})`}
            </button>
            <button type="button" class="btn btn-xs" data-deriv-all="${d.id}">전체 펼치기</button>
            <button type="button" class="btn btn-xs btn-ghost" data-deriv-reset="${d.id}">접기</button>
          </div>
        </article>
      `;
    })
    .join('');

  container.innerHTML = html;

  bindPenPadsIn(container, {});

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
      renderSummaryStrip();
    });
  });
}

function renderGraphsTab() {
  const container = byId('tab-graphs');
  const cats = [
    { id: 'all', label: '전체 (18)' },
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
            <span class="badge badge-primary">${g.page}</span>
            <button type="button" class="btn btn-xs" data-jump-major="${g.linkedMajorId}">연계 대문항 가기 →</button>
          </div>
          <h3 style="margin:0 0 8px;font-size:0.98rem;">${g.title}</h3>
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
      state.activeMajorId = btn.dataset.jumpMajor;
      switchTab('exam');
    });
  });
}

function renderReviewTab() {
  const container = byId('tab-review');
  const recs = getTodayRecommendations(3);
  const recHtml = `
    <div class="card">
      <div class="subq-head">
        <div>
          <h3 style="margin:0;">🔥 오늘의 추천 복습 TOP 3 (에빙하우스 · 약점 우선)</h3>
          <p class="muted" style="margin-top:2px;">0점 주의 누락 → 루브릭 누락 → 에빙하우스 복습 주기(1·3·7일) → 미학습 문항 순으로 자동 추천합니다.</p>
        </div>
      </div>
      <div class="rec-list">
        ${recs
          .map(
            (item) => `
          <div class="rec-row">
            <div>
              <div class="badge-row" style="margin-bottom:4px;">
                <span class="badge badge-primary">대문항 ${item.mq.number} · 세부 ${item.sq.label}</span>
                <span class="badge ${item.missedZeroRisk ? 'badge-danger' : 'badge-warn'}">${item.reasonLabel}</span>
              </div>
              <div class="rec-prompt">${item.sq.prompt.slice(0, 72)}${item.sq.prompt.length > 72 ? '…' : ''}</div>
            </div>
            <button type="button" class="btn btn-xs btn-primary" data-rev-jump-sub="${item.mq.id}|${item.sq.id}">실전 풀기 →</button>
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
        <p class="muted">실전 시험지 쓰기 탭에서 문항을 북마크하거나, 자가 채점 루브릭 중 빠뜨린 항목이 생기면 이곳에 자동으로 모입니다.</p>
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
                    <span class="badge badge-primary">대문항 ${mq.number} · 세부 ${sq.label}</span>
                    <span class="badge badge-warn">${reasonLabel}</span>
                    ${isBookmarked ? '<span class="badge badge-warn">★ 북마크</span>' : ''}
                    ${masteryBadge}
                    <span class="badge badge-danger">달성 ${checkedCount}/${totalRubric}</span>
                  </div>
                  <button type="button" class="btn btn-xs btn-primary" data-rev-jump-sub="${mq.id}|${sq.id}">해당 문제로 이동 →</button>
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
      state.studyStep = 3;
      pendingScrollSubId = sqId;
      switchTab('exam');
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
  destroyActivePads();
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
  byId('lightbox-close')?.addEventListener('click', () => byId('lightbox-modal').close());
  byId('cheatsheet-close')?.addEventListener('click', () => byId('cheatsheet-modal').close());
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
  initTimer();
  initModals();

  byId('theme-toggle-btn')?.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    persistState();
    applyTheme();
    for (const pad of activePads.values()) pad.redraw();
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  const resp = await fetch('./data/ice-final-exam.json', { cache: 'no-store' });
  examData = await resp.json();

  byId('app-title').textContent = examData.title;
  byId('app-subtitle').textContent = examData.subtitle;

  renderSummaryStrip();
  switchTab(state.activeTab || 'exam');
}

boot().catch((err) => {
  console.error(err);
  byId('tab-exam').innerHTML = `<div class="card"><h3>데이터 로드 오류</h3><p>${err.message}</p></div>`;
});
