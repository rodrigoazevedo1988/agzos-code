/**
 * Layout do Editor — modelo puro (sem DOM/window), testável em Node.
 *
 * Árvore de grupos de editor, como no VS Code:
 *   Folha: { type: 'group', id }
 *   Ramo:  { type: 'branch', dir: 'row' | 'column', children: [nó…], sizes: [frações que somam 1] }
 *   'row' = filhos lado a lado (colunas); 'column' = filhos empilhados (linhas).
 *
 * As funções nunca alteram a árvore recebida: devolvem uma nova.
 */

export const leaf = (id) => ({ type: 'group', id });

/** Ids dos grupos na ordem visual (esquerda→direita, cima→baixo). */
export function groupIds(node) {
  if (!node) return [];
  if (node.type === 'group') return [node.id];
  return node.children.flatMap(groupIds);
}

const clone = (node) => (node.type === 'group'
  ? { type: 'group', id: node.id }
  : { type: 'branch', dir: node.dir, children: node.children.map(clone), sizes: node.sizes.slice() });

const DIRS = {
  right: { dir: 'row', before: false },
  left: { dir: 'row', before: true },
  down: { dir: 'column', before: false },
  up: { dir: 'column', before: true },
};

/**
 * Divide o grupo `targetId` na direção dada, criando o grupo `newId`.
 * Na mesma orientação do pai vira irmão (o alvo cede metade do espaço);
 * na outra orientação, o alvo vira um ramo [alvo, novo].
 */
export function splitGroup(root, targetId, direction, newId) {
  const spec = DIRS[direction];
  if (!spec || !root) return root;
  const fresh = leaf(newId);
  const pair = (target) => (spec.before ? [fresh, target] : [target, fresh]);

  if (root.type === 'group') {
    if (root.id !== targetId) return root;
    return { type: 'branch', dir: spec.dir, children: pair(leaf(root.id)), sizes: [0.5, 0.5] };
  }

  const walk = (node) => {
    const out = clone(node);
    const idx = out.children.findIndex((c) => c.type === 'group' && c.id === targetId);
    if (idx !== -1) {
      if (out.dir === spec.dir) {
        const half = out.sizes[idx] / 2;
        out.children.splice(spec.before ? idx : idx + 1, 0, fresh);
        out.sizes.splice(idx, 1, half, half);
      } else {
        out.children[idx] = { type: 'branch', dir: spec.dir, children: pair(leaf(targetId)), sizes: [0.5, 0.5] };
      }
      return out;
    }
    out.children = out.children.map((c) => (c.type === 'branch' ? walk(c) : c));
    return out;
  };
  return walk(root);
}

/** Tira o grupo da árvore; ramos com um filho só colapsam. null quando não sobra grupo. */
export function removeGroup(root, id) {
  if (!root) return null;
  if (root.type === 'group') return root.id === id ? null : root;
  const children = [];
  const sizes = [];
  root.children.forEach((c, i) => {
    const next = removeGroup(c, id);
    if (next) { children.push(next); sizes.push(root.sizes[i]); }
  });
  if (!children.length) return null;
  if (children.length === 1) return children[0];
  const total = sizes.reduce((a, b) => a + b, 0) || 1;
  // Ramos aninhados na mesma orientação se fundem com o pai
  const flatC = [];
  const flatS = [];
  children.forEach((c, i) => {
    const share = sizes[i] / total;
    if (c.type === 'branch' && c.dir === root.dir) {
      c.children.forEach((cc, j) => { flatC.push(cc); flatS.push(share * c.sizes[j]); });
    } else {
      flatC.push(c);
      flatS.push(share);
    }
  });
  return { type: 'branch', dir: root.dir, children: flatC, sizes: flatS };
}

/* -------------------------------------------------------------------------- */
/*  Layouts prontos                                                            */
/* -------------------------------------------------------------------------- */
const even = (n) => Array.from({ length: n }, () => 1 / n);
const row = (...children) => ({ type: 'branch', dir: 'row', children, sizes: even(children.length) });
const col = (...children) => ({ type: 'branch', dir: 'column', children, sizes: even(children.length) });

