/**
 * Modo "arquivo grande" do editor — funções puras, sem DOM nem Monaco.
 *
 * Acima de LARGE_FILE_CHARS caracteres (ou LARGE_FILE_LINES linhas) o arquivo abre
 * como texto simples (sem tokenização nem serviços de linguagem) e o Monaco do grupo
 * desliga minimapa, dobras, guias, realce de ocorrências e afins. O texto continua
 * editável e salvável normalmente. Ao voltar para um arquivo comum, as opções do
 * usuário (settings.editor) voltam.
 */

export const LARGE_FILE_CHARS = 2 * 1024 * 1024;
export const LARGE_FILE_LINES = 50000;

/** true se o texto deve abrir no modo arquivo grande. */
export function isLargeText(text, { maxChars = LARGE_FILE_CHARS, maxLines = LARGE_FILE_LINES } = {}) {
  if (typeof text !== 'string') return false;
  if (text.length > maxChars) return true;
  // Contar linhas só compensa quando o texto já é razoável (menos linhas que caracteres).
  if (text.length <= maxLines) return false;
  let lines = 1;
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
    if (++lines > maxLines) return true;
  }
  return false;
}

/** Opções do Monaco para arquivos grandes. */
export function largeFileEditorOptions() {
  return {
    minimap: { enabled: false },
    folding: false,
    bracketPairColorization: { enabled: false },
    guides: { indentation: false, bracketPairs: false },
    occurrencesHighlight: 'off',
    selectionHighlight: false,
    matchBrackets: 'never',
    renderWhitespace: 'none',
    links: false,
    colorDecorators: false,
    wordBasedSuggestions: 'off',
    quickSuggestions: false,
    smoothScrolling: false,
  };
}

/** As mesmas chaves, de volta ao que o usuário configurou (padrões do Monaco no resto). */
export function normalEditorOptions(ed = {}) {
  return {
    minimap: { enabled: ed.minimap !== false, scale: 1, renderCharacters: false },
    folding: true,
    bracketPairColorization: { enabled: ed.bracketPairColorization !== false },
    guides: { indentation: true, bracketPairs: 'active' },
    occurrencesHighlight: 'singleFile',
    selectionHighlight: true,
    matchBrackets: 'always',
    renderWhitespace: ed.renderWhitespace || 'selection',
    links: true,
    colorDecorators: true,
    wordBasedSuggestions: 'matchingDocuments',
    quickSuggestions: { other: 'on', comments: 'off', strings: 'off' },
    smoothScrolling: ed.smoothScrolling !== false,
  };
}

/** "12,3 MB" para o aviso. */
export function formatMegabytes(chars) {
  return `${(Math.max(0, Number(chars) || 0) / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
