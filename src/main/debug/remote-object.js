'use strict';

/**
 * RemoteObject do inspector → texto curto para Variáveis, Inspeção e Console.
 * Puro: testável sem processo.
 */

const MAX_STR = 1000;

function clip(s, n = MAX_STR) {
  const t = String(s);
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

function previewText(preview) {
  if (!preview) return '';
  const props = (preview.properties || []).map((p) => {
    const v = p.type === 'string' ? JSON.stringify(p.value ?? '') : p.value ?? p.subtype ?? p.type;
    return preview.subtype === 'array' && /^\d+$/.test(p.name) ? `${v}` : `${p.name}: ${v}`;
  });
  if (preview.subtype === 'map' || preview.subtype === 'set') {
    const entries = (preview.entries || []).map((e) => {
      const val = e.value?.description ?? '';
      return e.key ? `${e.key.description} => ${val}` : val;
    });
    return `${preview.description || ''} {${entries.join(', ')}${preview.overflow ? ', …' : ''}}`;
  }
  const more = preview.overflow ? ', …' : '';
  if (preview.subtype === 'array') return `${preview.description || ''} [${props.join(', ')}${more}]`;
  const name = preview.description && preview.description !== 'Object' ? `${preview.description} ` : '';
  return `${name}{${props.join(', ')}${more}}`;
}

/** Texto do valor. */
function describe(ro) {
  if (!ro) return 'undefined';
  switch (ro.type) {
    case 'undefined': return 'undefined';
    case 'string': return clip(JSON.stringify(ro.value ?? ''));
    case 'number':
    case 'boolean':
      return ro.unserializableValue ?? ro.description ?? String(ro.value);
    case 'bigint': return ro.unserializableValue ?? ro.description ?? '';
    case 'symbol': return ro.description || 'Symbol()';
    case 'function': {
      const first = String(ro.description || 'function').split('\n')[0];
      const m = /^(?:async\s+)?(?:function\s*\*?\s*([\w$]*)|class\s+([\w$]+))/.exec(first);
      if (m && m[2]) return `class ${m[2]}`;
      if (m) return `ƒ ${m[1] || ''}()`;
      return `ƒ ${clip(first, 80)}`;
    }
    case 'object':
      if (ro.subtype === 'null') return 'null';
      if (ro.preview) return clip(previewText(ro.preview), 300);
      return clip(ro.description || ro.className || 'Object', 300);
    default:
      return clip(ro.description ?? String(ro.value ?? ''));
  }
}

/** Variável para o renderer: { name, value, type, objectId?, expandable }. */
function toVariable(name, ro) {
  const expandable = !!(ro && ro.objectId && (ro.type === 'object' || ro.type === 'function') && ro.subtype !== 'null');
  return {
    name: String(name),
    value: describe(ro),
    type: ro ? (ro.subtype && ro.type === 'object' ? ro.subtype : ro.type) : 'undefined',
    objectId: expandable ? ro.objectId : null,
    expandable,
  };
}

/** Rótulos em pt-BR dos escopos do V8. */
const SCOPE_LABELS = {
  local: 'Local', closure: 'Closure', block: 'Bloco', catch: 'Catch', with: 'With', global: 'Global',
  script: 'Script', module: 'Módulo', eval: 'Eval', 'wasm-expression-stack': 'Pilha WASM',
};

function scopeLabel(scope) {
  const base = SCOPE_LABELS[scope.type] || scope.type;
  return scope.name && scope.type === 'closure' ? `${base}: ${scope.name}` : base;
}

module.exports = { describe, toVariable, previewText, scopeLabel, SCOPE_LABELS };
