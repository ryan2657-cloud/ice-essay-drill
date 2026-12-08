const DEFAULT_HEIGHT = 340;
const MIN_HEIGHT = 220;
const MAX_HEIGHT = 1600;

export const PEN_COLORS = [
  { id: 'ink', label: '검정', value: '#0f172a', darkValue: '#e2e8f0' },
  { id: 'blue', label: '파랑', value: '#1d4ed8', darkValue: '#60a5fa' },
  { id: 'red', label: '빨강', value: '#b91c1c', darkValue: '#f87171' },
];

export const PEN_WIDTHS = [
  { id: 'thin', label: '얇게', value: 1.6 },
  { id: 'normal', label: '보통', value: 2.4 },
  { id: 'thick', label: '굵게', value: 3.8 },
];

function resolveStrokeColor(rawColor, isDark) {
  const match = PEN_COLORS.find((c) => c.value === rawColor || c.darkValue === rawColor);
  if (match) return isDark ? match.darkValue : match.value;
  return rawColor || (isDark ? '#e2e8f0' : '#0f172a');
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

export function drawStroke(ctx, stroke, isDark = false) {
  const pts = stroke?.points;
  if (!pts || pts.length === 0) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.eraser) {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.fillStyle = 'rgba(0,0,0,1)';
  } else {
    ctx.globalCompositeOperation = 'source-over';
    const color = resolveStrokeColor(stroke.color, isDark);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
  }

  const baseWidth = stroke.eraser ? Math.max(10, (stroke.width || 2.4) * 5) : stroke.width || 2.4;

  if (pts.length === 1) {
    const [x, y, p = 0.5] = pts[0];
    const r = (baseWidth * (stroke.eraser ? 1 : 0.75 + 0.5 * p)) / 2;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.8, r), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Average pressure for smooth continuous curve without segment seams
  let avgPressure = 0;
  for (const pt of pts) avgPressure += pt[2] ?? 0.5;
  avgPressure /= pts.length;
  ctx.lineWidth = stroke.eraser ? baseWidth : baseWidth * (0.75 + 0.5 * avgPressure);

  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i += 1) {
    const midX = (pts[i][0] + pts[i + 1][0]) / 2;
    const midY = (pts[i][1] + pts[i + 1][1]) / 2;
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last[0], last[1]);
  ctx.stroke();
  ctx.restore();
}

export function renderAllStrokes(canvas, strokes, isDark = false) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const cssW = canvas.clientWidth || 600;
  const cssH = canvas.clientHeight || DEFAULT_HEIGHT;
  const targetW = Math.max(1, Math.round(cssW * dpr));
  const targetH = Math.max(1, Math.round(cssH * dpr));

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  for (const stroke of strokes || []) {
    drawStroke(ctx, stroke, isDark);
  }
}

export function attachHandwritingPad({
  canvas,
  initialDrawing,
  getTool,
  getPenOnly,
  isDarkTheme,
  onChange,
}) {
  const drawing = {
    height: Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, initialDrawing?.height || DEFAULT_HEIGHT)),
    strokes: Array.isArray(initialDrawing?.strokes) ? initialDrawing.strokes.map((s) => ({ ...s, points: [...s.points] })) : [],
  };

  canvas.style.height = `${drawing.height}px`;

  const syncTouchAction = () => {
    canvas.style.touchAction = getPenOnly() ? 'pan-y' : 'none';
  };
  syncTouchAction();

  const redraw = () => {
    syncTouchAction();
    renderAllStrokes(canvas, drawing.strokes, isDarkTheme());
  };

  let activePointerId = null;
  let activeStroke = null;

  const toLocalPoint = (ev) => {
    const rect = canvas.getBoundingClientRect();
    const x = round1(Math.max(0, Math.min(rect.width, ev.clientX - rect.left)));
    const y = round1(Math.max(0, Math.min(rect.height, ev.clientY - rect.top)));
    const pressure = ev.pointerType === 'pen' && ev.pressure > 0 ? round2(ev.pressure) : 0.5;
    return [x, y, pressure];
  };

  const handlePointerDown = (ev) => {
    if (!ev.isPrimary || ev.button === 2) return;
    if (getPenOnly() && ev.pointerType === 'touch') {
      return; // Allow finger scrolling when pen-only mode is active
    }

    ev.preventDefault();
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      // ignore if unsupported
    }

    const tool = getTool();
    const isStylusEraser = ev.pointerType === 'pen' && (ev.button === 5 || (ev.buttons & 32) === 32);
    const eraser = Boolean(tool.eraser || isStylusEraser);

    activePointerId = ev.pointerId;
    activeStroke = {
      color: tool.color || PEN_COLORS[0].value,
      width: tool.width || PEN_WIDTHS[1].value,
      eraser,
      points: [toLocalPoint(ev)],
    };

    const ctx = canvas.getContext('2d');
    if (ctx) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawStroke(ctx, activeStroke, isDarkTheme());
    }
  };

  const handlePointerMove = (ev) => {
    if (ev.pointerId !== activePointerId || !activeStroke) return;
    ev.preventDefault();

    const events = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [ev];
    const samples = events.length > 0 ? events : [ev];
    let added = false;

    for (const sample of samples) {
      const pt = toLocalPoint(sample);
      const prev = activeStroke.points[activeStroke.points.length - 1];
      const dx = pt[0] - prev[0];
      const dy = pt[1] - prev[1];
      if (dx * dx + dy * dy >= 0.8) {
        activeStroke.points.push(pt);
        added = true;
      }
    }

    if (added) {
      renderAllStrokes(canvas, [...drawing.strokes, activeStroke], isDarkTheme());
    }
  };

  const finishStroke = (ev) => {
    if (ev.pointerId !== activePointerId || !activeStroke) return;
    try {
      if (canvas.hasPointerCapture(ev.pointerId)) {
        canvas.releasePointerCapture(ev.pointerId);
      }
    } catch {
      // ignore
    }

    drawing.strokes.push(activeStroke);
    activePointerId = null;
    activeStroke = null;
    redraw();
    onChange(drawing);
  };

  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerup', finishStroke);
  canvas.addEventListener('pointercancel', finishStroke);

  let resizeObserver = null;
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => redraw());
    resizeObserver.observe(canvas);
  }

  requestAnimationFrame(redraw);

  return {
    undo() {
      if (drawing.strokes.length === 0) return false;
      drawing.strokes.pop();
      redraw();
      onChange(drawing);
      return true;
    },
    clear() {
      if (drawing.strokes.length === 0) return false;
      drawing.strokes = [];
      redraw();
      onChange(drawing);
      return true;
    },
    expandHeight(delta = 200) {
      drawing.height = Math.min(MAX_HEIGHT, drawing.height + delta);
      canvas.style.height = `${drawing.height}px`;
      redraw();
      onChange(drawing);
      return drawing.height;
    },
    redraw,
    destroy() {
      resizeObserver?.disconnect();
    },
  };
}
