/**
 * Search — busca textual simples recursiva em arquivos da workspace aberta.
 * Limitado a 5MB por arquivo e primeiros 200 hits para não travar a UI.
 */

import { openFile } from './editor.js';
import { workspaceRelative } from './workspace-utils.js';

const State = window.AgzosState;
const MAX_HITS = 200;
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'out', '.cache', '.next', '.nuxt', 'coverage', 'build', 'dist-electron']);

let debounceTimer = null;

export function setupSearch() {
  const input = document.getElementById('search-text');
  const results = document.getElementById('search-results');
  if (!input) return;

  input.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => runSearch(input.value, results), 250);
  });
}

async function runSearch(query, resultsHost) {
  resultsHost.innerHTML = '';
  if (!query || query.length < 2) {
    resultsHost.innerHTML = '<p class="hint">Digite ao menos 2 caracteres.</p>';
    return;
  }
  if (!State.workspaceRoot) {
    resultsHost.innerHTML = '<p class="hint">Abra uma pasta primeiro.</p>';
    return;
  }
  const hits = [];
  // Workspace com várias pastas: busca em todas, na ordem do workspace.
  for (const root of searchRoots()) {
    if (hits.length >= MAX_HITS) break;
    if (!(await searchRoot(root, query, hits, resultsHost))) return;
  }

  if (hits.length === 0) {
    resultsHost.innerHTML = '<p class="hint">Nenhum resultado.</p>';
    return;
  }
  for (const h of hits) {
    const div = document.createElement('div');
    div.className = 'search-hit';
    const f = document.createElement('div'); f.className = 'file'; f.textContent = `${shortPath(h.file)}:${h.line}`;
    const t = document.createElement('div'); t.className = 'line'; t.textContent = h.text;
    div.appendChild(f); div.appendChild(t);
    div.addEventListener('click', async () => {
      await openFile(h.file);
      // Tenta ir até a linha (best-effort)
      const ed = window.AgzosEditor?.getActiveEditor?.();
      if (ed) {
        setTimeout(() => ed.revealLineInCenter(h.line), 50);
        setTimeout(() => ed.setPosition({ lineNumber: h.line, column: 1 }), 80);
      }
    });
    resultsHost.appendChild(div);
  }
  if (hits.length === MAX_HITS) {
    const more = document.createElement('p');
    more.className = 'hint';
    more.textContent = `Mostrando primeiros ${MAX_HITS} resultados. Refine a busca para mais.`;
    resultsHost.appendChild(more);
  }
}

/** Busca numa pasta do workspace e acumula em `hits`. → false se falhou (mensagem já exibida). */
async function searchRoot(root, query, hits, resultsHost) {
  // Pasta remota: a busca roda no host (rg --json ou grep -rIn) — ipc/fs.js fs:searchText.
  if (String(root).startsWith('ssh://')) {
    resultsHost.innerHTML = '<p class="hint">Buscando no host…</p>';
    try {
      const res = await window.agzos.fs.searchText(root, query, { max: MAX_HITS - hits.length });
      hits.push(...(res?.hits || []));
    } catch (e) {
      resultsHost.innerHTML = '';
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = `Falha na busca remota: ${e.message}`;
      resultsHost.appendChild(p);
      return false;
    }
    resultsHost.innerHTML = '';
    return true;
  }
  await walk(root, async (filePath, stat) => {
    if (hits.length >= MAX_HITS) return;
    if (stat.size > MAX_FILE_SIZE || stat.isDirectory) return;
    if (!isTexty(filePath)) return;
    try {
      const { content } = await window.agzos.fs.readFile(filePath);
      const lines = content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes(query)) {
          hits.push({ file: filePath, line: i + 1, text: lines[i].trim().slice(0, 200) });
          if (hits.length >= MAX_HITS) return;
        }
      }
    } catch {}
  });
  return true;
}

async function walk(dir, onFile, depth = 0) {
  if (depth > 8) return;
  let entries;
  try { entries = await window.agzos.fs.readDir(dir); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.') && e.name !== '.gitignore') continue;
    if (SKIP_DIRS.has(e.name)) continue;
    if (e.isDirectory) {
      await walk(e.path, onFile, depth + 1);
    } else {
      let stat;
      try { stat = await window.agzos.fs.stat(e.path); } catch { continue; }
      await onFile(e.path, stat);
    }
  }
}

function isTexty(p) {
  const ext = p.split('.').pop().toLowerCase();
  const textExts = new Set(['js','jsx','ts','tsx','mjs','cjs','json','md','txt','html','css','scss','less','py','rb','go','rs','java','php','sh','bash','zsh','yml','yaml','toml','xml','svg','vue','svelte','env','conf','ini','log','sql','c','h','cpp','hpp','cc','cs','lock','gitignore']);
  return textExts.has(ext);
}

function searchRoots() {
  const folders = Array.isArray(State.workspaceFolders) && State.workspaceFolders.length
    ? State.workspaceFolders.map((f) => f.path)
    : [State.workspaceRoot];
  return folders.filter(Boolean);
}

function shortPath(p) {
  if (!State.workspaceRoot) return p;
  if (Array.isArray(State.workspaceFolders) && State.workspaceFolders.length > 1) {
    return workspaceRelative(State.workspaceFolders, p, { caseInsensitive: State.platform === 'win32' });
  }
  return p.startsWith(State.workspaceRoot) ? p.slice(State.workspaceRoot.length).replace(/^[\\/]/, '') : p;
}
