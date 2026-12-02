'use strict';

/**
 * Configurações de depuração (launch.json) — lógica pura, testável em Node.
 *
 *  - Arquivos: `.agzos/launch.json` (preferido) ou `.vscode/launch.json` (VS Code).
 *  - Tipos aceitos: `node`/`pwa-node` (Node.js/JS/TS) e `python`/`debugpy` (só "Executar").
 *  - request: `launch` | `attach` (attach só Node, por `port`/`address`).
 *  - Campos: program, args, cwd, env, runtimeExecutable, runtimeArgs, console,
 *    stopOnEntry, port, address, module (Python), python (interpretador).
 *  - Variáveis: ${workspaceFolder}, ${file}, ${relativeFile}, ${fileBasename},
 *    ${fileBasenameNoExtension}, ${fileDirname}, ${fileExtname}, ${cwd}, ${userHome},
 *    ${pathSeparator}, ${env:NOME}.
 */

const path = require('node:path');
const { parseJsonc } = require('./jsonc');

const LAUNCH_FILES = [['.agzos', 'launch.json'], ['.vscode', 'launch.json']];

const TYPE_KIND = { node: 'node', 'pwa-node': 'node', python: 'python', debugpy: 'python' };
const CONSOLES = ['internalConsole', 'integratedTerminal', 'externalTerminal'];

const JS_EXT = /\.(c|m)?jsx?$/i;
const TS_EXT = /\.(c|m)?tsx?$/i;
const PY_EXT = /\.pyw?$/i;

/** 'javascript' | 'typescript' | 'python' | null pela extensão. */
function languageOf(file) {
  const f = String(file || '');
  if (TS_EXT.test(f)) return 'typescript';
  if (JS_EXT.test(f)) return 'javascript';
  if (PY_EXT.test(f)) return 'python';
  return null;
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));

/**
 * Normaliza uma configuração crua. Nunca lança: problemas vão em `problem`
 * (a configuração aparece no seletor, mas não inicia).
 */
function normalizeConfig(raw, index = 0) {
  const r = isPlainObject(raw) ? raw : {};
  const rawType = str(r.type).trim();
  const kind = TYPE_KIND[rawType] || null;
  const request = r.request === 'attach' ? 'attach' : 'launch';
  const cfg = {
    name: str(r.name).trim() || `Configuração ${index + 1}`,
    type: rawType || 'node',
    kind,
    request,
    program: str(r.program),
    module: str(r.module),
    args: Array.isArray(r.args) ? r.args.map(str) : typeof r.args === 'string' && r.args ? [r.args] : [],
    cwd: str(r.cwd),
    env: isPlainObject(r.env) ? Object.fromEntries(Object.entries(r.env).filter(([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [k, v === null ? null : String(v)])) : {},
    runtimeExecutable: str(r.runtimeExecutable || r.python),
    runtimeArgs: Array.isArray(r.runtimeArgs) ? r.runtimeArgs.map(str) : [],
    console: CONSOLES.includes(r.console) ? r.console : 'internalConsole',
    stopOnEntry: r.stopOnEntry === true,
    port: Number.isInteger(r.port) && r.port > 0 && r.port < 65536 ? r.port : null,
    address: str(r.address) || '127.0.0.1',
    problem: null,
  };
  if (!kind) cfg.problem = `Tipo "${rawType || '(vazio)'}" não é suportado. Use "node" ou "python".`;
  else if (kind === 'python' && request === 'attach') cfg.problem = 'Anexar a Python ainda não é suportado.';
  else if (request === 'attach' && !cfg.port) cfg.problem = 'Informe "port" para anexar a um processo Node.';
  else if (request === 'launch' && !cfg.program && !cfg.module && !cfg.runtimeExecutable) {
    cfg.problem = 'Informe "program" (ou "runtimeExecutable" para scripts npm).';
  }
  return cfg;
}

/** Lê o texto do launch.json → { configurations, error }. */
function parseLaunchFile(text) {
  let parsed;
  try {
    parsed = parseJsonc(text);
  } catch (e) {
    return { configurations: [], error: e.message };
  }
  if (parsed == null) return { configurations: [], error: null };
  if (!isPlainObject(parsed)) return { configurations: [], error: 'O launch.json deve ser um objeto com "configurations".' };
  const list = Array.isArray(parsed.configurations) ? parsed.configurations : [];
  return { configurations: list.map((c, i) => normalizeConfig(c, i)), error: null };
}

/** Caminhos candidatos (na ordem de preferência) para a raiz. */
function launchFileCandidates(root, p = path) {
  return LAUNCH_FILES.map((parts) => p.join(root, ...parts));
}

/**
 * Troca as variáveis ${…} em strings (recursivo em arrays/objetos).
 * ctx: { workspaceFolder, file, cwd, env, userHome, sep }
 */
function substitute(value, ctx = {}) {
  if (Array.isArray(value)) return value.map((v) => substitute(v, ctx));
  if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, substitute(v, ctx)]));
  if (typeof value !== 'string') return value;
  const p = ctx.platform === 'win32' ? path.win32 : path.posix;
  const root = ctx.workspaceFolder || '';
  const file = ctx.file || '';
  const ext = file ? p.extname(file) : '';
  const vars = {
    workspaceFolder: root,
    workspaceRoot: root,
    workspaceFolderBasename: root ? p.basename(root) : '',
    file,
    relativeFile: file && root ? p.relative(root, file) : file,
    relativeFileDirname: file && root ? p.relative(root, p.dirname(file)) : '',
    fileBasename: file ? p.basename(file) : '',
    fileBasenameNoExtension: file ? p.basename(file, ext) : '',
    fileDirname: file ? p.dirname(file) : '',
    fileExtname: ext,
    cwd: ctx.cwd || root,
    userHome: ctx.userHome || '',
    pathSeparator: p.sep,
  };
  return value.replace(/\$\{([^}]+)\}/g, (all, name) => {
    if (name.startsWith('env:')) return str(ctx.env?.[name.slice(4)]);
    if (Object.prototype.hasOwnProperty.call(vars, name)) {
      if ((name.startsWith('file') || name.startsWith('relativeFile')) && !file) {
        throw new Error(`A configuração usa \${${name}}, mas nenhum arquivo está ativo no editor.`);
      }
      return vars[name];
    }
    return all;
  });
}

