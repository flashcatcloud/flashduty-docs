// Unit tests for the docs root runtime scripts (fd-ask.js, fd-rum.js, fd-search.js).
// Runs offline with Node's built-in test runner:
//
//   node --test tests/test_runtime_scripts.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readScript = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');

const ONLINE_DECL = "const MODE = 'on" + "line';";
const ONPREM_DECL = "const MODE = 'on" + "prem';";

function makeElement(tag) {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  const el = {
    tagName: tag.toUpperCase(),
    type: '',
    className: '',
    hidden: false,
    textContent: '',
    value: '',
    src: '',
    integrity: '',
    crossOrigin: '',
    async: false,
    dataset: {},
    style: { marginRight: '' },
    children,
    parentElement: null,
    nextElementSibling: null,
    classList: {
      contains(name) {
        return el.className.split(/\s+/).includes(name);
      },
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k.startsWith('data-')) {
        const key = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        el.dataset[key] = String(v);
      }
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      const event = {
        target: el,
        preventDefault() {},
        stopImmediatePropagation() {},
        ...evt,
      };
      for (const fn of listeners.get(event.type) || []) fn(event);
    },
    click() {
      el.dispatchEvent({ type: 'click' });
    },
    focus() {},
    select() {},
    scrollIntoView() {},
    closest(sel) {
      if (sel.startsWith('.') && el.classList.contains(sel.slice(1))) return el;
      return null;
    },
    appendChild(child) {
      child.parentElement = el;
      children.push(child);
      return child;
    },
    after(sibling) {
      el.nextElementSibling = sibling;
      sibling.parentElement = el.parentElement;
      if (el.parentElement) el.parentElement.children.push(sibling);
    },
    querySelectorAll() {
      return [];
    },
    querySelector() {
      return null;
    },
  };
  let html = '';
  Object.defineProperty(el, 'innerHTML', {
    get: () => html,
    set: (v) => { html = String(v); },
  });
  return el;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

test('offline mode rewrite pattern is preserved with equal byte length', () => {
  assert.equal(Buffer.byteLength(ONLINE_DECL, 'utf8'), Buffer.byteLength(ONPREM_DECL, 'utf8'));
  for (const name of ['fd-ask.js', 'fd-search.js']) {
    const src = readScript(name);
    const count = src.split(ONLINE_DECL).length - 1;
    assert.equal(count, 1, `${name} must contain exactly one mode declaration`);
    const rewritten = src.replaceAll(ONLINE_DECL, ONPREM_DECL);
    assert.equal(Buffer.byteLength(rewritten, 'utf8'), Buffer.byteLength(src, 'utf8'));
  }
});

test('fd-rum.js pins a versioned SDK URL with SHA-384 SRI on docs.flashduty.com', () => {
  const src = readScript('fd-rum.js');

  // Production host: script injected with versioned URL, SRI, and anonymous CORS.
  const prodHead = makeElement('head');
  const prodWin = {
    location: new URL('https://docs.flashduty.com/zh/home'),
    document: { head: prodHead, createElement: makeElement },
  };
  vm.runInNewContext(src, { ...prodWin, window: prodWin, URL });
  assert.equal(prodHead.children.length, 1);
  const s = prodHead.children[0];
  assert.match(s.src, /^https:\/\/static\.flashduty\.com\/browser-sdk\/v\d+\.\d+\.\d+\/flashcat-rum\.js$/);
  assert.match(s.integrity, /^sha384-[A-Za-z0-9+/]{64}$/);
  assert.equal(s.crossOrigin, 'anonymous');
  assert.equal(s.async, true);

  // Non-production host: nothing injected.
  for (const host of ['http://localhost:3000/zh/home', 'https://preview.mintlify.app/zh/home']) {
    const head = makeElement('head');
    const win = {
      location: new URL(host),
      document: { head, createElement: makeElement },
    };
    vm.runInNewContext(src, { ...win, window: win, URL });
    assert.equal(head.children.length, 0);
    assert.equal(win.FC_RUM, undefined);
  }
});

