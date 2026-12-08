import { attachHandwritingPad, PEN_COLORS, PEN_WIDTHS } from './handwriting.js';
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

// Pacing stopwatch
let timerSeconds = 0;
let timerInterval = null;

function byId(id) {
  return document.getElementById(id);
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

function getReviewSubQuestions() {
  const list = [];
  for (const mq of examData?.majorQuestions || []) {
    for (const sq of mq.subQuestions || []) {
      const hasAnswer = hasSubQuestionWork(sq.id);
      const checkedCount = (sq.rubric || []).filter((r) => state.rubricChecks[r.id]).length;
      const totalRubric = (sq.rubric || []).length;
      const isBookmarked = state.bookmarks.includes(sq.id);
      const hasMissedAfterAttempt = (hasAnswer || checkedCount > 0) && checkedCount < totalRubric;
      if (isBookmarked || hasMissedAfterAttempt) {
        list.push({ mq, sq, isBookmarked, checkedCount, totalRubric });
      }
    }
  }
  return list;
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
    </div>
  `;
}

function renderExamTab() {
  for (const pad of activePads.values()) pad.destroy();
  activePads.clear();

  const container = byId('tab-exam');
  const majors = examData.majorQuestions || [];
  let activeMajor = majors.find((m) => m.id === state.activeMajorId) || majors[0];
  if (!activeMajor) return;
  state.activeMajorId = activeMajor.id;

  const navHtml = majors
    .map((mq) => {
      const rubrics = (mq.subQuestions || []).flatMap((s) => s.rubric || []);
      const done = rubrics.filter((r) => state.rubricChecks[r.id]).length;
      const pct = rubrics.length ? Math.round((done / rubrics.length) * 100) : 0;
      return `
        <button type="button" class="major-pill ${mq.id === activeMajor.id ? 'active' : ''}" data-major-id="${mq.id}">
          <div class="major-pill-top">
            <span>대문항 ${mq.number} · ${mq.estimatedMinutes}분</span>
            <span>루브릭 ${pct}%</span>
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

  const subHtml = (activeMajor.subQuestions || [])
    .map((sq) => {
      const mode = getInputMode(sq.id);
      const savedText = state.answers[sq.id] || '';
      const strokeCount = state.drawings?.[sq.id]?.strokes?.length || 0;
      const isBookmarked = state.bookmarks.includes(sq.id);
      const hintSet = revealedHints[sq.id] || new Set();
      const checkedCount = (sq.rubric || []).filter((r) => state.rubricChecks[r.id]).length;

      const penToolsHtml =
        mode === 'pen'
          ? `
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
              <button type="button" class="btn btn-xs" data-pad-undo="${sq.id}">↩️ 취소</button>
              <button type="button" class="btn btn-xs" data-pad-clear="${sq.id}">🗑️ 지우기</button>
              <button type="button" class="btn btn-xs" data-pad-expand="${sq.id}">➕ 칸 늘리기</button>
              <button type="button" class="btn btn-xs ${state.penOnly ? 'btn-accent' : ''}" data-pen-only
                title="켜면 손가락 터치는 스크롤만 되고 펜으로만 필기됩니다">
                ${state.penOnly ? '🖋️ 펜 전용 ON' : '👆 펜+터치'}
              </button>
            </div>
          `
          : '';

      const editorHtml =
        mode === 'pen'
          ? `
            <div class="handwriting-wrap">
              <canvas class="handwriting-canvas" data-pad-id="${sq.id}"></canvas>
            </div>
            <div class="editor-meta">
              <span>필기 획수: <strong id="stroke-count-${sq.id}">${strokeCount}</strong>획 (자동 저장)</span>
              <span>루브릭 체크: <strong>${checkedCount}/${(sq.rubric || []).length}</strong></span>
            </div>
          `
          : `
            <textarea class="essay-editor" data-answer-id="${sq.id}" placeholder="여기에 시험지 답안처럼 논리 흐름·수식·키워드를 직접 써보세요. (종이에 손풀이한 뒤 아래 힌트/루브릭으로 바로 채점해도 됩니다)">${savedText.replace(/</g, '&lt;')}</textarea>
            <div class="editor-meta">
              <span>작성 분량: <strong id="char-count-${sq.id}">${savedText.length}</strong>자 (자동 저장)</span>
              <span>루브릭 체크: <strong>${checkedCount}/${(sq.rubric || []).length}</strong></span>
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

          ${editorHtml}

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
          </div>

          ${
            hintSet.has(1)
              ? `<div class="hint-box"><div class="chip-list">${(sq.hintKeywords || [])
                  .map((k) => `<span class="chip">${k}</span>`)
                  .join('')}</div></div>`
              : ''
          }
          ${
            hintSet.has(2)
              ? `<div class="hint-box"><strong>인과 흐름 뼈대:</strong><br />${formatRichText(sq.hintLogicFlow)}</div>`
              : ''
          }
          ${
            hintSet.has(3)
              ? `<div class="hint-box model-answer"><strong>[만점 장문 모범답안]</strong><br /><br />${formatRichText(sq.modelAnswer)}</div>`
              : ''
          }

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

  container.innerHTML = `
    <div class="major-nav">${navHtml}</div>
    ${
      curImg
        ? `
      <div class="exam-images-box">
        <div class="exam-images-header">
          <div>
            <span class="badge badge-primary">${activeMajor.badge}</span>
            <strong> 시험지 제시 그래프 (${imgs.length}장 중 ${imgIdx + 1}) — 클릭 시 확대</strong>
          </div>
          <div class="image-tabs">${imgTabsHtml}</div>
        </div>
        ${curImg.slideWarning ? `<div class="alert-warn">⚠️ ${curImg.slideWarning}</div>` : ''}
        <div class="exam-image-stage">
          <img src="./images/${curImg.file}" alt="${curImg.title}" id="active-exam-img" />
        </div>
      </div>
    `
        : ''
    }
    ${subHtml}
  `;

  container.querySelectorAll('[data-major-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeMajorId = btn.dataset.majorId;
      saveState(state);
      renderExamTab();
    });
  });

  container.querySelectorAll('[data-img-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeImageIndexByMajor[activeMajor.id] = Number(btn.dataset.imgIdx);
      renderExamTab();
    });
  });

  const activeImgEl = byId('active-exam-img');
  if (activeImgEl && curImg) {
    activeImgEl.addEventListener('click', () => openLightbox(curImg));
  }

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
        if (drawing.strokes.length === 0 && drawing.height === 340) {
          delete state.drawings[id];
        } else {
          state.drawings[id] = drawing;
        }
        saveState(state);
        const cnt = byId(`stroke-count-${id}`);
        if (cnt) cnt.textContent = String(drawing.strokes.length);
        renderSummaryStrip();
      },
    });
    activePads.set(id, pad);
  });

  container.querySelectorAll('[data-mode-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.inputModes) state.inputModes = {};
      state.inputModes[btn.dataset.modeId] = btn.dataset.mode;
      saveState(state);
      renderExamTab();
    });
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
      saveState(state);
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

  container.querySelectorAll('[data-pad-expand]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activePads.get(btn.dataset.padExpand)?.expandHeight(200);
    });
  });

  container.querySelectorAll('[data-answer-id]').forEach((ta) => {
    ta.addEventListener('input', () => {
      const id = ta.dataset.answerId;
      state.answers[id] = ta.value;
      saveState(state);
      const cnt = byId(`char-count-${id}`);
      if (cnt) cnt.textContent = String(ta.value.length);
      renderSummaryStrip();
    });
  });

  container.querySelectorAll('[data-bookmark-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.bookmarkId;
      if (state.bookmarks.includes(id)) {
        state.bookmarks = state.bookmarks.filter((x) => x !== id);
      } else {
        state.bookmarks.push(id);
      }
      saveState(state);
      renderSummaryStrip();
      renderExamTab();
    });
  });

  container.querySelectorAll('[data-hint-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.hintId;
      const lvl = Number(btn.dataset.hintLevel);
      if (!revealedHints[id]) revealedHints[id] = new Set();
      if (revealedHints[id].has(lvl)) revealedHints[id].delete(lvl);
      else revealedHints[id].add(lvl);
      renderExamTab();
    });
  });

  container.querySelectorAll('[data-rubric-id]').forEach((chk) => {
    chk.addEventListener('change', () => {
      state.rubricChecks[chk.dataset.rubricId] = chk.checked;
      saveState(state);
      renderSummaryStrip();
      renderExamTab();
    });
  });
}

function renderDerivationsTab() {
  const container = byId('tab-derivations');
  const html = (examData.derivations || [])
    .map((d) => {
      const isDone = state.derivationDone.includes(d.id);
      const shown = derivationStepsShown[d.id] || 0;
      const totalSteps = (d.steps || []).length + 1; // +1 for final formula & meaning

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
          ${stepsHtml}
          ${finalHtml}
          <div class="hint-controls">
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

  container.querySelectorAll('[data-deriv-next]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.derivNext;
      derivationStepsShown[id] = (derivationStepsShown[id] || 0) + 1;
      renderDerivationsTab();
    });
  });
  container.querySelectorAll('[data-deriv-all]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.derivAll;
      const item = (examData.derivations || []).find((x) => x.id === id);
      derivationStepsShown[id] = (item?.steps?.length || 0) + 1;
      renderDerivationsTab();
    });
  });
  container.querySelectorAll('[data-deriv-reset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      derivationStepsShown[btn.dataset.derivReset] = 0;
      renderDerivationsTab();
    });
  });
  container.querySelectorAll('[data-deriv-done]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.derivDone;
      if (state.derivationDone.includes(id)) {
        state.derivationDone = state.derivationDone.filter((x) => x !== id);
      } else {
        state.derivationDone.push(id);
      }
      saveState(state);
      renderSummaryStrip();
      renderDerivationsTab();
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
  const items = getReviewSubQuestions();
  if (items.length === 0) {
    container.innerHTML = `
      <div class="card">
        <h3>🎯 약점 · 놓친 루브릭 없음</h3>
        <p class="muted">실전 시험지 쓰기 탭에서 문항을 북마크하거나, 자가 채점 루브릭 중 빠뜨린 항목이 생기면 이곳에 자동으로 모입니다.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = items
    .map(({ mq, sq, isBookmarked, checkedCount, totalRubric }) => {
      const missed = (sq.rubric || []).filter((r) => !state.rubricChecks[r.id]);
      return `
        <article class="card">
          <div class="subq-head">
            <div class="badge-row">
              <span class="badge badge-primary">대문항 ${mq.number} · 세부 ${sq.label}</span>
              ${isBookmarked ? '<span class="badge badge-warn">★ 북마크</span>' : ''}
              <span class="badge badge-danger">달성 ${checkedCount}/${totalRubric}</span>
            </div>
            <button type="button" class="btn btn-xs btn-primary" data-rev-jump="${mq.id}">해당 문제로 이동 →</button>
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
                  <input type="checkbox" data-rev-rubric="${r.id}" />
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

  container.querySelectorAll('[data-rev-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeMajorId = btn.dataset.revJump;
      switchTab('exam');
    });
  });
  container.querySelectorAll('[data-rev-rubric]').forEach((chk) => {
    chk.addEventListener('change', () => {
      state.rubricChecks[chk.dataset.revRubric] = chk.checked;
      saveState(state);
      renderSummaryStrip();
      renderReviewTab();
    });
  });
}

function switchTab(tabName) {
  state.activeTab = tabName;
  saveState(state);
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
    byId('cheatsheet-title').textContent = '⚠️ 이정우 교수님 0점 방지 5계명 & 기말 함정';
    byId('cheatsheet-body').innerHTML = `
      <h4>🚨 절대 0점 방지 5계명 (중간 채점 비고 29명분 기반)</h4>
      <ul>${(cs.zeroPointRules || []).map((x) => `<li>${x}</li>`).join('')}</ul>
      <h4>🔥 기말고사 단골 함정 6선</h4>
      <ul>${(cs.commonTraps || []).map((x) => `<li>${x}</li>`).join('')}</ul>
    `;
    byId('cheatsheet-modal').showModal();
  });
  byId('tablet-btn')?.addEventListener('click', async () => {
    byId('cheatsheet-title').textContent = '📱 태블릿(아이패드 · 갤럭시탭) 연결 안내';
    let urlsHtml = '<p class="muted">같은 Wi-Fi에 연결된 PC 주소 확인 중...</p>';
    try {
      const resp = await fetch('/__server_info', { cache: 'no-store' });
      const info = await resp.json();
      if (Array.isArray(info.lanUrls) && info.lanUrls.length > 0) {
        urlsHtml = `
          <div class="hint-box">
            <strong>태블릿 브라우저(Safari / Chrome) 주소창에 아래 주소를 입력하세요:</strong>
            <ul style="margin:8px 0 0 18px;">
              ${info.lanUrls.map((u) => `<li><code style="font-size:1.05rem;font-weight:700;">${u}</code></li>`).join('')}
            </ul>
          </div>
        `;
      } else {
        urlsHtml = '<div class="alert-warn">Wi-Fi/네트워크 IP를 찾지 못했습니다. PC가 Wi-Fi에 연결되어 있는지 확인하세요.</div>';
      }
    } catch {
      urlsHtml = '<div class="alert-warn">서버 정보를 불러오지 못했습니다.</div>';
    }
    byId('cheatsheet-body').innerHTML = `
      <ol style="margin-top:0;padding-left:20px;">
        <li>PC와 태블릿이 <strong>같은 Wi-Fi</strong>에 연결되어 있어야 합니다.</li>
        <li>PC에서 <strong>앱실행.bat</strong> 창을 닫지 말고 켜둔 상태로 둡니다.</li>
        <li>태블릿에서 아래 주소를 열어 <strong>펜 필기</strong>를 시작하세요.</li>
      </ol>
      ${urlsHtml}
      <p class="muted" style="margin-top:12px;">※ 만약 태블릿에서 접속이 안 되면 Windows 방화벽 팝업에서 '액세스 허용'을 눌러주세요. 필기 내용은 각 기기 브라우저에 자동 저장됩니다.</p>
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
    saveState(state);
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
