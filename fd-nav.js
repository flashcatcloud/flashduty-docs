// Shows an integration page's logo before its title: Mintlify renders the
// frontmatter `icon` only in the sidebar, so the title reuses that image.
// Also keeps a linked heading in view while lazy-loaded images above it load.
(() => {
  if (window.__fdNav) return;
  window.__fdNav = true;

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
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    const heading = document.getElementById(id);
    if (heading) heading.scrollIntoView();
  }, true);

  let scheduled = 0;
  function update() {
    scheduled = 0;
    if (href !== location.href) {
      href = location.href;
      settled = false;
    }
    mountPageLogo();
  }

  function schedule() {
    if (!scheduled) scheduled = requestAnimationFrame(update);
  }

  update();
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
})();