async function runAsk({ mode = 'online', pageUrl = 'https://docs.flashduty.com/zh/home', remoteConfig = null } = {}) {
  let src = readScript('fd-ask.js');
  if (mode === 'onprem') src = src.replaceAll(ONLINE_DECL, ONPREM_DECL);

  const head = makeElement('head');
  const body = makeElement('body');
  const container = makeElement('div');
  const searchEntry = makeElement('button');
  searchEntry.setAttribute('data-layout-item', 'search-entry');
  container.appendChild(searchEntry);
  body.appendChild(container);

  const loadedScripts = [];
  const initCalls = [];
  const alerts = [];

  const origAppend = head.appendChild.bind(head);
  head.appendChild = (el) => {
    origAppend(el);
    if (el.tagName === 'SCRIPT') {
      loadedScripts.push({ src: el.src, integrity: el.integrity, crossOrigin: el.crossOrigin });
      if (el.src.endsWith('react.production.min.js')) win.React = {};
      if (el.src.endsWith('react-dom.production.min.js')) win.ReactDOM = {};
      if (el.src.endsWith('ai-assistant.umd.cjs')) {
        win.FlashcatAI = {
          init(opts) {
            initCalls.push(opts);
            return {
              whenReady: async () => {},
              open() {},
              close() {},
              update() {},
            };
          },
        };
      }
      queueMicrotask(() => el.onload && el.onload());
    }
    return el;
  };

  const doc = {
    head,
    body,
    documentElement: makeElement('html'),
    styleSheets: [],
    createElement: makeElement,
    querySelectorAll(sel) {
      if (sel === '[data-layout-item="search-entry"]') return [searchEntry];
      return [];
    },
    querySelector(sel) {
      if (sel === '[data-layout-item="header"]') return searchEntry;
      return null;
    },
  };

  const win = {
    location: new URL(pageUrl),
    document: doc,
    localStorage: { getItem: () => null },
    MutationObserver: class { observe() {} },
    CSSMediaRule: class {},
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    alert: (msg) => alerts.push(msg),
    fetch: async () => (remoteConfig === null
      ? { ok: false, status: 404 }
      : { ok: true, json: async () => remoteConfig }),
  };
  win.window = win;

  vm.runInNewContext(src, { ...win, URL, Promise, WeakMap, setTimeout, queueMicrotask });
  await flush();
  await flush();

  const button = searchEntry.nextElementSibling;
  return { button, loadedScripts, initCalls, alerts };
}

test('fd-ask.js attaches SHA-384 SRI and anonymous CORS for pinned CDN scripts', async () => {
  const { button, loadedScripts, initCalls, alerts } = await runAsk({ mode: 'online' });
  assert.ok(button, 'Ask AI button should mount in online mode');
  button.click();
  await flush();
  await flush();

  assert.equal(alerts.length, 0);
  assert.equal(loadedScripts.length, 3);
  for (const s of loadedScripts) {
    assert.ok(s.src.startsWith('https://static.flashduty.com/docs-ask-ai/49ddab2624fb/'));
    assert.match(s.integrity, /^sha384-[A-Za-z0-9+/]{64}$/);
    assert.equal(s.crossOrigin, 'anonymous');
  }
  assert.equal(initCalls.length, 1);
  assert.equal(initCalls[0].config.baseUrl, 'https://api.flashcat.cloud');
});

