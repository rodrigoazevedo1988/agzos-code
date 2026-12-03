/**
 * Explorer virtualizado — funções puras, sem DOM.
 *
 * A árvore vira uma lista plana das linhas visíveis (pastas expandidas e já lidas);
 * acima de VIRTUAL_MIN_ROWS linhas, o Explorer desenha só a janela que cabe na tela
 * (mais uma margem), com espaçadores em cima e embaixo. Uma pasta com 5 mil itens
 * deixa de criar 5 mil nós no DOM (que pesavam em cada recálculo de layout,
 * inclusive enquanto se digitava no editor).
 */

/** Até aqui desenha tudo (projetos pequenos e médios ficam iguais a antes). */
export const VIRTUAL_MIN_ROWS = 1000;
/** Linhas extras desenhadas acima e abaixo da área visível. */
export const OVERSCAN_ROWS = 20;

/**
 * Linhas visíveis em ordem: [{ node, depth }]. A raiz virtual (workspace com várias
 * pastas) não aparece; as pastas dela entram com depth 0.
 */
export function flattenVisible(root) {
  const out = [];
  if (!root) return out;
  // Pilha explícita: árvores profundas não estouram a pilha de chamadas.
  const stack = root.virtual
    ? (root.children || []).slice().reverse().map((node) => ({ node, depth: 0 }))
    : [{ node: root, depth: 0 }];
  while (stack.length) {
    const item = stack.pop();
    out.push(item);
    const { node, depth } = item;
    if (node.isDirectory && node.expanded && node.children) {
      for (let i = node.children.length - 1; i >= 0; i--) stack.push({ node: node.children[i], depth: depth + 1 });
    }
  }
  return out;
}

/**
 * Faixa [first, last) a desenhar. scrollTop é relativo ao topo da lista.
 * → { first, last, padTop, padBottom }
 */
export function visibleWindow({ count, rowHeight, scrollTop, viewHeight, overscan = OVERSCAN_ROWS }) {
  const h = rowHeight > 0 ? rowHeight : 24;
  const total = Math.max(0, count | 0);
  const top = Math.max(0, Number(scrollTop) || 0);
  const view = Math.max(h, Number(viewHeight) || 0);
  const first = Math.min(total, Math.max(0, Math.floor(top / h) - overscan));
  const last = Math.min(total, Math.max(first, Math.ceil((top + view) / h) + overscan));
  return { first, last, padTop: first * h, padBottom: (total - last) * h };
}

const collator = typeof Intl !== 'undefined' ? new Intl.Collator(undefined, { sensitivity: 'variant' }) : null;

/** Pastas primeiro, depois por nome (Intl.Collator: bem mais rápido que localeCompare em massa). */
export function compareEntries(a, b) {
  if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
  return collator ? collator.compare(a.name, b.name) : a.name.localeCompare(b.name);
}
