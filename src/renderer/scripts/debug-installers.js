/**
 * Executar › Instalar Depuradores Adicionais… — detecta Node.js, tsx/ts-node, Python e
 * debugpy e mostra como instalar o que falta (comandos por sistema, copiáveis), com
 * botão para rodar no terminal integrado. Nada é executado sem o clique do usuário.
 */

import { lucideIcon } from './lucide.js';
import { toast } from './toast.js';

const State = window.AgzosState;

/** Comandos de instalação por item e sistema (puro: exportado para testes). */
export const INSTALL_COMMANDS = {
  node: {
    win32: ['winget install OpenJS.NodeJS.LTS'],
    darwin: ['brew install node'],
    linux: ['sudo apt install -y nodejs npm', 'sudo dnf install -y nodejs npm'],
  },
  tsx: {
    win32: ['npm install --save-dev tsx'],
    darwin: ['npm install --save-dev tsx'],
    linux: ['npm install --save-dev tsx'],
  },
  python: {
    win32: ['winget install Python.Python.3.12'],
    darwin: ['brew install python'],
    linux: ['sudo apt install -y python3 python3-pip', 'sudo dnf install -y python3 python3-pip'],
  },
  debugpy: {
    win32: ['py -m pip install --user debugpy'],
    darwin: ['python3 -m pip install --user debugpy'],
    linux: ['python3 -m pip install --user debugpy'],
  },
};

const OS_LABELS = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function btn(label, icon, onClick, cls = 'dbg-inst-btn') {
  const b = el('button', cls);
  b.type = 'button';
  if (icon) b.append(lucideIcon(icon, { size: 14, strokeWidth: 1.8 }));
  b.append(el('span', null, label));
  b.addEventListener('click', onClick);
  return b;
}

