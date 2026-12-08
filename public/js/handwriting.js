export const DEFAULT_HEIGHT = 340;
export const MIN_HEIGHT = 220;
export const MAX_HEIGHT = 1600;
export const HEIGHT_STEP = 200;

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

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function clamp01(n) {
  return Math.max(0, Math.min(1, n));
}

export function drawStroke(ctx, stroke, isDark = false, scaleX = 1, scaleY = 1) {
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
    const x = pts[0][0] * scaleX;
    const y = pts[0][1] * scaleY;
    const p = pts[0][2] ?? 0.5;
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
  ctx.moveTo(pts[0][0] * scaleX, pts[0][1] * scaleY);
  for (let i = 1; i < pts.length - 1; i += 1) {
    const x1 = pts[i][0] * scaleX;
    const y1 = pts[i][1] * scaleY;
    const x2 = pts[i + 1][0] * scaleX;
    const y2 = pts[i + 1][1] * scaleY;
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    ctx.quadraticCurveTo(x1, y1, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last[0] * scaleX, last[1] * scaleY);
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
  normalizedCoords = false,
  autoHeight = false,
}) {
  const drawing = {
    height: Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, initialDrawing?.height || DEFAULT_HEIGHT)),
    ...(normalizedCoords ? { normalized: true } : {}),
    strokes: Array.isArray(initialDrawing?.strokes) ? initialDrawing.strokes.map((s) => ({ ...s, points: [...s.points] })) : [],
  };

  if (!autoHeight) {
    canvas.style.height = `${drawing.height}px`;
  }

  const baseCanvas = document.createElement('canvas');
  let activePointerId = null;
  let activeStroke = null;
  let currentDpr = Math.min(window.devicePixelRatio || 1, 2.5);

  const syncTouchAction = () => {
    canvas.style.touchAction = getPenOnly() ? 'pan-y' : 'none';
  };
  syncTouchAction();

  const getScale = () => {
    if (!normalizedCoords) return [1, 1];
    return [canvas.clientWidth || 1, canvas.clientHeight || 1];
  };

  const rebuildBaseCache = () => {
    if (autoHeight && (canvas.clientWidth === 0 || canvas.clientHeight === 0)) return;
    currentDpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const cssW = canvas.clientWidth || 600;
    const cssH = canvas.clientHeight || drawing.height;
    const targetW = Math.max(1, Math.round(cssW * currentDpr));
    const targetH = Math.max(1, Math.round(cssH * currentDpr));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    if (baseCanvas.width !== targetW || baseCanvas.height !== targetH) {
      baseCanvas.width = targetW;
      baseCanvas.height = targetH;
    }

    const baseCtx = baseCanvas.getContext('2d');
    if (!baseCtx) return;
    baseCtx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
    baseCtx.clearRect(0, 0, cssW, cssH);

    const dark = isDarkTheme();
    const [sx, sy] = getScale();
    for (const stroke of drawing.strokes) {
      drawStroke(baseCtx, stroke, dark, sx, sy);
    }
  };

  const presentWithActive = (strokeToDraw) => {
    if (autoHeight && (canvas.clientWidth === 0 || canvas.clientHeight === 0)) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (baseCanvas.width > 0 && baseCanvas.height > 0) {
      ctx.drawImage(baseCanvas, 0, 0);
    }
    if (strokeToDraw) {
      const [sx, sy] = getScale();
      ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
      drawStroke(ctx, strokeToDraw, isDarkTheme(), sx, sy);
    }
  };

  const redraw = () => {
    syncTouchAction();
    rebuildBaseCache();
    presentWithActive(activeStroke);
  };

  const toLocalPoint = (ev, rectOverride = null) => {
    const rect = rectOverride || canvas.getBoundingClientRect();
    const px = Math.max(0, Math.min(rect.width, ev.clientX - rect.left));
    const py = Math.max(0, Math.min(rect.height, ev.clientY - rect.top));
    const pressure = ev.pointerType === 'pen' && ev.pressure > 0 ? round2(ev.pressure) : 0.5;
    if (normalizedCoords) {
      const nx = rect.width > 0 ? round4(clamp01(px / rect.width)) : 0;
      const ny = rect.height > 0 ? round4(clamp01(py / rect.height)) : 0;
      return [nx, ny, pressure];
    }
    return [round1(px), round1(py), pressure];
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

    presentWithActive(activeStroke);
  };

  const handlePointerMove = (ev) => {
    if (ev.pointerId !== activePointerId || !activeStroke) return;
    ev.preventDefault();

    const rect = canvas.getBoundingClientRect();
    const events = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [ev];
    const samples = events.length > 0 ? events : [ev];
    let added = false;

    for (const sample of samples) {
      const pt = toLocalPoint(sample, rect);
      const prev = activeStroke.points[activeStroke.points.length - 1];
      const dx = normalizedCoords ? (pt[0] - prev[0]) * rect.width : pt[0] - prev[0];
      const dy = normalizedCoords ? (pt[1] - prev[1]) * rect.height : pt[1] - prev[1];
      if (dx * dx + dy * dy >= 2.25) {
        activeStroke.points.push(pt);
        added = true;
      }
    }

    if (added) {
      presentWithActive(activeStroke);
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

  // Guard iPadOS Safari from treating vertical Apple Pencil drags as page scroll
  const isStylusTouch = (ev) =>
    Array.from(ev.touches || []).some((t) => t.touchType === 'stylus');
  const handleTouchGuard = (ev) => {
    if (!getPenOnly() || isStylusTouch(ev)) {
      ev.preventDefault();
    }
  };

  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerup', finishStroke);
  canvas.addEventListener('pointercancel', finishStroke);
  canvas.addEventListener('touchstart', handleTouchGuard, { passive: false });
  canvas.addEventListener('touchmove', handleTouchGuard, { passive: false });

  let resizeObserver = null;
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => redraw());
    resizeObserver.observe(canvas);
  }

  requestAnimationFrame(redraw);

  return {
    getHeight() {
      return drawing.height;
    },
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
    expandHeight(delta = HEIGHT_STEP) {
      drawing.height = Math.min(MAX_HEIGHT, drawing.height + delta);
      canvas.style.height = `${drawing.height}px`;
      redraw();
      onChange(drawing);
      return drawing.height;
    },
    shrinkHeight(delta = HEIGHT_STEP) {
      drawing.height = Math.max(MIN_HEIGHT, drawing.height - delta);
      canvas.style.height = `${drawing.height}px`;
      redraw();
      onChange(drawing);
      return drawing.height;
    },
    redraw,
    destroy() {
      resizeObserver?.disconnect();
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', finishStroke);
      canvas.removeEventListener('pointercancel', finishStroke);
      canvas.removeEventListener('touchstart', handleTouchGuard);
      canvas.removeEventListener('touchmove', handleTouchGuard);
    },
  };
}