export const PRESETS = [
  { id: 'single', label: 'Único', build: () => leaf(1) },
  { id: 'twoColumns', label: 'Duas Colunas', build: () => row(leaf(1), leaf(2)) },
  { id: 'threeColumns', label: 'Três Colunas', build: () => row(leaf(1), leaf(2), leaf(3)) },
  { id: 'twoRows', label: 'Duas Linhas', build: () => col(leaf(1), leaf(2)) },
  { id: 'threeRows', label: 'Três Linhas', build: () => col(leaf(1), leaf(2), leaf(3)) },
  { id: 'grid', label: 'Grade (2×2)', build: () => col(row(leaf(1), leaf(2)), row(leaf(3), leaf(4))) },
  { id: 'twoRowsRight', label: 'Duas Linhas à Direita', build: () => row(leaf(1), col(leaf(2), leaf(3))) },
  { id: 'twoColumnsBottom', label: 'Duas Colunas Embaixo', build: () => col(leaf(1), row(leaf(2), leaf(3))) },
];

/** Árvore do layout pronto, com ids 1..N nas posições (ordem de preenchimento). */
export function presetLayout(name) {
  const p = PRESETS.find((x) => x.id === name);
  return p ? p.build() : null;
}

function relabel(node, map) {
  if (node.type === 'group') return leaf(map.get(node.id));
  return { ...node, children: node.children.map((c) => relabel(c, map)), sizes: node.sizes.slice() };
}

/**
 * Aplica um layout pronto aos grupos existentes. As posições do layout são
 * preenchidas pelos grupos atuais (na ordem visual); faltando, novos ids vêm de
 * allocId(). Grupos que sobram são juntados no último grupo do layout.
 * → { root, merged: [[deIdSobrando, paraId]…], created: [ids novos] }
 */
export function applyPreset(root, name, allocId) {
  const shape = presetLayout(name);
  if (!shape) return { root, merged: [], created: [] };
  const existing = groupIds(root);
  const slots = groupIds(shape).sort((a, b) => a - b);
  const map = new Map();
  const created = [];
  slots.forEach((slot, i) => {
    if (i < existing.length) map.set(slot, existing[i]);
    else {
      const id = allocId();
      created.push(id);
      map.set(slot, id);
    }
  });
  const into = map.get(slots[slots.length - 1]);
  const merged = existing.slice(slots.length).map((id) => [id, into]);
  return { root: relabel(shape, map), merged, created };
}

/** Inverter Layout: troca linhas por colunas em todos os níveis. */
export function flipLayout(node) {
  if (!node || node.type === 'group') return node && clone(node);
  return {
    type: 'branch',
    dir: node.dir === 'row' ? 'column' : 'row',
    children: node.children.map(flipLayout),
    sizes: node.sizes.slice(),
  };
}

/** Caminho (índices) até o ramo que contém o grupo, para o renderizador. */
export function findGroupPath(node, id, pathSoFar = []) {
  if (!node) return null;
  if (node.type === 'group') return node.id === id ? pathSoFar : null;
  for (let i = 0; i < node.children.length; i++) {
    const r = findGroupPath(node.children[i], id, [...pathSoFar, i]);
    if (r) return r;
  }
  return null;
}

/**
 * Arrasta a divisória `index` (entre os filhos index e index+1) por `delta`
 * (fração do ramo). Os dois vizinhos trocam espaço; nenhum fica abaixo de `min`.
 */
export function resizeSizes(sizes, index, delta, min = 0.05) {
  const out = sizes.slice();
  if (index < 0 || index >= out.length - 1) return out;
  const a = out[index];
  const b = out[index + 1];
  const total = a + b;
  let nextA = a + delta;
  nextA = Math.max(min, Math.min(total - min, nextA));
  out[index] = round(nextA);
  out[index + 1] = round(total - nextA);
  return out;
}
const round = (n) => Math.round(n * 1e9) / 1e9;

