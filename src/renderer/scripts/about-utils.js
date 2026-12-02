/**
 * Sobre o Agzos Code: funções puras do modal (about-modal.js).
 */

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "2026-12-03" → "3 de dezembro de 2026" (vazio se a data não for ISO). */
export function formatReleaseDate(iso) {
  const m = typeof iso === 'string' ? iso.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
  if (!m) return '';
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return '';
  return `${Number(m[3])} de ${month} de ${m[1]}`;
}

/**
 * Texto de "Copiar informações" (para colar num pedido de suporte).
 * A pasta de dados fica de fora: o caminho costuma ter o nome do usuário.
 */
export function formatSupportText(info = {}) {
  const extra = [info.channel, info.releaseDate].filter(Boolean).join(', ');
  const lines = [`${info.name || 'Agzos Code'} ${info.version || ''}${extra ? ` (${extra})` : ''}`.trim()];
  const rows = [
    ['Electron', info.electron], ['Chromium', info.chrome], ['Node.js', info.node],
    ['V8', info.v8], ['Monaco', info.monaco], ['Sistema', info.os],
  ];
  for (const [label, value] of rows) if (value) lines.push(`${label}: ${value}`);
  return lines.join('\n');
}

/** Aviso do updater (update:notice) → { tone, text } para a linha de status do modal. */
export function updateStatusFor(notice = {}) {
  const v = notice.version ? ` ${notice.version}` : '';
  switch (notice.type) {
    case 'not-available': return { tone: 'ok', text: 'Você já está na versão mais recente.' };
    case 'available': return { tone: 'busy', text: `Baixando a versão${v}…` };
    case 'progress': return { tone: 'busy', text: `Baixando a atualização: ${Math.round(Number(notice.percent) || 0)}%` };
    case 'ready': return { tone: 'ok', text: `A versão${v} foi baixada. Reinicie o app para instalar.` };
    case 'manual-download': return { tone: 'info', text: `A versão${v} está disponível para download em code.rsolutionsbr.com.` };
    case 'error': return { tone: 'error', text: `Não foi possível verificar: ${notice.message || 'erro desconhecido'}` };
    default: return null;
  }
}