export async function openInstallers() {
  document.getElementById('debug-installers')?.remove();
  const overlay = el('div', 'git-dialog-overlay dbg-inst-overlay');
  overlay.id = 'debug-installers';
  const dlg = el('div', 'git-dialog dbg-inst');
  dlg.setAttribute('role', 'dialog');
  dlg.setAttribute('aria-modal', 'true');
  dlg.setAttribute('aria-labelledby', 'dbg-inst-title');
  const head = el('div', 'git-dialog-head');
  const ic = el('span', 'git-dialog-icon');
  ic.append(lucideIcon('bug-play', { size: 18, strokeWidth: 1.8 }));
  const h = el('h2', 'git-dialog-title', 'Instalar Depuradores Adicionais');
  h.id = 'dbg-inst-title';
  head.append(ic, h);
  const desc = el('p', 'git-dialog-desc', 'O Agzos Code usa os programas instalados no seu computador. Veja o que foi encontrado e como instalar o que falta.');
  let os = ['win32', 'darwin', 'linux'].includes(State.platform) ? State.platform : 'linux';
  const tabs = el('div', 'dbg-inst-os');
  tabs.setAttribute('role', 'tablist');
  const body = el('div', 'dbg-inst-body');
  body.append(el('div', 'dbg-muted', 'Verificando…'));
  const foot = el('div', 'git-dialog-actions');
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  document.addEventListener('keydown', onKey, true);
  foot.append(btn('Verificar Novamente', 'refresh-cw', () => load(), 'git-btn git-btn-ghost'), btn('Fechar', null, close, 'git-btn git-btn-primary'));
  dlg.append(head, desc, tabs, body, foot);
  overlay.append(dlg);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  document.body.append(overlay);

  for (const k of Object.keys(OS_LABELS)) {
    const t = btn(OS_LABELS[k], null, () => { os = k; renderTabs(); render(); }, 'dbg-inst-tab');
    t.dataset.os = k;
    t.setAttribute('role', 'tab');
    tabs.append(t);
  }
  function renderTabs() {
    for (const t of tabs.children) {
      t.classList.toggle('active', t.dataset.os === os);
      t.setAttribute('aria-selected', String(t.dataset.os === os));
    }
  }
  renderTabs();

  let info = null;
  async function load() {
    body.textContent = '';
    body.append(el('div', 'dbg-muted', 'Verificando…'));
    try { info = await window.agzos.debug.detect(); } catch (e) { info = { error: e.message }; }
    render();
  }

  function item({ id, title, found, detail, purpose, cmdKey, extra }) {
    const card = el('section', `dbg-inst-item${found ? ' found' : ''}`);
    card.dataset.item = id;
    const top = el('div', 'dbg-inst-top');
    const badge = el('span', `dbg-inst-badge ${found ? 'ok' : 'missing'}`);
    badge.append(lucideIcon(found ? 'check' : 'circle-alert', { size: 14, strokeWidth: 2 }), el('span', null, found ? 'Instalado' : 'Não encontrado'));
    top.append(el('h3', 'dbg-inst-name', title), badge);
    card.append(top, el('p', 'dbg-inst-purpose', purpose));
    if (detail) card.append(el('p', 'dbg-inst-detail', detail));
    if (!found && cmdKey) {
      for (const cmd of INSTALL_COMMANDS[cmdKey][os]) {
        const row = el('div', 'dbg-inst-cmd');
        row.append(el('code', null, cmd));
        row.append(btn('Copiar', 'copy', async () => {
          try { await navigator.clipboard.writeText(cmd); toast('Comando copiado.', 'success', 1200); } catch { toast('Não foi possível copiar.', 'error'); }
        }));
        if (os === State.platform) {
          row.append(btn('Executar no Terminal', 'terminal', async () => {
            close();
            const t = await import('./terminal.js');
            await t.runInTerminal(cmd, { newTerminal: true });
          }));
        }
        card.append(row);
      }
    }
    if (extra) card.append(el('p', 'dbg-inst-note', extra));
    return card;
  }

  function render() {
    body.textContent = '';
    if (!info) return;
    if (info.error) { body.append(el('p', 'dbg-error', `Falha ao detectar: ${info.error}`)); return; }
    const p = info.project || {};
    body.append(
      item({
        id: 'node', title: 'Node.js', found: !!info.node?.installed, cmdKey: 'node',
        detail: info.node?.installed ? `${info.node.version} — ${info.node.path}` : null,
        purpose: 'Depura e executa JavaScript e TypeScript (F5 / Ctrl+F5).',
        extra: info.node?.installed ? null : 'Depois de instalar, feche e abra o Agzos Code para ele enxergar o novo PATH. Download: nodejs.org',
      }),
      item({
        id: 'tsx', title: 'tsx (TypeScript no projeto)', found: !!(p.tsx || p.tsNode), cmdKey: 'tsx',
        detail: p.tsx ? 'tsx encontrado em node_modules.' : p.tsNode ? 'ts-node encontrado em node_modules.' : null,
        purpose: 'Roda arquivos .ts direto, com source maps. Opcional no Node.js 22.18+ (que remove os tipos sozinho).',
        extra: State.workspaceRoot ? 'O comando instala na pasta aberta (rode no terminal da pasta do projeto).' : 'Abra a pasta do projeto antes de instalar.',
      }),
      item({
        id: 'python', title: 'Python', found: !!info.python?.installed, cmdKey: 'python',
        detail: info.python?.installed ? `${info.python.version} — ${info.python.path}` : null,
        purpose: 'Executa arquivos .py (Ctrl+F5) com a saída no Console de Depuração.',
        extra: info.python?.installed ? null : 'Download: python.org',
      }),
      item({
        id: 'debugpy', title: 'debugpy (depurador Python)', found: !!info.python?.debugpy?.installed, cmdKey: 'debugpy',
        detail: info.python?.debugpy?.installed ? `Versão ${info.python.debugpy.version}` : null,
        purpose: 'Depurador oficial do Python (o mesmo do VS Code).',
        extra: 'A depuração passo a passo de Python ainda não está integrada ao Agzos Code: hoje o F5 em .py executa sem depuração. '
          + 'Com o debugpy instalado você já pode anexar outra ferramenta (python -m debugpy --listen 5678 --wait-for-client arquivo.py).',
      }),
    );
  }
  await load();
  dlg.querySelector('.git-btn-primary')?.focus();
}
