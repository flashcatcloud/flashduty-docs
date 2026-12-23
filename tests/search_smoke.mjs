// Browser check of the docs search box (fd-search.js) on a running site.
//
//   node tests/search_smoke.mjs [base-url]      default https://docs.flashduty.com
//
// Needs the `playwright` package and a Chromium (npx playwright install chromium).
// Exits non-zero and prints every failed check; .github/workflows/site-search-check.yml
// runs it hourly against the hosted site and raises an alert on failure.
import { chromium } from 'playwright';

const base = (process.argv[2] || 'https://docs.flashduty.com').replace(/\/$/, '');
const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failures.push(name);
};

const overlayShown = (page) => page.evaluate(() => {
  const el = document.querySelector('.fds-overlay');
  return !!el && getComputedStyle(el).display !== 'none';
});
const titles = (page) => page.$$eval('.fds-item', (items) => items.map((a) => a.innerText.replace(/\s+/g, ' ')));
const waitHits = (page) => page.waitForSelector('.fds-item', { timeout: 15000 }).catch(() => null);

const browser = await chromium.launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/zh/on-call/channel/escalation-rule`, { waitUntil: 'networkidle' });
  const left = () => page.evaluate(() => document.querySelector('h1').getBoundingClientRect().left);
  const x0 = await left();

  // The navbar entry opens our dialog, not the built-in one.
  await page.click('[data-layout-item="search-entry"]');
  await page.waitForTimeout(300);
  check('navbar entry opens the search dialog', await overlayShown(page));
  check('built-in search prompt is not shown', (await page.getByText('mint login').count()) === 0);
  check('page does not shift when the dialog opens', Math.abs((await left()) - x0) < 0.5);

  await page.fill('.fds-input', '静默');
  await waitHits(page);
  const zh = await titles(page);
  check('zh query 静默 finds 静默策略 in the top 3', zh.slice(0, 3).some((t) => t.includes('静默策略')), zh[0] || 'no results');

  // Arrow keys move the selection; Esc closes for real (not only the hidden flag).
  await page.keyboard.press('ArrowDown');
  check('ArrowDown moves the selection', await page.evaluate(() => document.querySelector('.fds-item[aria-selected="true"]')?.dataset.i === '1'));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check('Esc closes the dialog', !(await overlayShown(page)));

  // Cmd/Ctrl+K opens it; a click outside the panel closes it.
  await page.keyboard.press('ControlOrMeta+k');
  await page.waitForTimeout(200);
  check('Cmd/Ctrl+K opens the search dialog', await overlayShown(page));
  await page.mouse.click(1200, 800);
  await page.waitForTimeout(200);
  check('a click outside closes the dialog', !(await overlayShown(page)));
  check('page does not shift after closing', Math.abs((await left()) - x0) < 0.5);

  // Enter opens the top result in place and scrolls to its heading.
  await page.evaluate(() => { window.__fdsSmoke = 1; });
  await page.keyboard.press('ControlOrMeta+k');
  await page.fill('.fds-input', '静默');
  await waitHits(page);
  const target = await page.$eval('.fds-item[aria-selected="true"]', (a) => a.getAttribute('href'));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3000);
  const [path, hash] = target.split('#');
  check('Enter opens the selected result', decodeURIComponent(new URL(page.url()).pathname) === path, decodeURIComponent(page.url()));
  check('Enter navigates without a full reload', await page.evaluate(() => window.__fdsSmoke === 1));
  if (hash) {
    const top = await page.evaluate((id) => document.getElementById(id)?.getBoundingClientRect().top, decodeURIComponent(hash));
    check('the heading is scrolled into view', top !== undefined && top >= 0 && top < 860, String(top));
  }

  // English pages search the English records.
  await page.goto(`${base}/en/home`, { waitUntil: 'networkidle' });
  await page.keyboard.press('ControlOrMeta+k');
  await page.fill('.fds-input', 'silence');
  await waitHits(page);
  const en = await titles(page);
  check('en query silence finds Silence rules in the top 3', en.slice(0, 3).some((t) => /silence rules/i.test(t)), en[0] || 'no results');

  check('no uncaught page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed: ${failures.join('; ')}`);
  process.exit(1);
}