test('fd-ask.js onprem mode validates assets and baseUrl and scopes SRI to pinned assets', async () => {
  // Pinned assets URL without trailing slash still matches and gets SRI.
  {
    const { button, loadedScripts } = await runAsk({
      mode: 'onprem',
      pageUrl: 'https://docs.corp.example/zh/home',
      remoteConfig: {
        baseUrl: 'https://flashduty.corp.example',
        appKey: 'test-app-key',
        assets: 'https://static.flashduty.com/docs-ask-ai/49ddab2624fb',
      },
    });
    assert.ok(button);
    button.click();
    await flush();
    await flush();
    assert.equal(loadedScripts.length, 3);
    for (const s of loadedScripts) {
      assert.match(s.integrity, /^sha384-[A-Za-z0-9+/]{64}$/);
      assert.equal(s.crossOrigin, 'anonymous');
    }
  }

  // Same-origin relative assets: accepted without pinned SRI or forced CORS.
  {
    const { button, loadedScripts, initCalls } = await runAsk({
      mode: 'onprem',
      pageUrl: 'https://docs.corp.example/zh/home',
      remoteConfig: {
        baseUrl: 'https://flashduty.corp.example',
        appKey: 'test-app-key',
        assets: '/_ask-ai/assets',
      },
    });
    assert.ok(button);
    button.click();
    await flush();
    await flush();
    assert.equal(loadedScripts.length, 3);
    assert.equal(loadedScripts[0].src, '/_ask-ai/assets/react.production.min.js');
    for (const s of loadedScripts) {
      assert.equal(s.integrity, '');
      assert.equal(s.crossOrigin, '');
    }
    assert.equal(initCalls.length, 1);
  }

  // Plain HTTP deployment: http:// assets and baseUrl are accepted.
  {
    const { button, loadedScripts } = await runAsk({
      mode: 'onprem',
      pageUrl: 'http://10.0.0.10:8080/zh/home',
      remoteConfig: {
        baseUrl: 'http://10.0.0.11:8080',
        appKey: 'test-app-key',
        assets: 'http://10.0.0.11:8080/ask-ai/',
      },
    });
    assert.ok(button);
    button.click();
    await flush();
    await flush();
    assert.equal(loadedScripts.length, 3);
    assert.equal(loadedScripts[0].src, 'http://10.0.0.11:8080/ask-ai/react.production.min.js');
    assert.equal(loadedScripts[0].integrity, '');
  }

  // HTTPS deployment: http:// assets or baseUrl are rejected.
  for (const cfg of [
    { baseUrl: 'https://flashduty.corp.example', appKey: 'k', assets: 'http://cdn.corp.example/ask-ai/' },
    { baseUrl: 'http://flashduty.corp.example', appKey: 'k', assets: '/_ask-ai/assets/' },
  ]) {
    const { button, loadedScripts } = await runAsk({
      mode: 'onprem',
      pageUrl: 'https://docs.corp.example/zh/home',
      remoteConfig: cfg,
    });
    assert.equal(button, null, `expected rejection for ${JSON.stringify(cfg)}`);
    assert.equal(loadedScripts.length, 0);
  }

  // Dangerous schemes, protocol-relative URLs, backslashes, credentials, queries, and control chars.
  const badUrls = [
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:text/javascript,alert(1)',
    'blob:https://docs.corp.example/123',
    '//evil.example/assets/',
    '/\\evil.example/assets/',
    '/assets\\sub/',
    '/assets?x=1',
    '/assets#frag',
    'https://user:pass@evil.example/assets/',
    'https:evil.example/assets/',
    'https://evil.example/assets/\nfoo',
    ' https://static.flashduty.com/docs-ask-ai/49ddab2624fb/',
    'relative/no-slash/',
    '',
    null,
    123,
  ];
  for (const bad of badUrls) {
    const r1 = await runAsk({
      mode: 'onprem',
      pageUrl: 'http://docs.example.com/zh/home',
      remoteConfig: { baseUrl: 'https://api.example.com', appKey: 'k', assets: bad },
    });
    assert.equal(r1.button, null, `expected bad assets to be rejected: ${JSON.stringify(bad)}`);
    assert.equal(r1.loadedScripts.length, 0);

    const r2 = await runAsk({
      mode: 'onprem',
      pageUrl: 'http://docs.example.com/zh/home',
      remoteConfig: { baseUrl: bad, appKey: 'k', assets: '/_ask-ai/' },
    });
    assert.equal(r2.button, null, `expected bad baseUrl to be rejected: ${JSON.stringify(bad)}`);
  }
});

async function runSearch({ hits, navMode = 'assign', pageUrl = 'https://docs.flashduty.com/zh/home' }) {
  const src = readScript('fd-search.js');
  const head = makeElement('head');
  const body = makeElement('body');
  const input = makeElement('input');
  const list = makeElement('ul');
  const closeBtn = makeElement('button');
  const foot = makeElement('div');
  const panel = makeElement('div');

  const overlay = makeElement('div');
  overlay.querySelector = (sel) => ({
    '.fds-input': input,
    '.fds-list': list,
    '.fds-close': closeBtn,
    '.fds-foot': foot,
    '.fds-panel': panel,
  }[sel] || null);

  let createdRoot = null;
  const createElement = (tag) => {
    if (tag === 'div' && !createdRoot) {
      createdRoot = overlay;
      return overlay;
    }
    return makeElement(tag);
  };

  const navigations = [];
  const replaceStates = [];
  const scrolled = [];
  const timers = new Set();
  const winListeners = new Map();
  const locUrl = new URL(pageUrl);
  const locationObj = {
    href: locUrl.href,
    origin: locUrl.origin,
    protocol: locUrl.protocol,
    hostname: locUrl.hostname,
    pathname: locUrl.pathname,
    search: locUrl.search,
    hash: locUrl.hash,
    assign(url) {
      navigations.push({ kind: 'assign', url });
    },
  };

  const trackTimeout = (fn, ms) => {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  };
  const untrackTimeout = (id) => {
    timers.delete(id);
    clearTimeout(id);
  };

  const win = {
    location: locationObj,
    document: {
      head,
      body,
      activeElement: null,
      createElement,
      getElementById: (id) => (
        id === '概述'
          ? { scrollIntoView: () => scrolled.push(id) }
          : null
      ),
    },
    history: {
      state: null,
      replaceState(_s, _t, url) {
        replaceStates.push(url);
      },
    },
    matchMedia: () => ({ matches: false }),
    Element: class {},
    AbortController,
    URLSearchParams,
    URL,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    fetch: async () => ({ ok: true, json: async () => ({ hits }) }),
  };
  if (navMode === 'mintlify') {
    win.mintlify = {
      navigate: (p) => {
        navigations.push({ kind: 'mintlify', url: p });
        locationObj.pathname = p;
      },
    };
  } else if (navMode === 'next') {
    win.next = {
      router: {
        push: (u, opts) => navigations.push({ kind: 'next', url: u, scroll: Boolean(opts && opts.scroll) }),
      },
    };
  }
  win.window = win;

  vm.runInNewContext(src, { ...win, setTimeout: trackTimeout, clearTimeout: untrackTimeout });

  // Open the search dialog via Cmd+K.
  for (const fn of winListeners.get('keydown') || []) {
    fn({ metaKey: true, key: 'k', preventDefault() {}, stopImmediatePropagation() {} });
  }
  input.value = 'test';
  // Trigger Enter, which immediately runs search() and go(hits[active]).
  await new Promise((resolve) => {
    input.dispatchEvent({ type: 'keydown', key: 'Enter', isComposing: false, keyCode: 13 });
    setTimeout(resolve, 20);
  });
  for (const id of timers) clearTimeout(id);

  return { listHtml: list.innerHTML, navigations, replaceStates, scrolled };
}

