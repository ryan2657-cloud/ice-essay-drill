function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderLatexPiece(tex, displayMode) {
  if (globalThis.katex && typeof globalThis.katex.renderToString === 'function') {
    try {
      return globalThis.katex.renderToString(tex, {
        displayMode,
        throwOnError: false,
      });
    } catch {
      // fallback below
    }
  }
  return displayMode
    ? `<div class="math-block"><code>${escapeHtml(tex)}</code></div>`
    : `<code>${escapeHtml(tex)}</code>`;
}

export function formatRichText(text) {
  if (!text) return '';
  const blocks = [];
  let src = String(text).replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => {
    const token = `__MATH_BLOCK_${blocks.length}__`;
    blocks.push(`<div class="math-block">${renderLatexPiece(tex.trim(), true)}</div>`);
    return token;
  });

  src = src.replace(/\$([^$\n]+?)\$/g, (_, tex) => {
    const token = `__MATH_BLOCK_${blocks.length}__`;
    blocks.push(renderLatexPiece(tex.trim(), false));
    return token;
  });

  let html = escapeHtml(src)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br />');

  blocks.forEach((rendered, idx) => {
    html = html.replace(`__MATH_BLOCK_${idx}__`, rendered);
  });
  return html;
}
