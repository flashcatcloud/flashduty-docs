// Docs search box. Mintlify runs every .js file in the docs root on every page;
// this one takes over the search entry (the navbar button and Cmd/Ctrl+K) and
// queries the site search index that scripts/site_search.py builds.
//
// Both deployments run keyword search on the same index. Hosted site: the public
// Meilisearch endpoint with a search-only key scoped to the site search index.
// Offline docs image: the image's own /_search route; its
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
        // Search-only key: action `search` on this one index; public by design.
        key: '5b12c3b1a8cbfbcc5a2b74ed347079b1c4aa3783917ee02a04457da24ffb527b',
      }
    : { url: '/_search', key: '' };

  const TEXT = {
    zh: { placeholder: '搜索…', empty: '没有找到相关内容', error: '搜索暂时不可用，请稍后再试',
          select: '选择', open: '打开', close: '关闭', reference: 'API', changelog: '更新日志' },
    en: { placeholder: 'Search…', empty: 'No results', error: 'Search is unavailable right now. Try again later.',
          select: 'Select', open: 'Open', close: 'Close', reference: 'API', changelog: 'Changelog' },
  };
  const ENTRY = '[data-layout-item="search-entry"]';
  const PRE = '\u0001';
  const POST = '\u0002';

  const lang = () => (location.pathname.split('/')[1] === 'en' ? 'en' : 'zh');
  const t = () => TEXT[lang()];

  const ICON = {
    search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    page: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
    section: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16"/></svg>',
  };

  // Sizes and colours follow Mintlify's own search dialog.
  const CSS = `
.fds-overlay{position:fixed;inset:0;z-index:2147483000;padding:48px;background:var(--surface-elements-backdrop,rgba(12,11,16,.2));-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);font-family:Inter,-apple-system,"system-ui","Segoe UI",sans-serif}
.fds-overlay[hidden]{display:none}
.fds-panel{display:flex;flex-direction:column;max-width:640px;margin:0 auto;overflow:hidden;border-radius:12px;border:1px solid var(--stroke-main-base);background:var(--surface-main-surface-2);color:var(--text-main-strong);box-shadow:0 20px 50px -12px rgba(16,24,40,.22);font-size:14px;line-height:1.4}
.fds-bar{padding:6px}
.fds-field{position:relative;display:flex;align-items:center;height:44px;border-radius:8px;border:1px solid var(--stroke-main-base)}
.fds-field svg{position:absolute;left:16px;color:var(--text-main-weak)}
.fds-input{flex:1;min-width:0;height:100%;padding:0 64px 0 44px;border:0;outline:0;background:transparent;color:inherit;font:inherit;font-size:16px}
.fds-input::placeholder{color:var(--icon-main-base)}
.fds-close{position:absolute;right:12px;border:0;border-radius:4px;padding:3px 6px;background:var(--surface-hover-base-strong);color:var(--text-main-weak);font:inherit;font-size:12px;font-weight:500;cursor:pointer}
.fds-list{max-height:calc(100vh - 13rem);overflow-y:auto;overscroll-behavior:contain;margin:0 6px;padding:0 0 6px;list-style:none}
.fds-list:empty{display:none}
.fds-item{display:flex;gap:12px;padding:10px 12px;border-radius:8px;color:inherit;text-decoration:none;cursor:pointer}
.fds-item[aria-selected="true"]{background:var(--surface-hover-base-strong)}
.fds-icon{flex:none;margin-top:2px;color:var(--icon-main-base)}
.fds-body{min-width:0;flex:1}
.fds-title{display:flex;gap:8px;align-items:center;font-size:15px}
.fds-title span,.fds-sub,.fds-snippet{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fds-sub,.fds-snippet{margin-top:2px;font-size:13px;color:var(--text-main-weak)}
.fds-tag{flex:none;margin-left:auto;padding:1px 6px;border-radius:4px;background:var(--surface-hover-base-strong);color:var(--text-main-weak);font-size:11px;font-weight:500;font-style:normal}
.fds-panel mark{background:transparent;color:var(--text-brand-base)}
.fds-state{padding:20px 12px;text-align:center;color:var(--text-main-weak)}
.fds-foot{display:flex;gap:16px;align-items:center;padding:10px 16px;border-top:1px solid var(--stroke-main-base);font-size:12px;color:var(--text-main-weak)}
.fds-panel:has(.fds-list:empty) .fds-foot{display:none}
.fds-foot span{display:inline-flex;gap:4px;align-items:center}
.fds-foot span:last-child{margin-left:auto}
.fds-foot kbd{min-width:18px;padding:1px 4px;border-radius:4px;background:var(--surface-hover-base-strong);font:inherit;font-size:11px;text-align:center}
@media (max-width:640px){.fds-overlay{padding:16px}.fds-foot{display:none}}`;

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
  // Allow only same-origin root-relative paths (reject schemes, protocol-relative
  // URLs, backslashes, fragments, and control characters).
  const safePage = (p) => {
    if (typeof p !== 'string' || !/^\/(?![/\\])/.test(p)) return '';
    if (/[\u0000-\u001f\u007f\\#]/.test(p)) return '';
    try {
      if (new URL(p, location.href).origin !== location.origin) return '';
    } catch {
      return '';
    }
    return p;
  };
  const safeAnchor = (a) => (typeof a === 'string' && a && !/[\u0000-\u001f\u007f]/.test(a) ? a : '');
  const href = (h) => {
    const page = safePage(h && h.page);
    if (!page) return '';
    const anchor = safeAnchor(h.anchor);
    return page + (anchor ? '#' + encodeURIComponent(anchor) : '');
  };
  const narrow = () => matchMedia('(max-width:640px)').matches;

  function build() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    root = document.createElement('div');
    root.className = 'fds-overlay';
    root.hidden = true;
    root.innerHTML = `
<div class="fds-panel" role="dialog" aria-modal="true">
  <div class="fds-bar"><div class="fds-field">${ICON.search}
    <input class="fds-input" type="text" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="fds-list" />
    <button class="fds-close" type="button"></button>
  </div></div>
  <ul class="fds-list" id="fds-list" role="listbox"></ul>
  <div class="fds-foot"></div>
</div>`;
    document.body.appendChild(root);
    input = root.querySelector('.fds-input');
    list = root.querySelector('.fds-list');
    root.addEventListener('mousedown', (e) => { if (!e.target.closest('.fds-panel')) close(); });
    // The page keeps its scrollbar while the dialog is open (hiding it shifts the
    // layout sideways), so stop wheel and touch scrolling outside the result list.
    const keep = (e) => { if (!e.target.closest('.fds-list')) e.preventDefault(); };
    root.addEventListener('wheel', keep, { passive: false });
    root.addEventListener('touchmove', keep, { passive: false });
    root.querySelector('.fds-close').addEventListener('click', close);
    const schedule = () => {
      clearTimeout(timer);
      // Search once typing pauses; a shorter wait fires on almost every keystroke.
      timer = setTimeout(search, 250);
    };
    // While an input method is composing (pinyin, kana), the text is not final:
    // wait for compositionend instead of searching every keystroke.
    input.addEventListener('input', (e) => { if (!e.isComposing) schedule(); });
    input.addEventListener('compositionend', schedule);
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

  function open(query) {
    if (!root) build();
    const text = t();
    input.placeholder = text.placeholder;
    root.querySelector('.fds-close').textContent = narrow() ? text.close : 'esc';
    root.querySelector('.fds-foot').innerHTML =
      `<span><kbd>↑</kbd><kbd>↓</kbd>${text.select}</span><span><kbd>↵</kbd>${text.open}</span><span><kbd>esc</kbd>${text.close}</span>`;
    root.querySelector('.fds-panel').setAttribute('aria-label', text.placeholder);
    if (typeof query === 'string') input.value = query;
    opener = document.activeElement;
    root.hidden = false;
    input.focus();
    input.select();
    if (input.value.trim()) search();
  }

  function close() {
    if (!root || root.hidden) return;
    root.hidden = true;
    if (opener && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
  }

  // Scroll to the heading once the target page has rendered it, and put the
  // #heading back in the address bar (Mintlify's navigate drops it).
  function reveal(hit, tries = 50) {
    const page = safePage(hit && hit.page);
    const anchor = safeAnchor(hit && hit.anchor);
    if (!page || !anchor) return;
    let currentPath = '';
    try { currentPath = decodeURIComponent(location.pathname); } catch { return; }
    const el = currentPath === page && document.getElementById(anchor);
    if (!el) {
      if (tries > 0) setTimeout(() => reveal({ page, anchor }, tries - 1), 100);
      return;
    }
    el.scrollIntoView();
    let currentHash = '';
    try { currentHash = decodeURIComponent(location.hash.slice(1)); } catch { /* ignore malformed hash */ }
    if (currentHash !== anchor) {
      history.replaceState(history.state, '', '#' + encodeURIComponent(anchor));
    }
  }

  // Open a result without reloading the page: the hosted site exposes
  // window.mintlify.navigate, `mint dev` exposes the Next router; anything else
  // gets a plain page load.
  function go(hit) {
    const page = safePage(hit && hit.page);
    if (!page) return;
    const anchor = safeAnchor(hit.anchor);
    const target = href({ page, anchor });
    if (!target) return;
    close();
    const navigate = window.mintlify && window.mintlify.navigate;
    const router = window.next && window.next.router;
    if (typeof navigate === 'function') {
      navigate(page);
    } else if (router && typeof router.push === 'function') {
      // scroll: false stops Next from scrolling to the top after we scroll to the heading.
      router.push(target, { scroll: !anchor });
    } else {
      return location.assign(target);
    }
    reveal({ page, anchor });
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
      attributesToHighlight: ['page_title', 'heading', 'section', 'content'],
      attributesToCrop: ['content'],
      cropLength: 30,
      highlightPreTag: PRE,
      highlightPostTag: POST,
    };
    const headers = { 'Content-Type': 'application/json' };
    if (BACKEND.key) headers.Authorization = 'Bearer ' + BACKEND.key;
    let data;
    try {
      const res = await fetch(BACKEND.url, { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      data = await res.json();
    } catch (err) {
      if (err.name !== 'AbortError' && mine === seq) {
        state(t().error);
        // Hosted site only: fd-rum.js defines FC_RUM there.
        if (window.FC_RUM) window.FC_RUM.onReady(() => window.FC_RUM.addError(err, { source: 'fd-search' }));
      }
      return;
    }
    if (mine !== seq) return;
    shown = q;
    render(Array.isArray(data.hits) ? data.hits : []);
  }

  function render(results) {
    hits = results
      .filter((h) => h && safePage(h.page))
      .map((h) => ({
        ...h,
        page: safePage(h.page),
        anchor: safeAnchor(h.anchor),
        heading_len: (h._formatted?.heading || '').replace(/[\u0001\u0002]/g, '').length,
      }));
    active = 0;
    if (!hits.length) return state(t().empty);
    const text = t();
    list.innerHTML = hits.map((h, i) => {
      const f = h._formatted || {};
      // A one- or two-character heading (an A–Z index letter) means nothing alone.
      const short = f.heading && h.heading_len < 3;
      const title = f.heading
        ? (short ? `${marked(f.page_title)} › ${marked(f.heading)}` : marked(f.heading))
        : marked(f.page_title);
      const sub = [f.section, f.heading && !short ? f.page_title : ''].filter(Boolean).map(marked).join(' › ');
      // Show where the words matched only when the title itself does not show it.
      const snippet = title.includes('<mark>') ? '' : `<div class="fds-snippet">${marked(f.content)}</div>`;
      const tag = h.kind === 'guide' ? '' : `<em class="fds-tag">${escape(text[h.kind])}</em>`;
      return `<li role="none"><a class="fds-item" role="option" aria-selected="${i === 0}" data-i="${i}" href="${escape(href(h))}">
<span class="fds-icon">${f.heading ? ICON.section : ICON.page}</span>
<div class="fds-body"><div class="fds-title"><span>${title}</span>${tag}</div>${sub ? `<div class="fds-sub">${sub}</div>` : ''}${snippet}</div></a></li>`;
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

  // Links such as ?search=pagerduty open Mintlify's dialog; open this one instead.
  const params = new URLSearchParams(location.search);
  if (params.has('search')) {
    const query = params.get('search');
    params.delete('search');
    history.replaceState(history.state, '', location.pathname + (params.size ? '?' + params : '') + location.hash);
    open(query);
  }
})();