/** Zona de soltar uma aba sobre o corpo de um grupo: borda (divide) ou centro (move). */
export function dropZone(rect, x, y, edge = 0.25) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return 'center';
  const fx = (x - rect.left) / rect.width;
  const fy = (y - rect.top) / rect.height;
  const candidates = [
    ['left', fx], ['right', 1 - fx], ['up', fy], ['down', 1 - fy],
  ].filter(([, d]) => d < edge);
  if (!candidates.length) return 'center';
  candidates.sort((p, q) => p[1] - q[1]);
  return candidates[0][0];
}

/* -------------------------------------------------------------------------- */
/*  Persistência                                                               */
/* -------------------------------------------------------------------------- */
function validNode(node, seen) {
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'group') {
    const id = Number(node.id);
    if (!Number.isInteger(id) || id < 1 || seen.has(id)) return null;
    seen.add(id);
    return leaf(id);
  }
  if (node.type !== 'branch' || (node.dir !== 'row' && node.dir !== 'column')) return null;
  if (!Array.isArray(node.children) || node.children.length < 2) return null;
  const children = [];
  for (const c of node.children) {
    const v = validNode(c, seen);
    if (!v) return null;
    children.push(v);
  }
  let sizes = Array.isArray(node.sizes) ? node.sizes.map(Number) : [];
  if (sizes.length !== children.length || sizes.some((s) => !Number.isFinite(s) || s <= 0)) sizes = even(children.length);
  const total = sizes.reduce((a, b) => a + b, 0);
  return { type: 'branch', dir: node.dir, children, sizes: sizes.map((s) => s / total) };
}

/**
 * Valida o layout salvo { root, groups: [{ id, tabs, active }], focused }.
 * Abas "Sem título" não são restauradas (não existem no disco). null se inválido.
 */
export function normalizeLayout(data) {
  if (!data || typeof data !== 'object') return null;
  const seen = new Set();
  const root = validNode(data.root, seen);
  if (!root) return null;
  const ids = groupIds(root);
  const byId = new Map((Array.isArray(data.groups) ? data.groups : []).map((x) => [Number(x?.id), x]));
  const groups = ids.map((id) => {
    const src = byId.get(id) || {};
    const tabs = [...new Set((Array.isArray(src.tabs) ? src.tabs : [])
      .filter((p) => typeof p === 'string' && p && !p.startsWith('untitled:')))];
    const active = tabs.includes(src.active) ? src.active : (tabs[tabs.length - 1] ?? null);
    return { id, tabs, active };
  });
  const focused = ids.includes(Number(data.focused)) ? Number(data.focused) : ids[0];
  return { root, groups, focused };
}

/* -------------------------------------------------------------------------- */
/*  Atalhos                                                                    */
/* -------------------------------------------------------------------------- */
/**
 * Ctrl+\ → 'split.right' · Ctrl+1..9 → 'focus.N' · Shift+Alt+0 → 'layout.flip'.
 * Usa e.code para funcionar em layouts como o ABNT2 (\ fica em outra tecla:
 * aceita também e.key === '\\').
 */
export function matchGroupShortcut(e) {
  if (!e) return null;
  const ctrl = !!(e.ctrlKey || e.metaKey);
  const shift = !!e.shiftKey;
  const alt = !!e.altKey;
  if (ctrl && !shift && !alt) {
    if (e.key === '\\' || e.code === 'Backslash' || e.code === 'IntlBackslash') return 'split.right';
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || '');
    if (m) return `focus.${m[1]}`;
    if (/^[1-9]$/.test(e.key || '')) return `focus.${e.key}`;
    return null;
  }
  if (!ctrl && shift && alt && (e.code === 'Digit0' || e.code === 'Numpad0')) return 'layout.flip';
  return null;
}
