// Puts the theme toggle on the second header row, after the language menu, and
// the navbar links (pricing, book a demo) right after the tabs.
// The toggle copy forwards clicks to Mintlify's own toggle; the links copy is
// plain anchors. style.css hides both originals on wide screens (the second row
// only exists from 63.875rem up); narrower screens keep Mintlify's own menu.
// Also shows an integration page's logo before its title: Mintlify renders the
// frontmatter `icon` only in the sidebar, so the title reuses that image.
// Adds the pin that switches the table of contents between short dashes and the
// full list; the choice is kept in localStorage.
// And keeps a linked heading in view while the images above it load.
(() => {
  if (window.__fdNav) return;
  window.__fdNav = true;

  const ORIGINAL = '[data-layout-item="theme-toggle"]:not(.fd-theme-copy)';

  function themeCopy(original) {
    const copy = original.cloneNode(true);
    copy.classList.add('fd-theme-copy');
    copy.removeAttribute('id');
    copy.addEventListener('click', () => {
      const target = document.querySelector(ORIGINAL);
      if (!target) return;
      target.click();
      requestAnimationFrame(() => {
        for (const el of document.querySelectorAll('.fd-theme-copy')) {
          el.innerHTML = target.innerHTML;
          el.setAttribute('aria-label', target.getAttribute('aria-label') || '');
        }
        syncLogoOffset();
      });
    });
    return copy;
  }

  function mount() {
    const lang = document.querySelector('[data-layout-item="language-menu"]');
    const original = document.querySelector(ORIGINAL);
    if (!lang || !original || lang.parentElement.querySelector('.fd-theme-copy')) return;
    lang.after(themeCopy(original));
  }

  // Language and theme at the bottom of the sidebar. Every page exists in both
  // languages under the same path, so the language control is a plain link.
  function mountSideFoot() {
    const sidebar = document.querySelector('[data-layout-item="sidebar"]');
    const original = document.querySelector(ORIGINAL);
    if (!sidebar || !original) return;
    let foot = sidebar.querySelector('.fd-side-foot');
    if (!foot) {
      foot = document.createElement('div');
      foot.className = 'fd-side-foot';
      const link = document.createElement('a');
      link.className = 'fd-lang-link';
      foot.append(link, themeCopy(original));
      sidebar.append(foot);
    }
    const toZh = location.pathname.split('/')[1] === 'en';
    const link = foot.firstElementChild;
    const path = location.pathname.replace(/^\/(zh|en)(?=\/|$)/, toZh ? '/zh' : '/en');
    if (link.getAttribute('href') === path) return;
    link.href = path;
    link.lang = link.hreflang = toZh ? 'zh' : 'en';
    link.textContent = toZh ? '简体中文' : 'English';
  }

  const LINKS = '[data-layout-item="navbar-links"]:not(.fd-links-copy)';

  function mountLinks() {
    const links = document.querySelector(LINKS);
    const tabs = document.querySelector('[data-layout-item="tabs"]');
    const old = document.querySelector('.fd-links-copy');
    if (!links || !tabs) return old && old.remove();
    const hrefs = [...links.querySelectorAll('a')].map((a) => a.href).join(' ');
    if (old && old.dataset.hrefs === hrefs && old.previousElementSibling === tabs.parentElement) return;
    if (old) old.remove();
    const copy = document.createElement('nav');
    copy.className = 'fd-links-copy';
    copy.dataset.hrefs = hrefs;
    for (const a of links.querySelectorAll('a')) {
      const link = document.createElement('a');
      link.href = a.getAttribute('href');
      link.textContent = a.textContent.trim();
      if (a.target) link.target = a.target;
      if (a.rel) link.rel = a.rel;
      copy.append(link);
    }
    tabs.parentElement.after(copy);
  }

  // Kept on <html> because React owns the title element.
  function mountPageLogo() {
    const root = document.documentElement;
    const img = document.querySelector('[data-layout-item="sidebar-item"][aria-current="page"] img:is([src^="https://"], [src^="/_ext_c/"])');
    root.classList.toggle('fd-page-logo', !!img);
    if (img) root.style.setProperty('--fd-page-logo', `url("${img.src}")`);
  }

  const PINNED = 'fd-toc-pinned';
  try {
    if (localStorage.getItem(PINNED)) document.documentElement.classList.add(PINNED);
  } catch { /* storage blocked: start with the dashes */ }

  function labelTocPin(pin) {
    const pinned = document.documentElement.classList.contains(PINNED);
    const zh = location.pathname.split('/')[1] !== 'en';
    const label = pinned ? (zh ? '收起目录' : 'Collapse contents') : (zh ? '固定目录' : 'Keep contents open');
    if (pin.title === label) return;
    pin.title = label;
    pin.setAttribute('aria-label', label);
  }

  function mountTocPin() {
    const toc = document.querySelector('[data-rail="toc"] > nav');
    if (!toc) return;
    let pin = toc.querySelector('.fd-toc-pin');
    if (!pin) {
      pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'fd-toc-pin';
      pin.addEventListener('click', () => {
        const pinned = document.documentElement.classList.toggle(PINNED);
        try {
          if (pinned) localStorage.setItem(PINNED, '1');
          else localStorage.removeItem(PINNED);
        } catch { /* storage blocked: the choice lasts until reload */ }
        labelTocPin(pin);
      });
      toc.append(pin);
    }
    labelTocPin(pin);
  }

  // Keep the overlaid tabs row clear of the navbar logo regardless of its width
  // (112px matches the default logo: 16px padding + 84px logo + 12px gap).
  let observedLogo = null;
  let lastLogoOffset = '';
  const logoObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(syncLogoOffset) : null;

  function syncLogoOffset() {
    const logo = document.querySelector('[data-layout-item="navbar"] [data-layout-item="logo"]');
    const row = document.querySelector('div:has(> div > [data-layout-item="tabs"])');
    if (logo !== observedLogo && logoObserver) {
      logoObserver.disconnect();
      observedLogo = logo;
      if (logo) logoObserver.observe(logo);
    }
    if (!logo || !row) return;
    const logoRect = logo.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    if (!logoRect.width || !rowRect.width) return;
    const next = `${Math.max(112, Math.ceil(logoRect.right - rowRect.left) + 12)}px`;
    if (next !== lastLogoOffset) {
      lastLogoOffset = next;
      document.documentElement.style.setProperty('--fd-logo-offset', next);
    }
  }

  // Mintlify lazy-loads images without reserving their height, so images above a
  // linked heading push it away after the browser has scrolled to it. Scroll back
  // after each image loads, until the reader scrolls, types or clicks.
  let href = '';
  let settled = false;
  const settle = () => { settled = true; };
  for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
    addEventListener(type, settle, { capture: true, passive: true });
  }
  addEventListener('resize', syncLogoOffset, { passive: true });
  document.addEventListener('load', (e) => {
    if (e.target instanceof HTMLImageElement && e.target.closest('[data-layout-item="logo"]')) {
      syncLogoOffset();
      return;
    }
    if (settled || !location.hash || !(e.target instanceof HTMLImageElement) || !e.target.closest('[data-layout-item="content"]')) return;
    const heading = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (heading) heading.scrollIntoView();
  }, true);

  function update() {
    if (href !== location.href) {
      href = location.href;
      settled = false;
    }
    mount();
    mountSideFoot();
    mountLinks();
    mountPageLogo();
    mountTocPin();
    syncLogoOffset();
  }

  update();
  new MutationObserver(update).observe(document.body, { childList: true, subtree: true });
})();
