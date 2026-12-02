/**
 * Abas de visualização: monta o visualizador certo dentro da camada .viewer-host
 * do grupo de editor (sobre o Monaco). O editor chama showViewer/hideViewer.
 *
 * file: { path, viewer, size, mtime } — viewer ∈ image|video|audio|pdf|sheet|
 *       docx|external|binary|md-preview
 * ctx:  { openAsText(path), previewSide(path), getText(path) }
 */

import { el, fallbackScreen } from './common.js';
import { renderImage } from './image.js';
import { renderMedia } from './media.js';
import { renderPdf } from './pdf.js';
import { renderSheet } from './sheet.js';
import { renderMarkdownViewer } from './markdown-view.js';
import { renderDocx } from './docx.js';
import { documentEngine } from './detect.js';

// Cada grupo de editor tem a sua camada (.viewer-host); sem host explícito vale
// o #viewer-host (grupo focado).
const mounted = new WeakMap(); // host → { path, dispose }

function host(target) {
  if (target) return target;
  let h = document.getElementById('viewer-host');
  if (!h) {
    h = el('div', { id: 'viewer-host', class: 'viewer-host' });
    h.hidden = true;
    document.getElementById('editor-host')?.append(h);
  }
  return h;
}

function build(file, ctx) {
  switch (file.viewer) {
    case 'image': return renderImage(file, ctx);
    case 'video':
    case 'audio': return renderMedia(file, ctx, file.viewer);
    case 'pdf': return renderPdf(file, ctx);
    case 'sheet': return renderSheet(file, ctx);
    case 'md-preview': return renderMarkdownViewer(file, ctx);
    case 'docx':
      if (documentEngine(file.path) === 'docx') return renderDocx(file, ctx);
      return {
        element: fallbackScreen(file, ctx, {
          title: 'Formato sem pré-visualização',
          detail: 'Documentos .doc/.odt/.rtf ainda não são renderizados aqui. Abra no app padrão.',
          icon: 'file-text',
        }),
      };
    case 'binary': return {
      element: fallbackScreen(file, ctx, {
        kind: 'binary',
        title: 'Arquivo binário',
        detail: 'Este arquivo não parece ser texto. Abrir no editor pode mostrar caracteres ilegíveis — e salvar pode corrompê-lo.',
        icon: 'binary',
        allowText: true,
        textLabel: 'Abrir mesmo assim como texto',
      }),
    };
    default: return { element: fallbackScreen(file, ctx, {}) };
  }
}

export function showViewer(file, ctx, target) {
  const h = host(target);
  hideViewer(h);
  const view = build(file, ctx);
  h.replaceChildren(view.element);
  h.hidden = false;
  h.dataset.viewer = file.viewer;
  mounted.set(h, { path: file.path, dispose: view.dispose });
}

export function hideViewer(target) {
  const h = target || document.getElementById('viewer-host');
  if (!h) return;
  const current = mounted.get(h);
  try { current?.dispose?.(); } catch { /* ignora */ }
  mounted.delete(h);
  h.hidden = true;
  h.replaceChildren();
  delete h.dataset.viewer;
}

export function viewerPath(target) {
  const h = target || document.getElementById('viewer-host');
  return (h && mounted.get(h)?.path) || null;
}
