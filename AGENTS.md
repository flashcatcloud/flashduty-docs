# Flashduty Documentation — Contributor and AI Agent Guide

This is the single source of truth for working in this repo, for both people and AI agents. `CLAUDE.md` is a symlink to this file, so edit only here (on Windows, clone with `git config core.symlinks true`).

## Project overview

- The official Flashduty docs, built with [Mintlify](https://mintlify.com/).
- Bilingual: `zh/` and `en/` mirror each other. **Chinese is the source of truth**, and English is translated from it.
- Product modules: **On-call** (incident management), **RUM** (real user monitoring), **Monitors** (alert rules), **AI SRE**, and the platform/developer docs.

```
flashduty-docs/
├── zh/ en/              # Docs (mirrored paths)
├── docs.json            # Navigation, tabs, theme, redirects
├── api-reference/       # OpenAPI 3.1 specs (per module, per language) → API Reference tab
├── integration-docs/    # Integration pages embedded in the product; released to the CDN and npm (see integration-docs/README.md)
├── scripts/             # api_path_redirects.py, lint_openapi.py, upload.sh, site_search.py, review.sh
├── fd-search.js         # Site search box (Mintlify runs every root .js on every page); index built by scripts/site_search.py
├── fd-ask.js            # Ask AI button + side panel (on when CONFIG.appKey is set; offline image: /_ask-ai.json)
├── style.css            # Site-wide look: color tokens, header, sidebar, links, integration grid (Mintlify loads root .css on every page)
├── home.css             # Home page only (zh/home, en/home)
├── fd-nav.js            # Integration page title logo and #anchor scroll restoration while lazy images load
├── fd-rum.js            # Flashcat RUM, loaded only on docs.flashduty.com
├── glossary.md          # zh → en terminology (the only copy; skills link to it)
├── .agents/skills/      # Agent skills (.claude/skills is a symlink to it)
├── icons/               # Brand SVGs that Lucide doesn't have
└── logo/ images/
```

## Public repository hygiene

`flashduty-docs` is a **public** repository. Every commit, PR, OpenAPI spec, doc page, and example is publicly visible and permanent:

- **Synthetic placeholders only**: Never commit real IM bot webhook URLs (Feishu/Lark, DingTalk, WeCom, Zoom, Slack, Teams, Discord, Telegram), verify tokens, Flashduty API/integration/client keys, cloud/VCS credentials, real RUM application IDs or internal app names, or real account/member/resource numeric IDs in OpenAPI specs, docs, or examples. Use clearly synthetic values such as `00000000-0000-0000-0000-000000000000`, `0123456789abcdef0123456789abcdef100`, `example-verify-token`, `example-app-id-001`, `my-web-app`, and `1000000000001`.
- **Register every published OpenAPI spec in `docs.json`**: Do not keep unreferenced or draft OpenAPI files under `api-reference/`. The offline docs bundle (`integration-docs/scripts/build-docs-bundle.mjs`) packages only specs referenced in `docs.json`.
- **Pass the OpenAPI secret lint check**: Every PR touching `api-reference/` or OpenAPI tooling must pass `python3 scripts/lint_openapi.py` and `python3 -m unittest tests/test_lint_openapi.py`.

## Commands

Install or update the CLI first: `npm i -g mint@latest`. The site uses Mintlify theme v2, which older CLI versions don't support.

```bash
mint dev                                   # local preview
mint broken-links                          # broken links (run after any content change)
mint validate                              # build validation
python3 scripts/api_path_redirects.py --check
python3 scripts/lint_openapi.py
python3 -m unittest tests/test_lint_openapi.py
(cd integration-docs && node scripts/build.mjs && node scripts/check.mjs \
  && node --test scripts/build-docs-bundle.test.mjs)
MEILI_ENDPOINT=... MEILI_API_KEY=... MEILI_INDEX=... bash scripts/upload.sh   # Meilisearch upload for the AI Q&A bot
python3 -m unittest tests/test_site_search.py   # site search records; CI syncs index flashduty-docs-site
node tests/search_smoke.mjs [base-url]          # browser check of the search box (needs playwright); runs hourly in CI
```

The site search box links each result to `page#heading-id`. `scripts/site_search.py` derives the id from the heading text the way Mintlify renders it; the offline docs image fails its build if any id is missing from the exported pages.

`mint broken-links` may report parsing errors from `.cursor/`. These are safe to ignore because `.mintignore` excludes that directory; only fix links in doc files.

## Skills

| Skill | Use it to | Resources |
| --- | --- | --- |
| `translate-zh-to-en` | Translate changed `zh/` pages to `en/`. With no uncommitted changes, it asks for a path. | `glossary.md` |
| `polish-document` | Polish structure and wording to the rules in [Writing and page design](#writing-and-page-design) | `AGENTS.md`, `components.md` (components: Steps, Tabs, callouts, …) |

Both skills live in `.agents/skills/<name>/`; `.claude/skills` is a symlink to that directory, so edit only there.

## Workflow

1. Write or edit the Chinese page in `zh/` (`.mdx`). Every page needs frontmatter `title` and `description`.
2. Register the page in `docs.json` under both `zh` and `en` (language → tab → group).
3. Translate it to `en/` at the same path, using `glossary.md`.
4. When you rename or remove a page, add a redirect in `docs.json`.
5. Run the [pre-merge checklist](#pre-merge-checklist).

## Translation rules

- Translate the frontmatter `title`, `description`, and `sidebarTitle`.
- Keep MDX component tags unchanged and translate only the inner text.
- Keep code unchanged and translate only the comments.
- Change internal links from `/zh/` to `/en/`. Keep image paths unchanged.
- zh and en must stay in sync: the same sections in the same order, and the same facts and numbers. If a page diverges, fix it in the same PR.

Terms whose translation isn't obvious (full list in `glossary.md`):

| 中文 | English | 中文 | English |
| --- | --- | --- | --- |
| 协作空间 | channel | 静默策略 | silence rule |
| 故障 | incident | 抑制策略 | inhibit rule |
| 分派策略 | escalation rule | 排除规则 | drop rule |
| 处理人员 | responders | 环节 | level |
| 认领 | acknowledge | 告警聚合 | alert grouping |
| 值班表 | schedule | 规则告警聚合 | pattern alert grouping |
| 新奇故障 | outlier incident | 智能告警聚合 | intelligent alert grouping |

## Writing and page design

### Reader first: what goes on a page

The reader is an SRE, on-call engineer, or team admin at a customer company. They open a page to finish a job: set something up, understand a behavior, decide something, or fix something. They don't know or care how Flashduty is built. Decide **what** goes on the page before deciding how to word it.

**Two tests for every paragraph:**

1. **Delete test.** If this paragraph were gone, would the reader do anything differently, expect anything differently, or get stuck? If not, delete it. Don't rewrite it ([GOV.UK](https://www.gov.uk/guidance/content-design/planning-content): publish only what meets a user need).
2. **Refactor test.** If engineering rewrote the internals without changing the console or the API, would this paragraph become wrong? If so, it describes the mechanism. Replace it with the behavior the reader observes, or delete it.

**Belongs on the page** (even when it sounds technical): limits and quotas; timings, windows, and ordering the reader can observe or must plan around; defaults; field names, payload formats, and error messages the reader types, sends, parses, or sees; required permissions and plans; data retention and what data is sent where; behavior that explains a surprise (why two alerts merged), stated as the outcome.

**Doesn't belong:**

| Don't write | Write instead |
| --- | --- |
| Internal services, queues, tables, caches, workers, shards, algorithms, SQL, retry and backoff internals | The observable result: "告警 5 分钟内无新事件则自动恢复", "同一渠道内按到达顺序处理" |
| Code identifiers, event codes, enum values, or JSON field names where the console shows a label | The console label in bold. Show the identifier only where the reader types or parses it (API, webhook, template variables, SDK) |
| Agent internals: tool names, return codes, prompt or model routing, internal drafts | What the user sees the agent do, and what they can configure |
| How a check is enforced ("直接访问 URL 也绕不过去"), every button and toast, verbatim empty-state copy | The rule and its outcome in one line |
| Roadmap and hedges: "未来会支持", "后续版本开放", "目前", reserved switches, features that are offline | Only what works today. Release history goes in `changelog/` |
| Version-change narration in reference pages ("现已并入", "旧类型已不存在", past compatibility deadlines) | The current state. Keep a version gate only as one line ("需要 Edge v0.75 及以上") when the reader must check their version |
| Internal hosts or IPs, staff emails, tenant or customer names, test strings, internal headers or indexes in samples | `example.com`, `10.0.0.1`, `user@example.com`, realistic but fictional values |
| Marketing: "价值与优势", "创新技术", unsourced percentages, claims about competitors without a public source | What the feature does, with a real number when there is one |
| Background tutorials for other products (how LDAP works, running a test server) | One prerequisite line and a link to the vendor's docs |

**Page types.** Each page does one job ([Diátaxis](https://diataxis.fr/)). When a page needs a second job, link to it instead of embedding it.

| Page | Opens with | Then |
| --- | --- | --- |
| Setup guide (integrations, SSO, SDK install) | One sentence: what you get. Prerequisites (role, plan, version) | Steps, one action each → how to verify → optional settings → troubleshooting. Integration pages: overview → get the push URL (dedicated/shared) → configure in the tool → payload / alert key / severity mapping → verify → FAQ → troubleshooting |
| Feature page (concept and behavior) | 1–2 sentences: what it does and when to use it | How it behaves from the reader's side (rules, order, timing) → choices and trade-offs → limits → links to setup and reference |
| Reference (fields, variables, API, SDK options) | One line: where these appear | One row per item in console or API order: name, allowed values, default, limit, one sentence. No steps |
| FAQ / troubleshooting | The symptom or the exact error text, as the title | Likely cause → fix → what to send support |

**Every page is page one.** Readers land from search ([Every Page is Page One](https://everypageispageone.com/the-book/)). The title and first two lines say what the page is for, so a reader who arrives cold knows whether to stay ([NN/g](https://www.nngroup.com/articles/f-shaped-pattern-reading-web-content-discovered/): readers weight the first two paragraphs most; [Wikipedia lead](https://en.wikipedia.org/wiki/Wikipedia:Manual_of_Style/Lead_section)).

### Principles → rules

These rules adapt Steve Krug's *Don't Make Me Think* (usability) and Robin Williams' *The Non-Designer's Design Book* (《写给大家看的设计书》, visual design) to these docs.

| Principle | What it means | Rule here |
| --- | --- | --- |
| Self-evident pages | A reader should know what a page is for and what to do next without having to think about it. | Open with 1–2 sentences on what the feature does and when to use it. No marketing preamble. |
| Readers scan | People skim headings, the first words of each paragraph, and tables. | Use descriptive H2s, short paragraphs, lists for parallel items, and tables for parameter matrices. |
| Omit needless words | Cut what the reader doesn't need, then cut more. | Delete filler ("强大的", "灵活的"), restated intros, and any FAQ that repeats the body. |
| Task first | Readers arrive with a job to do. | Order the page as: what it is → how to set it up → how it behaves → FAQ → related pages. |
| Consistent names | A link should land on a page that carries the same name. | Link text = the target's title/sidebarTitle. Use one term per concept (see glossary). |
| Persistent navigation | Readers need to know where they are. | Put each page in the nav once. Don't keep orphans or duplicates. Rename only with redirects. |
| Follow conventions | Familiar patterns cost nothing to learn. | Reuse the existing page templates and Mintlify components as intended. |
| Contrast | Make important things clearly different, or don't make them different at all. | Bold only real UI labels and true key terms. One callout per point, used for warnings and prerequisites only. |
| Repetition | Repeating the same pattern ties pages together. | Same section order, heading wording, and callout usage across sibling pages (all integrations, all IM pages). |
| Alignment | Every element should line up with something. | Indent images, code, and tables inside numbered steps (3 spaces) so lists don't break. |
| Proximity | Related things belong together. | Keep a rule next to the step it affects. Put FAQ at the end, not in the middle. |

### Language style

Paraphrased from 阮一峰《[中文技术文档的写作规范](https://github.com/ruanyf/document-style-guide)》 (zh) and the [Google developer documentation style guide](https://developers.google.com/style) (en; the [Microsoft Writing Style Guide](https://learn.microsoft.com/style-guide/welcome/) breaks ties). Read the sources for edge cases. The rules below override them where they differ.

**Both languages**

- Address the reader directly: **您** in zh docs (never 你), **you** in en. (The blog in `flashduty-website` uses impersonal phrasing or 用户 instead. Don't copy blog voice here, or docs voice there.)
- Use active voice and present tense. Prefer affirmative sentences, and never use double negatives ("不是不能" → "可以").
- Keep sentences short: zh about 20 characters per clause, and split anything over 40; en under about 25 words. Put one idea in each sentence and one topic in each paragraph.
- Make every pronoun's referent obvious (该 / 其 / 此 / it / this). If it's ambiguous, repeat the noun.
- Don't stack adjectives before a noun, and drop hype words (see the AI-voice list below).

**中文**

- Titles: no H1 → H3 skips, no lone child heading (a single H3 under an H2), a child heading shouldn't repeat its parent's words, avoid H4, and don't put end punctuation on titles.
- Use a formal register. No colloquialisms (东西、搞、弄、挺、啥、咱们、就行、其实、反正), and no rare, made-up, or classical-Chinese wording.
- Use 的 / 地 / 得 correctly: adjective + 的 + noun, adverb + 地 + verb, verb + 得 + complement.
- Put a half-width space between Chinese and Latin letters or digits (`使用 API`、`5 分钟`). Don't put a space next to full-width punctuation.
- Use full-width punctuation in Chinese sentences (，。：；？（）“”), with `、` between list items and 和 before the last one. Use half-width `:` in times and half-width punctuation in all-English sentences. Avoid ！, and never chain one comma after another to the end of a paragraph.
- On first use, give the English term a Chinese gloss, e.g. 服务等级目标（SLO）, or SLO（服务等级目标）when the English is better known. After that use one form only. Use singular nouns when translating plurals.
- Numbers: use half-width Arabic digits, and add a unit space when the unit is English (`64 KB`). Don't use 等 after a list that ends in ⋯⋯.

**English**

- Use a friendly, direct, and plain tone. Contractions are fine (don't, it's). Avoid "please" in instructions, "simply"/"just"/"easy", and Latin abbreviations (write "for example", not "e.g.").
- Use sentence case for titles and headings. Use the serial (Oxford) comma.
- Write numbers zero to nine as words in prose and 10+ as digits. Always use digits with units, versions, and UI values.
- Spell out an abbreviation on first use unless it's better known than the expansion (API, URL, SSO).
- Link text names the destination (the target page's title), never "click here" or "this page".
- Use UI labels exactly as shown, in bold. Use "select", not "click on".

**AI voice and filler: don't**

- Inflated significance: 标志着、至关重要、深远影响、赋能、助力、打造、全方位、一站式、无缝、强大 / crucial, pivotal, seamless, robust, leverage, empower, unlock, game-changing.
- Vague attribution: 业界普遍认为、越来越多的团队 / "many teams", "experts say", with no named source.
- Formulaic scaffolding: 不仅⋯⋯更⋯⋯、不是⋯⋯而是⋯⋯、值得注意的是、总而言之、a summary line closing every section, padded lists of three, and sentences that end in 从而⋯⋯ / "thereby".
- Dramatic devices: 答案是——、结果呢？ / "The answer?".
- Over-formatting: bold everywhere and "**Term**: explanation" lists where a sentence works.

The blog's Vale rules ([flashduty-website#253](https://github.com/flashcatcloud/flashduty-website/pull/253)) encode most of this list. Docs don't run Vale yet, so check by hand.

### Components

- Prefer Mintlify components where they fit: `<Steps>`, `<Tabs>`, `<Note>`, `<Callout icon="lightbulb">` (tips), `<Warning>`, `<Frame>`, `<CodeGroup>`, `<Accordion>`. See `.agents/skills/polish-document/components.md`.
- Theme v2 has no `<Tip>` or `<CardGroup>`, and HTML `<details>` renders nothing. Use `<Callout icon="lightbulb">`, `<Columns cols={2}>`, and `<Accordion title="...">`.
- Icons use [Lucide](https://lucide.dev/icons) names (`docs.json` sets `icons.library` to `lucide`). Lucide has no brand logos, so brands point at an SVG in `icons/` (for example `icon="/icons/slack.svg"`).
- For yes / no / partial in tables, write `✅`, `❌` and `⚠` (U+26A0 without the variation selector, or Safari shows the yellow emoji). `style.css` draws them as Lucide icons through a small font, so do not use an `<Icon>` or another symbol for this. Code blocks keep the plain characters.
- Write breakpoints as plain `@media (width …)` rules. When Ask AI is docked to the side, `fd-ask.js` shifts every width breakpoint on the page, the theme's included, by the panel's width.

**Adding an integration page**

1. Set `icon` in the frontmatter to the logo URL the website uses, for example `https://www.flashduty.com/integrations/jenkins.svg`. It shows in the sidebar and before the title. Without a logo, use a Lucide name; the title then shows no icon.
2. For an alert or change integration, add a tile to `on-call/integration/{alert,change}-integration/overview.mdx`, in zh and en. Copy an existing `<a className="fd-int">` tile, and use the category and order of the website's [integrations page](https://www.flashduty.com/integrations).
3. If the product connects through the email integration and has no type of its own, add the `fd-int-tag` label (邮件接入 / Via email) to the tile.

### Visual design

The docs use Mintlify theme v2 with the `sequoia` theme, adjusted in `style.css` for Flashduty's brand tokens while keeping Sequoia's native layout skeleton (two-row header, top-right language and theme controls, structural 1px grid lines, and always-visible table of contents).

| Element | Rule |
| --- | --- |
| Primary color | `#6161C7` in light mode. In dark mode, `#8181D5` for fills and `#9E9FFD` for text |
| Where primary is used | Links, active header tab underline, card icons, and the current item in the sidebar, the table of contents, and `<Tabs>`. The start button is black (white in dark mode) |
| Sidebar | Group titles are strong and medium weight, pages are secondary gray, and the current page has a 10% primary tint |
| Header | Sequoia's native two-row header from 1022px up: top row holds logo, centered Search + Ask AI bar, start button, and theme toggle; second row holds tabs on the left and Pricing / Talk to us / language menu on the right, with internal cell vertical dividers hidden so nothing misaligns against the sidebar or TOC rails. Below 1022px the mobile header and menu button stay |
| Page background | `#FAFAFB` light, `#161618` dark (kept in sync between `docs.json` and `style.css`) |
| Lines | 8% black or 9% white (`--stroke-main-base`), keeping Sequoia's 1px structural frame lines while hiding decorative corner dots |
| Table of contents | Sequoia's native always-visible right-hand table of contents |
| Language and theme | Top-right header across all desktop pages (language menu with label in the second row, theme toggle in the top row) and in the mobile menu on narrow screens |
| Tables | Up to 5 columns, column widths follow the content (`min-width: 4.5rem`). With 6 or more, columns share the width equally. Muted 12px headers and 5% row dividers |
| Corners | 8px base (`--mint-border-radius`) |
| Cards, accordions, code blocks | Mintlify Sequoia native defaults (avoid overriding built-in component layouts) |
| Callouts | Mintlify native defaults (supports explicit `title` props); titleless `<Callout>` body text stays regular weight (400) |
| Fonts | Inter for all Latin text, set in `docs.json`. Chinese page titles (H1 and the home title) use condensed Glow Sans SC; all other Chinese text, H2 included, uses the system font. Bold is always weight 500, headings and `**strong**` included; do not use 600 or above |
| Layout | 90rem maximum width, centered |
| Links in body text | Primary color with subtle underline and 72% opacity on hover; no icon on internal links, external links use Mintlify's default external arrow. Linked inline `<code>` renders as a tinted pill without an underline below it |
| Logos | On a white tile, in both light and dark mode |

When you change styles:

- Use the CSS variables (`--text-main-*`, `--text-brand-base`, `--surface-*`, `--stroke-*`) instead of fixed colors, so dark mode follows.
- Select elements by `data-layout-item` or `data-component-item`. Mintlify's class names change between releases.
- Mintlify's own `!important` utilities sit in a CSS layer and win over `!important` in `style.css`. If a background color won't apply, paint it with `background-image`.
- Mintlify re-renders the header on navigation. Scripts that add elements (`fd-nav.js`, `fd-ask.js`) must put them back and must not add them twice.
- Don't nest CSS rules (`&`). Browsers older than Chrome 112, Safari 16.5 and Firefox 117 drop them.
- Don't write inline styles or per-page CSS in `.mdx` files. The exceptions are the home page (`home.css`) and the logo URL on integration tiles.
- Check the result in zh and en, light and dark mode, and at phone width.

### Images

Host every doc image on OSS and reference the CDN URL. Don't commit image files to this repo, and don't use local paths such as `/images/...` or relative paths.

- Bucket: `flashduty-docs` (region `oss-cn-beijing`), directory `images/png/`, served as `https://docs-cdn.flashduty.com/images/png/<name>.png`.
- Recommended: the VS Code / Cursor extension **Aliyun OSS Upload Image** (`vvkee.aliyun-oss-upload-image`). Configure it once in the editor's **user** settings:

```json
{
  "aliyun.accessKeyId": "<YOUR_ACCESS_KEY_ID>",
  "aliyun.accessKeySecret": "<YOUR_ACCESS_KEY_SECRET>",
  "aliyun.bucket": "flashduty-docs",
  "aliyun.region": "oss-cn-beijing",
  "aliyun.remotePath": "images/png",
  "aliyun.domain": "https://docs-cdn.flashduty.com"
}
```

  In a Markdown editor, `Shift+P` uploads the clipboard image and `Shift+O` uploads a chosen file; the extension names the file by content MD5, inserts the CDN URL, and re-uploading the same image reuses the same URL. For `.mdx` files, upload from any `.md` file and paste the URL in. Use your own RAM credentials — ask a maintainer if you don't have them. **Never commit AccessKeys, paste them into docs or PRs, or put them in repo files.**
- Manual alternative: upload the file to the same bucket and directory with the OSS console or `ossutil` using your own credentials, then reference `https://docs-cdn.flashduty.com/images/png/<file name>`.
- zh and en use the same image URL. Describe what the image shows in `alt`; don't use file names or timestamps.

### Dos

- **State the rule and its outcome in 1–3 lines**, then add a relative link to the details (`/zh/...`, never an absolute docs URL).
- **Write UI paths with →**, for example **配置中心 → 自定义表单**.
- **Use tables for parameter or option matrices** (field / required / description; mode × capability).
- **sidebarTitle**: use the short product or feature name and drop suffixes such as "集成"/"integration" (`title: "Stripe 告警集成"`, `sidebarTitle: "Stripe"`).
- **Keep one source for each number** (limits, prices, thresholds). Reuse it via a Mintlify snippet or a link, and when two pages conflict, fix both in the same change.
- **Verify facts against product code** (for example `fc-foundation-app/packages/oncall` and the backend repos) or ask the product owner. Never guess. If you can't confirm something, leave it unchanged and flag it in the PR.
- **Use stable anchors**: add `<span id="..."></span>` before a heading that is linked from elsewhere, instead of guessing CJK slugs.

### Don'ts

- **Don't** start accordion titles with "展开…" or "Click to expand". The title should be the question or the topic.
- **Don't** put `---` right under a heading, or between sections. Headings already separate them.
- **Don't** stack callouts (Note + tip + Warning in a row) or bold half a paragraph.
- **Don't** use timestamps or file names as image `alt` text. Describe what the image shows.
- **Don't** use duplicate or competing names for one thing (状态页 vs 状态页面, 控制台 vs 后台, 自定义操作 vs 自定义动作), or keep two pages for one feature (for example the two Go SDK pages, now merged).
- **Don't** let numbers conflict across pages or languages (for example 99% vs 99.5%, or < 1s vs < 500ms).
- **Don't** copy-paste another product's name into an integration page. Check every product name against the page title.
- **Don't** use `<Card>`s without `href` for plain lists. Cards look clickable; use a list instead.
- **Don't** put FAQ in the middle of a page, or number headings ("一、", "2.").
- **Don't** keep orphan pages (in the repo but not in the nav). Merge or delete them, and add redirects.

### Before / after

Status page creation limits (zh):

```diff
- **创建状态页的两条准入规则**：列表页入口与创建页本身都会校验，直接访问创建页也绕不过去。
- - **订阅过期或被停用时不能新建**：列表页的创建按钮被禁用；直接打开创建页会返回一个空状态页，标题为「订阅已过期，暂时无法新建」……主按钮变为 **立即续费**（另有 **返回列表**）。
- - **内部状态页要求专业版及以上**：创建页可被直接访问（`/status-page/create?type=internal`），所以……
+ 以下情况无法新建状态页（已创建的状态页不受影响，仍可编辑和发布事件）：
+ - 订阅过期或被停用：续费后可继续创建。
+ - 内部状态页：需专业版及以上。
+ 详见[订阅过期后会发生什么](/zh/platform/pricing#订阅过期后会发生什么)。
```

Feature intro (zh):

```diff
- 聚合视图提供了一个不同的视角来查看故障，您可以定义不同的聚合维度。聚合维度的本质是实时 Group By，比如按照严重程度来聚合查看。
+ 聚合视图按您定义的维度对故障做实时 Group By，例如按严重程度分组查看。
```

Best-practice cards → list:

```diff
- <Columns cols={2}>
-   <Card title="记录 request_id" icon="clipboard-list">保存每次请求返回的 `request_id`……</Card>
- </Columns>
+ - **记录 request_id**：保存每次请求返回的 `request_id`，便于排查和技术支持。
```

## Retired features

- The Monitors targets feature and the monit-agent integration are retired. Don't recreate `zh/monitors/targets/*` or `en/monitors/targets/*`, restore their navigation, or describe target lists and per-row AI analysis as available. Residual routes or components in source code are not evidence of a supported feature. Keep the overview URL redirects to the Monitors quickstart.

## Pre-merge checklist

- [ ] `mint broken-links` and `mint validate` pass.
- [ ] `python3 scripts/api_path_redirects.py --check`, `python3 scripts/lint_openapi.py`, and `python3 -m unittest tests/test_lint_openapi.py` pass (no real webhook URLs, tokens, or API keys in specs or docs).
- [ ] The integration-docs build/check/test pass when integration pages changed.
- [ ] Headings and anchors diffed before/after: no section lost, and every `#anchor` link still resolves.
- [ ] Renamed or removed pages have redirects in `docs.json`, and new pages are in the nav for both languages.
- [ ] zh and en are updated together, with matching sections and numbers.
- [ ] Style or script changes are checked in zh and en, light and dark mode, and at phone width.
- [ ] New integration pages have an `icon` and, for alert and change integrations, a tile on the overview page.
- [ ] Images use OSS-hosted CDN URLs (see [Images](#images)); no local image files are committed.
- [ ] Changed prose passes the [language style](#language-style) rules: 您/you, no AI-voice words, spaces between Chinese and Latin text, and no clause over 40 characters.
- [ ] Changed pages pass [Reader first](#reader-first-what-goes-on-a-page): no internals the reader can't act on, no internal hosts or names in samples, no roadmap, and every limit, default, and error message the reader needs is still there.
- [ ] Facts and numbers are checked against product code or the owner. Unverified items are listed in the PR description.
- [ ] Commits are pulled with `git pull --rebase` and grouped logically (one area per commit).