/**
 * Aplica variáveis e resolve caminhos: cwd (padrão: raiz) e program absolutos.
 * Lança Error (mensagem para o usuário) se faltar algo.
 */
function resolveConfig(cfg, ctx = {}) {
  if (cfg.problem) throw new Error(cfg.problem);
  const p = ctx.platform === 'win32' ? path.win32 : path.posix;
  const root = ctx.workspaceFolder || '';
  const out = { ...cfg };
  for (const key of ['program', 'module', 'cwd', 'runtimeExecutable', 'address']) out[key] = substitute(cfg[key], ctx);
  out.args = substitute(cfg.args, ctx);
  out.runtimeArgs = substitute(cfg.runtimeArgs, ctx);
  out.env = substitute(cfg.env, ctx);
  const base = root || (out.program && p.isAbsolute(out.program) ? p.dirname(out.program) : '');
  out.cwd = out.cwd ? p.resolve(base || '/', out.cwd) : base || (ctx.file ? p.dirname(ctx.file) : '');
  if (out.program) out.program = p.isAbsolute(out.program) ? p.normalize(out.program) : p.resolve(out.cwd || base || '/', out.program);
  return out;
}

/** Configuração implícita para depurar/executar o arquivo ativo (sem launch.json). */
function defaultConfigForFile(file) {
  const lang = languageOf(file);
  if (!lang) return null;
  const kind = lang === 'python' ? 'python' : 'node';
  return normalizeConfig({
    name: `Arquivo atual (${lang === 'python' ? 'Python' : lang === 'typescript' ? 'TypeScript' : 'Node.js'})`,
    type: kind, request: 'launch', program: file,
  });
}

/* -------------------------------------------------------------------------- */
/*  Montagem do comando                                                        */
/* -------------------------------------------------------------------------- */
const PACKAGE_MANAGERS = ['npm', 'npx', 'yarn', 'pnpm', 'bun'];

const exeBase = (cmd) => String(cmd || '').split(/[\\/]/).pop().toLowerCase().replace(/\.(exe|cmd|bat)$/, '');

/** true se o runtime é o próprio node (nome ou caminho). */
function isNodeRuntime(cmd) {
  return !cmd || exeBase(cmd) === 'node';
}

/**
 * Modo de TypeScript para um programa .ts:
 *  - 'tsx' / 'ts-node' se o projeto tem o pacote (node_modules)
 *  - 'native' se o Node remove os tipos sozinho (>= 22.18 ou >= 23.6)
 *  - 'native-flag' (22.6–22.17: precisa de --experimental-strip-types)
 *  - null (sem suporte: o usuário precisa instalar tsx)
 */
function tsRuntimeFor({ hasTsx = false, hasTsNode = false, nodeVersion = '' } = {}) {
  if (hasTsx) return 'tsx';
  if (hasTsNode) return 'ts-node';
  const m = /^v?(\d+)\.(\d+)/.exec(String(nodeVersion || ''));
  if (!m) return null;
  const [major, minor] = [Number(m[1]), Number(m[2])];
  if (major > 23 || (major === 23 && minor >= 6) || (major === 22 && minor >= 18)) return 'native';
  if (major === 23 || (major === 22 && minor >= 6)) return 'native-flag';
  return null;
}

