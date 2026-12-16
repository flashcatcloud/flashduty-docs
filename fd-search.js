// Docs search box. Mintlify runs every .js file in the docs root on every page;
// this one takes over the search entry (the navbar button and Cmd/Ctrl+K) and
// queries the site search index that scripts/site_search.py builds.
//
// Hosted site: hybrid (keyword + semantic) search against the public Meilisearch
// endpoint with a search-only key scoped to the site search index.
// Offline docs image: keyword search through the image's own /_search route; its
// build rewrites the MODE line below to 'onprem' (same byte length: the export
// inlines this file into length-prefixed page payloads).
(() => {
  if (window.__fdSearch) return;
  window.__fdSearch = true;

  const MODE = 'online';
  const INDEX = 'flashduty-docs-site';
  const BACKEND = MODE === 'online'
    ? {
        url: 'https://meili.flashcat.cloud/indexes/' + INDEX + '/search',
        key: 'PUBLIC_SEARCH_KEY',
        hybrid: { embedder: 'default', semanticRatio: 0.5 },
      }
    : { url: '/_search', key: '', hybrid: null };

  const TEXT = {
    zh: { placeholder: '搜索文档', empty: '没有找到相关内容', error: '搜索暂时不可用，请稍后再试',
          hint: '↑↓ 选择　Enter 打开　Esc 关闭', reference: 'API', changelog: '更新日志', close: '关闭' },
    en: { placeholder: 'Search docs', empty: 'No results', error: 'Search is unavailable right now. Try again later.',
          hint: '↑↓ select   Enter open   Esc close', reference: 'API', changelog: 'Changelog', close: 'Close' },
  };
  const ENTRY = '#search-bar-entry, #search-bar-entry-mobile, [data-layout-item="search-entry"]';
  const PRE = '\u0001';
  const POST = '\u0002';

  const lang = () => (location.pathname.split('/')[1] === 'en' ? 'en' : 'zh');
  const t = () => TEXT[lang()];

  const CSS = `
.fds-overlay{position:fixed;inset:0;z-index:2147483000;background:rgba(15,15,20,.45);display:flex;justify-content:center;align-items:flex-start;padding:12vh 12px 12px}
.fds-panel{width:100%;max-width:640px;max-height:70vh;display:flex;flex-direction:column;border-radius:12px;overflow:hidden;background:#fff;color:#18181b;border:1px solid rgba(0,0,0,.08);box-shadow:0 16px 48px rgba(0,0,0,.18);font-size:14px;line-height:1.5}
.fds-bar{display:flex;align-items:center;gap:10px;padding:0 14px;border-bottom:1px solid rgba(0,0,0,.08)}
.fds-bar svg{flex:none;opacity:.5}
.fds-input{flex:1;min-width:0;height:52px;border:0;outline:0;background:transparent;color:inherit;font:inherit;font-size:16px}
.fds-close{flex:none;border:1px solid rgba(0,0,0,.12);border-radius:6px;background:transparent;color:inherit;opacity:.6;font:inherit;font-size:12px;padding:2px 6px;cursor:pointer}
.fds-list{overflow-y:auto;padding:6px;margin:0;list-style:none}
.fds-item{display:block;padding:10px 12px;border-radius:8px;color:inherit;text-decoration:none;cursor:pointer}
.fds-item[aria-selected="true"]{background:rgba(139,92,246,.1)}
.fds-title{display:flex;align-items:baseline;gap:8px;font-weight:600}
.fds-title span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fds-tag{flex:none;margin-left:auto;font-size:11px;font-weight:500;padding:0 6px;border-radius:4px;border:1px solid rgba(0,0,0,.12);opacity:.7}
.fds-snippet{margin-top:2px;opacity:.7;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.fds-panel mark{background:transparent;color:#7c3aed;font-weight:600}
.fds-state{padding:24px 16px;text-align:center;opacity:.6}
.fds-foot{padding:8px 14px;border-top:1px solid rgba(0,0,0,.08);font-size:12px;opacity:.55;white-space:pre}
html.dark .fds-panel{background:#16161a;color:#e4e4e7;border-color:rgba(255,255,255,.1)}
html.dark .fds-bar,html.dark .fds-foot{border-color:rgba(255,255,255,.1)}
html.dark .fds-close,html.dark .fds-tag{border-color:rgba(255,255,255,.18)}
html.dark .fds-item[aria-selected="true"]{background:rgba(139,92,246,.2)}
html.dark .fds-panel mark{color:#a78bfa}
@media (max-width:640px){.fds-overlay{padding:8px}.fds-panel{max-height:calc(100vh - 16px)}.fds-foot{display:none}}`;

  let root = null;
  let input = null;
  let list = null;
  let hits = [];
  let active = 0;
  let timer = 0;
  let seq = 0;
  let controller = null;
  let shown = '';
  let opener = null;

  const escape = (s) => String(s || '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const marked = (s) => escape(s).split(PRE).join('<mark>').split(POST).join('</mark>');
  const href = (h) => h.page + (h.anchor ? '#' + h.anchor : '');

  function build() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    root = document.createElement('div');
    root.className = 'fds-overlay';
    root.hidden = true;
    root.innerHTML = `
<div class="fds-panel" role="dialog" aria-modal="true">
  <div class="fds-bar">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
    <input class="fds-input" type="text" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="fds-list" />
    <button class="fds-close" type="button"></button>
  </div>
  <ul class="fds-list" id="fds-list" role="listbox"></ul>
  <div class="fds-foot"></div>
</div>`;
    document.body.appendChild(root);
    input = root.querySelector('.fds-input');
    list = root.querySelector('.fds-list');
    root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
    root.querySelector('.fds-close').addEventListener('click', close);
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(search, 120);
    });
    input.addEventListener('keydown', onKey);
    list.addEventListener('mousemove', (e) => {
      const item = e.target.closest('.fds-item');
      if (item) select(Number(item.dataset.i));
    });
    list.addEventListener('click', (e) => {
      const item = e.target.closest('.fds-item');
      if (!item || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      go(hits[Number(item.dataset.i)]);
    });
  }

  function open() {
    if (!root) build();
    const text = t();
    input.placeholder = text.placeholder;
    root.querySelector('.fds-close').textContent = text.close;
    root.querySelector('.fds-foot').textContent = text.hint;
    root.querySelector('.fds-panel').setAttribute('aria-label', text.placeholder);
    opener = document.activeElement;
    root.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    input.focus();
    input.select();
    if (input.value.trim()) search();
  }

  function close() {
    if (!root || root.hidden) return;
    root.hidden = true;
    document.documentElement.style.overflow = '';
    if (opener && typeof opener.focus === 'function') opener.focus();
  }

  function go(hit) {
    if (!hit) return;
    close();
    // A plain navigation keeps the #heading (window.mintlify.navigate drops it).
    location.assign(href(hit));
  }

  async function onKey(e) {
    // Enter while an input method is composing (pinyin, kana) commits text, not a result.
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (hits.length) select((active + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (input.value.trim() !== shown) {
        // Typed faster than the debounce: run this query before opening its top result.
        clearTimeout(timer);
        await search();
      }
      go(hits[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }

  function select(i) {
    const items = list.querySelectorAll('.fds-item');
    if (!items[i]) return;
    items[active]?.setAttribute('aria-selected', 'false');
    items[i].setAttribute('aria-selected', 'true');
    items[i].scrollIntoView({ block: 'nearest' });
    active = i;
  }

  function state(message) {
    hits = [];
    list.innerHTML = message ? `<li class="fds-state">${escape(message)}</li>` : '';
  }

  async function search() {
    const q = input.value.trim();
    const mine = ++seq;
    if (controller) controller.abort();
    if (!q) {
      shown = '';
      return state('');
    }
    controller = new AbortController();
    const body = {
      q,
      filter: `locale = "${lang()}"`,
      limit: 8,
      attributesToRetrieve: ['page', 'anchor', 'kind'],
      attributesToHighlight: ['page_title', 'heading', 'content'],
      attributesToCrop: ['content'],
      cropLength: 40,
      highlightPreTag: PRE,
      highlightPostTag: POST,
    };
    if (BACKEND.hybrid) body.hybrid = BACKEND.hybrid;
    const headers = { 'Content-Type': 'application/json' };
    if (BACKEND.key) headers.Authorization = 'Bearer ' + BACKEND.key;
    let data;
    try {
      const res = await fetch(BACKEND.url, { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      data = await res.json();
    } catch (err) {
      if (err.name !== 'AbortError' && mine === seq) state(t().error);
      return;
    }
    if (mine !== seq) return;
    shown = q;
    render(data.hits || []);
  }

  function render(results) {
    hits = results;
    active = 0;
    if (!hits.length) return state(t().empty);
    const text = t();
    list.innerHTML = hits.map((h, i) => {
      const f = h._formatted || {};
      const title = f.heading ? `${marked(f.page_title)} › ${marked(f.heading)}` : marked(f.page_title);
      const tag = h.kind === 'guide' ? '' : `<em class="fds-tag">${escape(text[h.kind])}</em>`;
      return `<li role="none"><a class="fds-item" role="option" aria-selected="${i === 0}" data-i="${i}" href="${escape(href(h))}">
<div class="fds-title"><span>${title}</span>${tag}</div>
<div class="fds-snippet">${marked(f.content)}</div></a></li>`;
    }).join('');
  }

  // Take over the built-in search entry before Mintlify's own handlers see the event.
  const isOpenKey = (e) => (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key || '').toLowerCase() === 'k';
  window.addEventListener('keydown', (e) => {
    if (!isOpenKey(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    root && !root.hidden ? close() : open();
  }, true);
  for (const type of ['pointerdown', 'mousedown', 'click']) {
    window.addEventListener(type, (e) => {
      if (!(e.target instanceof Element) || !e.target.closest(ENTRY)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (type === 'click') open();
    }, true);
  }
})();
