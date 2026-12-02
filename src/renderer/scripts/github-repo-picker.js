/**
 * Seletor de repositórios do GitHub para o diálogo de clonar: lista todos os
 * repositórios acessíveis pela conta (o main pagina e guarda em cache), com
 * busca instantânea, filtros, dono/organização e ordenação.
 * Sem innerHTML com dados do GitHub. O token nunca chega aqui.
 *
 * createRepoPicker({ onPick, onActivate, onOpenSettings }) →
 *   { el, load(accountId, { force }), focus(), findByUrl(url) }
 */

import { lucideIcon } from './lucide.js';
import { github } from './git-api.js';
import { REPO_KINDS, REPO_SORTS, filterRepos, repoOwners, relativeTime } from './github-repos-utils.js';

const RENDER_LIMIT = 300;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function icon(name, size = 13) {
  return lucideIcon(name, { size, strokeWidth: 1.9 });
}

export function createRepoPicker({ onPick, onActivate, onOpenSettings } = {}) {
  const state = {
    accountId: null,
    login: '',
    repos: [],
    fetchedAt: 0,
    query: '',
    kind: 'all',
    owner: '',
    sort: 'updated',
    visible: [],
    active: -1,
    picked: null,
    loading: false,
    seq: 0,
  };

  const root = el('div', 'gh-repos');
  root.id = 'gh-repo-picker';

  const bar = el('div', 'gh-repos-bar');
  const searchWrap = el('label', 'gh-repos-search');
  const search = el('input', 'git-input');
  search.type = 'search';
  search.placeholder = 'Buscar por nome, dono ou descrição…';
  search.setAttribute('aria-label', 'Buscar repositórios');
  search.autocomplete = 'off';
  search.spellcheck = false;
  searchWrap.append(icon('search', 14), search);

  const owner = el('select', 'git-input gh-repos-owner');
  owner.setAttribute('aria-label', 'Dono ou organização');
  const sort = el('select', 'git-input gh-repos-sort');
  sort.setAttribute('aria-label', 'Ordenar por');
  for (const s of REPO_SORTS) {
    const o = el('option', null, s.label);
    o.value = s.value;
    sort.append(o);
  }
  const refresh = el('button', 'git-btn git-btn-ghost gh-repos-refresh');
  refresh.type = 'button';
  refresh.title = 'Atualizar lista (busca de novo no GitHub)';
  refresh.setAttribute('aria-label', 'Atualizar lista');
  refresh.append(icon('refresh-cw', 14));
  bar.append(searchWrap, owner, sort, refresh);

  const kinds = el('div', 'gh-repos-kinds');
  kinds.setAttribute('role', 'group');
  kinds.setAttribute('aria-label', 'Filtrar por tipo');
  const kindButtons = new Map();
  for (const k of REPO_KINDS) {
    const b = el('button', 'gh-kind');
    b.type = 'button';
    b.dataset.kind = k.value;
    b.setAttribute('aria-pressed', String(k.value === state.kind));
    b.append(el('span', null, k.label), el('span', 'gh-kind-count', ''));
    b.addEventListener('click', () => {
      state.kind = k.value;
      for (const [v, btn] of kindButtons) btn.setAttribute('aria-pressed', String(v === state.kind));
      apply();
    });
    kindButtons.set(k.value, b);
    kinds.append(b);
  }

  const warning = el('p', 'gh-repos-warning');
  warning.hidden = true;
  warning.setAttribute('role', 'note');

  const list = el('ul', 'gh-repos-list');
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Repositórios');
  list.tabIndex = -1;

  const status = el('div', 'gh-repos-status');
  status.setAttribute('aria-live', 'polite');

  root.append(bar, kinds, warning, list, status);

  /* ------------------------------------------------------------------ */

  function setStatus(text) { status.textContent = text; }

  function renderOwners() {
    const owners = repoOwners(state.repos, state.login);
    owner.replaceChildren();
    const all = el('option', null, `Todos os donos (${state.repos.length})`);
    all.value = '';
    owner.append(all);
    for (const o of owners) {
      const opt = el('option', null, `${o.type === 'org' ? 'Org. ' : ''}@${o.login} (${o.count})`);
      opt.value = o.login;
      owner.append(opt);
    }
    if (state.owner && !owners.some((o) => o.login.toLowerCase() === state.owner.toLowerCase())) state.owner = '';
    owner.value = state.owner;
  }

  function renderCounts() {
    const base = filterRepos(state.repos, { query: state.query, owner: state.owner });
    const count = (k) => (k === 'all' ? base.length : filterRepos(base, { kind: k }).length);
    for (const [k, b] of kindButtons) b.querySelector('.gh-kind-count').textContent = state.repos.length ? String(count(k)) : '';
  }

  function repoItem(r, index) {
    const li = el('li', 'gh-repo');
    li.setAttribute('role', 'option');
    li.id = `gh-repo-${index}`;
    li.dataset.fullName = r.fullName;
    li.setAttribute('aria-selected', String(state.picked?.fullName === r.fullName));
    if (index === state.active) li.classList.add('active');

    const line = el('div', 'gh-repo-line');
    const name = el('span', 'gh-repo-name');
    name.append(el('span', 'gh-repo-owner', `${r.owner}/`), el('strong', null, r.name));
    line.append(name);
    const vis = el('span', `gh-badge ${r.private ? 'gh-badge-private' : 'gh-badge-public'}`);
    vis.append(icon(r.private ? 'lock' : 'globe', 11), el('span', null, r.private ? 'Privado' : 'Público'));
    line.append(vis);
    if (r.fork) { const b = el('span', 'gh-badge'); b.append(icon('git-fork', 11), el('span', null, 'Fork')); line.append(b); }
    if (r.archived) { const b = el('span', 'gh-badge gh-badge-archived'); b.append(icon('archive', 11), el('span', null, 'Arquivado')); line.append(b); }
    li.append(line);

    if (r.description) {
      const d = el('div', 'gh-repo-desc', r.description);
      d.title = r.description;
      li.append(d);
    }
    const meta = el('div', 'gh-repo-meta');
    if (r.language) {
      const lang = el('span', 'gh-repo-lang');
      lang.append(el('span', 'gh-lang-dot'), el('span', null, r.language));
      meta.append(lang);
    }
    const stars = el('span', 'gh-repo-stars');
    stars.title = `${r.stars} estrela${r.stars === 1 ? '' : 's'}`;
    stars.append(icon('star', 11), el('span', null, String(r.stars)));
    meta.append(stars);
    if (r.updatedAt) {
      const when = el('span', 'gh-repo-date', `Atualizado ${relativeTime(r.updatedAt)}`);
      when.title = new Date(r.updatedAt).toLocaleString('pt-BR');
      meta.append(when);
    }
    li.append(meta);

    li.addEventListener('mousedown', (e) => e.preventDefault()); // mantém o foco na busca
    li.addEventListener('click', () => { state.active = index; pick(r); });
    li.addEventListener('dblclick', () => { pick(r); onActivate?.(r); });
    return li;
  }

  function renderList() {
    list.replaceChildren();
    const shown = state.visible.slice(0, RENDER_LIMIT);
    shown.forEach((r, i) => list.append(repoItem(r, i)));
    if (state.active >= 0 && state.active < shown.length) {
      search.setAttribute('aria-activedescendant', `gh-repo-${state.active}`);
      list.children[state.active]?.scrollIntoView?.({ block: 'nearest' });
    } else {
      search.removeAttribute('aria-activedescendant');
    }
    if (!state.loading && state.repos.length && !state.visible.length) {
      list.append(el('li', 'gh-repos-empty', 'Nenhum repositório corresponde à busca e aos filtros.'));
    }
  }

  function summary() {
    const total = state.repos.length;
    const n = state.visible.length;
    const parts = [];
    if (n === total) parts.push(`${total} repositório${total === 1 ? '' : 's'}`);
    else parts.push(`${n} de ${total} repositórios`);
    if (n > RENDER_LIMIT) parts.push(`mostrando os primeiros ${RENDER_LIMIT}: refine a busca`);
    if (state.fetchedAt) parts.push(`lista de ${relativeTime(new Date(state.fetchedAt).toISOString())}`);
    return parts.join(' · ');
  }

  function apply({ keepActive = false } = {}) {
    state.visible = filterRepos(state.repos, { query: state.query, kind: state.kind, owner: state.owner, sort: state.sort });
    if (!keepActive) state.active = state.visible.length ? 0 : -1;
    renderCounts();
    renderList();
    if (!state.loading && state.accountId) setStatus(summary());
  }

  function pick(r) {
    state.picked = r;
    for (const li of list.querySelectorAll('.gh-repo')) li.setAttribute('aria-selected', String(li.dataset.fullName === r.fullName));
    onPick?.(r);
  }

  function showError(err) {
    list.replaceChildren();
    const box = el('li', 'gh-repos-error');
    box.setAttribute('role', 'alert');
    box.append(el('p', null, err?.message || String(err)));
    const actions = el('div', 'gh-repos-error-actions');
    const retry = el('button', 'git-btn git-btn-ghost', 'Tentar de novo');
    retry.type = 'button';
    retry.addEventListener('click', () => load(state.accountId, { force: true }));
    actions.append(retry);
    if (['auth', 'forbidden', 'no-account'].includes(err?.kind) && onOpenSettings) {
      const open = el('button', 'git-btn git-btn-ghost', 'Abrir Configurações → Git & GitHub');
      open.type = 'button';
      open.addEventListener('click', () => onOpenSettings());
      actions.append(open);
    }
    box.append(actions);
    list.append(box);
    setStatus('');
  }

  async function load(accountId, { force = false } = {}) {
    if (!accountId) return;
    const seq = ++state.seq;
    const changedAccount = accountId !== state.accountId;
    state.accountId = accountId;
    state.loading = true;
    root.classList.add('loading');
    refresh.disabled = true;
    if (changedAccount) {
      state.repos = [];
      state.owner = '';
      state.picked = null;
      list.replaceChildren(el('li', 'gh-repos-empty', 'Carregando repositórios…'));
    }
    setStatus(force ? 'Atualizando a lista no GitHub…' : 'Carregando repositórios do GitHub…');
    try {
      const res = await github.repos(accountId, { force });
      if (seq !== state.seq) return;
      state.repos = Array.isArray(res?.repos) ? res.repos : [];
      state.login = res?.login || '';
      state.fetchedAt = res?.fetchedAt || Date.now();
      warning.hidden = !res?.warning;
      warning.textContent = res?.warning || '';
      state.loading = false;
      renderOwners();
      apply();
      if (!state.repos.length) {
        list.replaceChildren(el('li', 'gh-repos-empty', 'Esta conta não tem repositórios acessíveis. Cole a URL abaixo para clonar outro.'));
      }
    } catch (err) {
      if (seq !== state.seq) return;
      state.loading = false;
      state.repos = [];
      renderCounts();
      showError(err);
    } finally {
      if (seq === state.seq) {
        root.classList.remove('loading');
        refresh.disabled = false;
      }
    }
  }

  /* ------------------------------------------------------------------ */

  search.addEventListener('input', () => { state.query = search.value; apply(); });
  search.addEventListener('keydown', (e) => {
    const max = Math.min(state.visible.length, RENDER_LIMIT) - 1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (max < 0) return;
      state.active = e.key === 'ArrowDown' ? Math.min(max, state.active + 1) : Math.max(0, state.active - 1);
      renderList();
    } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      const r = state.visible[state.active];
      if (!r) return;
      // 1º Enter escolhe; com o mesmo já escolhido, deixa o formulário seguir.
      if (state.picked?.fullName !== r.fullName) { e.preventDefault(); pick(r); } else { e.preventDefault(); onActivate?.(r); }
    }
  });
  owner.addEventListener('change', () => { state.owner = owner.value; apply(); });
  sort.addEventListener('change', () => { state.sort = sort.value; apply(); });
  refresh.addEventListener('click', () => load(state.accountId, { force: true }));

  return {
    el: root,
    load,
    focus: () => search.focus(),
    /** Repositório da lista com essa URL (https, ssh ou página), ou null. */
    findByUrl(url) {
      const u = String(url || '').trim().toLowerCase().replace(/\/+$/, '');
      if (!u) return null;
      return state.repos.find((r) => [r.cloneUrl, r.sshUrl, r.htmlUrl, `${r.htmlUrl}.git`]
        .filter(Boolean).some((x) => x.toLowerCase() === u)) || null;
    },
  };
}