const TS_RUNTIME_ARGS = {
  tsx: ['--import', 'tsx'],
  'ts-node': ['-r', 'ts-node/register'],
  native: [],
  'native-flag': ['--experimental-strip-types'],
};

/**
 * Comando para iniciar um programa Node. → { command, args, env, usesBootloader, tsRuntime }
 * opts: { debug, nodePath, bootloaderPath, tsRuntime }
 *  - node: `node [--inspect-brk=127.0.0.1:0] [ts] [runtimeArgs] program args`
 *  - npm/yarn/… (runtimeExecutable): NODE_OPTIONS=--require <bootloader> pausa o
 *    primeiro processo node do script (não o próprio npm) à espera do depurador.
 */
function buildNodeCommand(cfg, { debug = true, nodePath = 'node', bootloaderPath = '', tsRuntime = null } = {}) {
  const env = { ...cfg.env };
  const program = cfg.program;
  const isTs = languageOf(program) === 'typescript';
  const runtime = cfg.runtimeExecutable;
  if (isNodeRuntime(runtime)) {
    const already = cfg.runtimeArgs.some((a) => /(^|[\\/])(tsx|ts-node)([\\/]|$)/.test(a) || a === '--experimental-strip-types');
    let ts = null;
    if (isTs && !already) {
      if (!tsRuntime) {
        throw new Error('Para depurar TypeScript, instale o tsx no projeto (npm i -D tsx) ou use Node.js 22.18+ (remove os tipos sozinho).');
      }
      ts = tsRuntime;
    }
    const args = [
      ...(debug ? ['--inspect-brk=127.0.0.1:0'] : []),
      ...(ts ? TS_RUNTIME_ARGS[ts] : []),
      ...cfg.runtimeArgs,
      ...(program ? [program] : []),
      ...cfg.args,
    ];
    return { command: runtime || nodePath, args, env, usesBootloader: false, tsRuntime: already ? 'custom' : ts };
  }
  const args = [...cfg.runtimeArgs, ...(program ? [program] : []), ...cfg.args];
  if (debug) {
    if (!bootloaderPath) throw new Error('Bootloader do depurador indisponível.');
    const quoted = /\s/.test(bootloaderPath) ? `"${bootloaderPath}"` : bootloaderPath;
    const prev = env.NODE_OPTIONS ?? process.env.NODE_OPTIONS ?? '';
    env.NODE_OPTIONS = `${prev ? `${prev} ` : ''}--require ${quoted}`;
  }
  return { command: runtime, args, env, usesBootloader: debug, tsRuntime: null, packageManager: PACKAGE_MANAGERS.includes(exeBase(runtime)) };
}

/** Comando para executar um programa Python (sem depuração). */
function buildPythonCommand(cfg, { pythonPath = 'python3' } = {}) {
  const head = cfg.module ? ['-m', cfg.module] : cfg.program ? [cfg.program] : [];
  if (!head.length) throw new Error('Informe "program" ou "module" na configuração Python.');
  return { command: cfg.runtimeExecutable || pythonPath, args: ['-u', ...head, ...cfg.args], env: { ...cfg.env, PYTHONUNBUFFERED: '1' } };
}

/** Código do bootloader (gravado em userData; o node externo não lê dentro do asar). */
const BOOTLOADER_SOURCE = `// Agzos Code — bootloader do depurador (gerado automaticamente).
'use strict';
(function () {
  const path = require('path');
  const main = String(process.argv[1] || '');
  const base = path.basename(main).toLowerCase().replace(/\\.(c?js|cmd|exe)$/, '');
  const tools = ['npm', 'npx', 'npm-cli', 'npx-cli', 'yarn', 'yarnpkg', 'pnpm', 'pnpx', 'corepack', 'bun'];
  if (tools.includes(base) || /[\\\\/]node_modules[\\\\/](npm|yarn|pnpm|corepack)[\\\\/]/i.test(main)) return;
  if (process.env.__AGZOS_DEBUG_ATTACHED) return;
  process.env.__AGZOS_DEBUG_ATTACHED = '1';
  try { require('inspector').open(0, '127.0.0.1', true); } catch (e) { /* segue sem depurador */ }
})();
`;

module.exports = {
  LAUNCH_FILES, TYPE_KIND, languageOf, normalizeConfig, parseLaunchFile, launchFileCandidates, substitute,
  resolveConfig, defaultConfigForFile, isNodeRuntime, tsRuntimeFor, buildNodeCommand, buildPythonCommand, BOOTLOADER_SOURCE,
};