test('fd-search.js blocks unsafe hit pages across all navigation paths', async () => {
  const maliciousHits = [
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://evil.example/phish',
    'http://evil.example/phish',
    '//evil.example/phish',
    '/\\evil.example/phish',
    '/\t/evil.example/phish',
    '/\n/evil.example/phish',
    '/zh/foo\\bar',
    '/zh/foo#bar',
    '/zh/foo\u0000bar',
    '',
    null,
    123,
  ].map((page, i) => ({
    page,
    anchor: 'sec',
    kind: 'guide',
    _formatted: { page_title: `Bad ${i}` },
  }));

  for (const navMode of ['assign', 'mintlify', 'next']) {
    const { listHtml, navigations } = await runSearch({ hits: maliciousHits, navMode });
    assert.equal(navigations.length, 0, `no navigation should occur in ${navMode} mode`);
    assert.ok(!listHtml.includes('<a '), `no result links should render in ${navMode} mode`);
    assert.ok(listHtml.includes('fds-state'), 'empty state should render when all hits are rejected');
  }
});

test('fd-search.js allows safe same-origin pages and safely encodes anchors', async () => {
  const hits = [
    { page: 'javascript:alert(1)', anchor: '', kind: 'guide', _formatted: { page_title: 'Injected' } },
    { page: '//evil.example/x', anchor: '', kind: 'guide', _formatted: { page_title: 'Off-origin' } },
    {
      page: '/zh/on-call/channel/escalation-rule',
      anchor: '概述',
      kind: 'guide',
      _formatted: { page_title: '分派策略', heading: '概述' },
    },
    {
      page: '/zh/ai-sre/slash',
      anchor: '" onclick="alert(1)',
      kind: 'guide',
      _formatted: { page_title: 'Slash' },
    },
    {
      page: '/zh/ai-sre/control',
      anchor: 'bad\nanchor',
      kind: 'guide',
      _formatted: { page_title: 'Control' },
    },
  ];

  // location.assign fallback
  {
    const { listHtml, navigations } = await runSearch({ hits, navMode: 'assign' });
    assert.ok(!listHtml.includes('javascript:'), 'javascript: URL must not appear in rendered HTML');
    assert.ok(!listHtml.includes('evil.example'), 'off-origin URL must not appear in rendered HTML');
    assert.ok(listHtml.includes('href="/zh/on-call/channel/escalation-rule#%E6%A6%82%E8%BF%B0"'));
    assert.ok(listHtml.includes('href="/zh/ai-sre/slash#%22%20onclick%3D%22alert(1)"'));
    assert.ok(!listHtml.includes('onclick="alert(1)"'), 'anchor must never break out of href attribute');
    assert.ok(listHtml.includes('href="/zh/ai-sre/control"'), 'anchor with control chars should be dropped');
    assert.deepEqual(navigations, [
      { kind: 'assign', url: '/zh/on-call/channel/escalation-rule#%E6%A6%82%E8%BF%B0' },
    ]);
  }

  // mintlify.navigate + reveal heading scroll and encoded hash
  {
    const { navigations, replaceStates, scrolled } = await runSearch({ hits, navMode: 'mintlify' });
    assert.deepEqual(navigations, [
      { kind: 'mintlify', url: '/zh/on-call/channel/escalation-rule' },
    ]);
    assert.deepEqual(scrolled, ['概述']);
    assert.deepEqual(replaceStates, ['#%E6%A6%82%E8%BF%B0']);
  }

  // Next router.push
  {
    const { navigations } = await runSearch({ hits, navMode: 'next' });
    assert.deepEqual(navigations, [
      {
        kind: 'next',
        url: '/zh/on-call/channel/escalation-rule#%E6%A6%82%E8%BF%B0',
        scroll: false,
      },
    ]);
  }
});
