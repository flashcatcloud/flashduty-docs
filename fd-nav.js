// Puts the theme toggle on the second header row, after the language menu, and
// the navbar links (pricing, book a demo) on the top row before the start button.
// The toggle copy forwards clicks to Mintlify's own toggle; the links copy is
// plain anchors. style.css hides both originals on wide screens (the second row
// only exists from 63.875rem up); narrower screens keep Mintlify's own menu.
// Also shows an integration page's logo before its title: Mintlify renders the
// frontmatter `icon` only in the sidebar, so the title reuses that image.
// And keeps a linked heading in view while the images above it load.
(() => {
  if (window.__fdNav) return;
  window.__fdNav = true;

  const ORIGINAL = '[data-layout-item="theme-toggle"]:not(.fd-theme-copy)';

  function mount() {
    const lang = document.querySelector('[data-layout-item="language-menu"]');
    const original = document.querySelector(ORIGINAL);
    if (!lang || !original || lang.parentElement.querySelector('.fd-theme-copy')) return;
    const copy = original.cloneNode(true);
    copy.classList.add('fd-theme-copy');
    copy.removeAttribute('id');
    copy.addEventListener('click', () => {
      const target = document.querySelector(ORIGINAL);
      if (!target) return;
      target.click();
      requestAnimationFrame(() => {
        copy.innerHTML = target.innerHTML;
        copy.setAttribute('aria-label', target.getAttribute('aria-label') || '');
      });
    });
    lang.after(copy);
  }

  const LINKS = '[data-layout-item="navbar-links"]:not(.fd-links-copy)';

  function mountLinks() {
    const links = document.querySelector(LINKS);
    const primary = document.querySelector('[data-layout-item="navbar-primary"]');
    const old = document.querySelector('.fd-links-copy');
    if (!links || !primary) return old && old.remove();
    const hrefs = [...links.querySelectorAll('a')].map((a) => a.href).join(' ');
    if (old && old.dataset.hrefs === hrefs && old.nextElementSibling === primary) return;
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
    primary.before(copy);
  }

  // Kept on <html> because React owns the title element.
  function mountPageLogo() {
    const root = document.documentElement;
    const img = document.querySelector('[data-layout-item="sidebar-item"][aria-current="page"] img:is([src^="https://"], [src^="/_ext_c/"])');
    root.classList.toggle('fd-page-logo', !!img);
    if (img) root.style.setProperty('--fd-page-logo', `url("${img.src}")`);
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
  document.addEventListener('load', (e) => {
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
    mountLinks();
    mountPageLogo();
  }

  update();
  new MutationObserver(update).observe(document.body, { childList: true, subtree: true });
})();
