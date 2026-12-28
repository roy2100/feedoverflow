# CLAUDE.md

Constraints live here; the reasoning behind them lives in the linked `docs/plan-*.md`. When a
rule here looks arbitrary, read its plan doc before changing it — most of them are scar tissue.

## Commands

```bash
npm run dev              # Go server (3002) + client (3000) in parallel
npm run server / client  # individual processes (server → `cd server-go && go run .`)

npm install && cd client && npm install   # client + root tooling deps (Go backend uses go modules)

# Tests
cd server-go && make check      # fmt-check + lint (vet + staticcheck) + offline unit tests
cd server-go && make test-int   # live-network suites (build tag itest)
cd client && npm test            # vitest suites (jsdom)

# Lint & format (client only, via oxc; Go backend uses gofmt/staticcheck through its Makefile)
npm run fmt && npm run lint:fix   # after changes — auto-format + auto-fix
npm run fmt:check && npm run lint # before commit — must both pass clean

# Deploy (full runbook: docs/rathole-vps-tunnel.md)
./scripts/deploy.sh              # build + sync to ~/Deploy/feedoverflow, kickstart the launchd service
launchctl kickstart -k "gui/$(id -u)/com.feedoverflow.app"   # force restart
tail -f ~/Deploy/feedoverflow/logs/app.log    # structured NDJSON (slog)
```

Do not silence lint errors or rewrite business logic just to make `lint` pass — if a correctness
rule flags real intent, surface it rather than auto-suppressing.

## Workflow

Single-person project — edit and commit directly on `main`. No feature branches or PRs required.

## UI Framework (`underreact`)

This project uses vendored `underreact`. Read `client/src/vendor/underreact/AGENTS.md` and
`client/src/vendor/underreact/x/AGENTS.md` before writing or modifying `.tsx` files.
Run `npm run check:jsx` in `client/` after editing `.tsx` files.

## Styling

Components use inline styles with tokens from `client/src/index.css`: `--text-*` for font size,
`--radius-*` for radius, and `--weight-*` for font weight, never a literal number. Exceptions: 50%,
the article title's `clamp()`, `em` sizes inside `.rss-article`, SVG text size attributes, and
`TrendChart`'s data marks. `docs/plan-style-scale.md`; completion notes are in `docs/todo-style.md`.
`client/src/__tests__/styleScale.test.ts` enforces the scale through the TypeScript AST and parses
CSS too. Raw colors have a ceiling per value in `style-colors.baseline.json`: lower/remove entries
when migrating to tokens; never raise them to pass a test. For UI spacing, use the neighbouring
values instead of reintroducing 3, 5, 7, 9, 13, 18 or 22px; prose `em` spacing stays relative.

Hover color is a `.hover-*` class in `index.css`, never `onMouseEnter` writing to `element.style`.
Handlers are for logic: the rows in `FeedsPanel` and `CollectionsPanel` reveal actions and disarm a
pending delete from React state.

Visual design reference lives in Stitch project `14960838781610591319` ("FeedOverflow —
Commercial-Grade RSS Reader Polish") with design system `assets/647ef5bc3725406ea02e5346ace45582`
(Daylight Editorial palette: `#f6f2f7` / `#fbf8fc` / `#ffffff`, primary `#004642`, monochrome
sidebar icons). Reuse this project and design system when generating new screens or modals rather
than creating a new project; existing screens cover the desktop three-pane workspace
(`528ebafcfb3447948714b928a905b809`), Manage Feeds modal (`9a4bfa36b5914ffab234e2e37b30a7f8`),
Add Feed modal (`238a7a4f996c4d70ab12eaed3ebb630f`), and Settings modal
(`508ae1e1a914495699ec0a78b9f9f44d`).

## Deployment

Single-user macOS app, publicly reachable at `https://rss.royl.uk:8443` via a rathole tunnel to an
Aliyun VPS running Caddy (TLS); the app itself runs on the Mac. Session-cookie auth
(`AUTH_USER`/`AUTH_PASS`) gates public access. Local-only traffic and the MCP server go through the
unauthenticated loopback API on `127.0.0.1:4002` (`LOCAL_API_PORT`), which is never tunneled.
Runbook: `docs/rathole-vps-tunnel.md`.

## Architecture

Three-panel RSS reader: **sidebar → article list → reader pane**.

The app durably persists **every** fetched article (not just starred ones) into `article_states`
for offline stats/research — every fetch path (on-demand reads, background refresh, startup
warming, the poller) goes through one shared chain (`internal/cache` → `internal/store`), with no
per-feed item cap and a 2GB DB size cap. There's no read/unread feature — articles only carry a
starred flag.

```
server-go/          Go backend (cgo binary, port 3002 — chi router, mattn/go-sqlite3)
  main.go           entrypoint: config → DB → logger → both listeners → background jobs
  internal/config   env config (PORT, LOCAL_API_PORT, RSS_DB, AUTH_*, DB_MAX_SIZE_MB, PUSH_SUBJECT, ...)
  internal/httpapi  Server struct + NewPublicRouter / NewLocalRouter; per-domain handlers
  internal/mcp      MCP server (Streamable HTTP) — 15 tools, mounted on NewLocalRouter only
  internal/db       SQLite open (WAL), schema + migrations
  internal/auth     session login/logout + per-request gate + login rate-limit
  internal/store    article_states writes — persist upserts, feed writes, adopt-orphans
  internal/cache    refreshFeed fetch chain + ensureFresh (TTL) + startup warming
  internal/favicon  favicon_cache read-through
  internal/jobs     poller, maintenance (orphan cleanup + size-cap + VACUUM), resource monitor
  internal/push     Web Push (VAPID) sender for per-feed update notifications
  internal/translate OpenAI-compatible client for per-feed LLM title translation
  internal/feed     gofeed RSS wrapper
  internal/ssrf     SSRF guard for outbound content/favicon fetches
client/             Vite + React + TypeScript (port 3000)
  src/App.tsx       top-level layout/auth/audio owner
  src/store.ts      zustand store — feeds/articles/views + all fetch logic
  src/types.ts      shared client types, mirrors server-go/internal/model
  src/components/   FeedSidebar, ArticleList, ArticleReader, ModalOverlay, ManageModal (+ its
                    FeedsPanel / CollectionsPanel / AddFeedPanel bodies), SettingsModal,
                    PodcastPlayer, LoginForm
  src/pages/        mobile single-pane wrappers (FeedsPage, ListPage, ReaderPage)
```

The mobile panel (订阅源 → 列表 → 文章) splits by platform (`lib/mobileHistory.ts`,
`hooks/useSwipeBack.ts`, `navigateMobile` in `App.tsx`):
- **iOS WebKit (`IS_IOS_WEBKIT`)**: plain React state + custom left-edge JS swipe (`useSwipeBack`),
  with **no** `pushState` or `popstate` listener. WebKit's native swipe-back snapshot locks out
  consecutive swipes until the snapshot is removed (causing an un-highlighted → highlighted flash
  and a pause before a second swipe), and `window.navigation`'s `NavigateEvent.intercept()` on a
  same-document `traverse` froze that snapshot for ~3s. `useSwipeBack` drives the existing
  `data-back-gesturing` / `--back-progress` / `--back-travel` CSS variables at 60fps with zero
  React re-renders and uses `flushSync` on commit so `data-rel` updates in the same frame — giving
  immediate, interruptible consecutive swipes.
- **Android (PWA & WebView APK)**: mirrored into browser history (`pushState` / `history.go`) so
  system back walks the panels; backward moves are guarded against double-taps by
  `pendingPopTargetRef` and commit only in `popstate`. `PopStateEvent.hasUAVisualTransition`
  (Chrome 118+) skips the CSS slide whenever the browser already played a native predictive-back
  transition.

Since iOS 26 an installed web app gets a system Liquid Glass blur over its top ~40pt, drawn above
the page. It is **accepted as-is** — don't try to fix it again. Both attempts failed on an iOS 27
device: no CSS or meta switches it off, an opaque (`default`) status bar style made no difference,
and padding the root below it left a blank band that looked worse than the blur.

Every modal renders through `ModalOverlay` — one portal, one backdrop, one Escape handler, one copy
of the keyframes. Backdrop dismiss requires the backdrop to own **both** the `pointerdown` and the
`click`: a `click` targets the nearest common ancestor of press and release, so an
`e.target === e.currentTarget` check alone closes the modal when a text drag-selection ends on the
backdrop. `onEscape` exists for modals whose Escape unwinds an inner step first (ManageModal's
sub-views); the backdrop still closes outright.

**Everything the sidebar lists is managed in one modal.** `ManageModal` is a shell — tab bar,
title, close button, Escape — over three bodies: `FeedsPanel` (订阅源), `CollectionsPanel` (合集),
and `AddFeedPanel`, which is a *sub-view* of the 订阅源 tab rather than a tab of its own. Its
`手动添加 | 导入 OPML` strip is two **methods**; the shell's tabs are two **things** — different
axes never share a row, and a sub-view replaces the tab bar rather than nesting under it (which is
also why an open collection editor can't have its unsaved rules swapped out from under it). The
shell owns all navigation, so the panels hold no `editing` state and no `ModalOverlay` of their
own. Entering at a sub-view (the toolbar's `+`) makes backing out of it *close* the modal —
`subIsEntry` — so a mis-clicked `+` never costs two Escapes. Rationale:
`docs/plan-merge-manage-modals.md`.

Three sidebar controls, three meanings, no overlap: 刷新, 管理 (`SquarePen` → ManageModal), 添加订阅
(`+` → ManageModal's add sub-view). The gear belongs to 设置 in the footer alone — it is
configuration, not content, and a second gear in the header meant two different things. 合集 has no
control of its own in the nav: the section is a plain list that renders only when non-empty, like
订阅源.

TypeScript, type-stripped by Vite/Vitest. `npm run typecheck` (`tsc --noEmit`, in `client/`) is
the type gate — Vite does not type-check.

**Data flow:** `store.ts` owns app state (`feeds`, `collections`, `articles`, `selectedView`,
`selectedArticle`, `starredCount`); components subscribe via `useStore`. `selectedView`:
`{ type: 'all' | 'today' | 'starred' | 'podcast' | 'history' | 'feed' | 'collection' | 'search' | 'trend',
feed?, collection?, query?, scope?, days?, day? }`. Star uses optimistic updates — mutate local state immediately,
fire-and-forget POST to sync.

**Vite proxy:** `/api/*` → `http://localhost:3002`.

**UI signal-to-noise:** don't repeat information the current context already makes obvious (e.g.
hide the per-row feed name when a single feed is selected), keep labels in one consistent
language, drop stale/redundant chrome.

### Server (`server-go/`)

- **Two listeners share the same handlers.** `NewPublicRouter()` (all interfaces, auth-gated,
  static+SPA) and `NewLocalRouter()` (loopback `127.0.0.1:LOCAL_API_PORT`, no auth, also mounts
  `/mcp`). Auth is decided by which socket the request arrived on, not a header.
- RSS fetched via `gofeed` through the refresh chain: fetch upstream → persist all items into
  `article_states` → stamp `feeds.last_fetched_at`. No separate items cache — list endpoints read
  straight from `article_states`. `ensureFresh` per request: fresh → serve as-is; stale →
  background refresh; brand-new feed → await one fetch. Persist **upserts** on `article_id`:
  re-fetched items refresh content fields but never touch `is_starred`; `feed_id`/`feed_name`/
  `feed_url` are insert-only, so a live feed never re-homes an article. `content_updated_at`
  stamps only on genuine content changes.
- Deleting a feed purges its non-starred rows; starred rows keep `feed_url`, so re-adding the same
  URL re-adopts them (`adopt-orphans`).
- **Replacing a dead source is an edit, not a delete + re-add.** `PATCH /api/feeds/:id` takes a
  `url`; `feeds.id` never changes, so history stays continuous under it. The edit rewrites its own
  rows' `feed_url` (the one sanctioned exception to the insert-only rule above — a feed restating
  its own address, not another feed re-homing rows), parses the new URL upstream before storing it,
  and clears `last_fetched_at` so `EnsureFresh` takes its background-refresh branch. Why delete +
  re-add cannot substitute: `docs/plan-edit-feed-url.md`.
- Maintenance (`internal/jobs/maintenance.go`): orphan cleanup (non-starred rows whose feed is
  gone) + size cap (`DB_MAX_SIZE_MB`, default 2GB — trims oldest non-starred articles to 90%, then
  `VACUUM`s). Starred articles are never deleted.
- Article IDs: `md5(link || title+pubDate)` truncated to 12 chars.
- Podcast playback position lives in `article_states.play_position` (whole seconds), not the
  browser. Every write is an `UPDATE` — a ping carries only an id and a number, so inserting on a
  miss would mint a title-less row visible in every list. Non-NULL means "worth resuming"; the
  *client* decides an episode is finished and sends `DELETE`, so there is no duration column. `GET`
  caps at the 200 most recent (`play_updated_at`) and the client hydrates a map from it once at
  startup — the resume seek must stay synchronous with the play gesture. Rationale:
  `docs/plan-podcast-progress-sqlite.md`.
- **Chapter timestamps in show notes seek the player.** The reader turns `m:ss` / `h:mm:ss`
  runs in an episode's body into `<button data-seek>` — only when the article has an
  `audioUrl` — through one parser (`lib/timestamps.ts`) shared by the HTML walker and the
  plain-text branch. The HTML pass edits the DOM in the post-render effect, never the HTML
  string (a clock inside an `href` must not match), and skips `a`/`code`/`pre` — except a
  link whose *whole* text is one clock (Substack's `(<a href="youtube…&t=155s">02:35</a>)`),
  which is a chapter link to another player and is replaced by the button. The click is
  `onPlay(article, seconds)`: `App.handlePlay` treats `startAt` as "play from there" — it
  overrides the stored resume on a fresh load and seeks in place on the loaded episode, parked
  on the same `loadedmetadata` hook as the resume until the source has metadata. Rationale:
  `docs/plan-podcast-chapter-seek.md`.
- **Collections** (`合集`) are saved queries over `article_states`, not sources: a collection is the
  *union* of its rules, each rule `feed AND include AND NOT exclude`, and it fetches nothing — no
  cache entry, no poller slot, no freshness handling, like `/api/all-articles`. The endpoint runs
  **one query per rule and merges in Go** (keeps the SQL static; taking `ListLimit` per rule is
  exact), deduping by `article_id`. Keywords match title + summary but **not** `content`. A
  **Latin-script keyword matches whole words only** — SQL does the coarse `LIKE` pass and Go
  re-checks survivors with an ASCII `\b` regexp; CJK keywords keep plain substring matching. A
  word-boundary *exclusion* is deliberately **not** applied in SQL, since a row SQL drops can never
  be recovered. A rule constraining neither feed nor keyword is rejected (400). Deliberately not
  wired to push — a collection is a lens, not a source. Rationale: `docs/plan-collections.md`.
- **List queries never name the `content` column.** Every list caller passes `withContent=false`;
  `store.articleColsNoContent` substitutes a literal in the same scan position, leaving
  `scanArticleRows` and every `Row` consumer untouched. Two reads keep the real column: `Starred`
  and `ArticleByID` (the push deep link), pinned by `TestContentCarryingReads`. This saves
  materializing body text into Go strings, **not** page reads — see the measured perf note in
  `docs/plan-collections.md` before attempting the column-order win it describes.
- **Keyword trend** (`GET /api/trend`, the 趋势 tab of a search) counts articles per **local
  calendar day** over 7/30/90 days, window `[midnight(today−days+1), now]`. It uses the
  **collection keyword semantics, not search's**: title + summary only, whole-word for Latin
  terms — `content` is excluded because its extra hits are mostly markup (`alt`, captions, `href`
  slugs, where a hyphen is a word boundary) and one-line mentions in long digests. `title_zh` is
  excluded too: it only exists from 2026-08-05, so matching it would draw that date as a step in
  every CJK curve — `英伟达|Nvidia` (`|` = OR-synonyms, one series) covers the cross-language case.
  No LIMIT on the count, 500 on the list; `?day=` narrows the list server-side (never filtered
  client-side, since the list is capped). The chart is hand-written SVG — no chart dependency.
  Rationale + measurements: `docs/plan-keyword-trend.md`.
- Outbound content/favicon fetches pass through an SSRF guard (`internal/ssrf`).
- Push has two independent axes, deliberately not merged: `feeds.push_enabled` says *this source is
  worth a notification* (global, one row shared by every device), `push_subscriptions` says *this
  device receives* (one row per device). A device that never subscribed sees every bell as on and
  receives nothing — hence the explicit device row above the list in FeedsPanel.
  Deregistering is only ever that control's job: never a side effect of toggling a feed, or one
  device could silently cut off all the others.
- Push notifications are opt-in per feed (`feeds.push_enabled`, default off) and are sent **only
  from the poller** — an on-demand refresh must never notify about the article being read. "New" is
  the `feeds.last_notified_ts` watermark, bounded at both ends (`watermark < pub_ts <= now`) and
  stamped from the rows actually selected, so a future-dated item can't swallow every real update.
  Enabling push seeds the watermark to now. At most 3 articles per feed per poll, one notification
  each; surplus is dropped — never a "有 N 篇新文章" summary, which is an unread count, the one
  thing this reader has no concept of. Rationale + manual test steps:
  `docs/plan-push-notifications.md`.
- **Title translation** is **one global switch** (`llm_config.enabled`, default off), not per-feed —
  the worker's Han-ratio check (>30% Han → skipped, never sent) already keeps Chinese feeds free.
  The API key is the *capability*, the switch is the *intent*; both required. Runs in its own 30s
  worker (`internal/jobs/translator.go`), **not** off the poller, so it covers every fetch path and
  keeps upstream latency off the request path.
  - **One title per request, never a batch**: a model that drops an element in a batched response
    shifts every following translation onto the wrong article, silently and permanently.
  - The request carries the article's **feed name and summary** alongside the title
    (`translate.Request` → `userMessage`, as 来源/摘要/标题 lines). All of it is attacker-controlled
    feed text and all of it stays in the *user* message — that separation, not its length, is the
    injection mitigation; `clean`'s growth check still measures the answer against the **title**.
  - The system prompt must stay **byte-identical across calls** (cacheable prefix, and long enough
    to fix 翻译腔). Nothing per-article may move into it. Same rule for `exampleTurns`, which rides
    in that prefix.
  - **The wire is `system → fixed demonstration turns → the real request`.** A labelled multi-line
    user message reads as a form, and a form's likeliest completion is the same form filled in —
    which is how `来源：Hacker News\n标题：网页服务器…` got stored as a headline. `examplePairs` shows
    one such message answered with a bare line, in **both** shapes `userMessage` produces (with and
    without 摘要 — the two-line one is what actually failed). The example user messages are built by
    calling `userMessage`, never hand-written, so the demonstrated format cannot drift from the sent
    one. Format compliance comes from demonstration; prose rules are the fallback when there is
    nothing to demonstrate.
  - Sampling parameters are deliberately **not** sent — no `temperature`. Each title is translated
    exactly once and the result is permanent, so there is no run-to-run variance to converge; low
    temperature pushes output toward the literal register this prompt exists to avoid; and reasoning
    models (o-series, R1) reject `temperature != 1`, which the 400 retry would surface as
    "模型不可用". `response_format: json_object` was rejected for the same portability reason, plus it
    cannot help: a mirrored label lands inside the JSON value and still needs `clean`.
  - Model output is **untrusted input** — instruct, demonstrate, then validate. The prompt says
    不加引号 and `unwrapQuotes` exists anyway; 不加解释 and `maxGrowth` exists anyway; 不要重复标签 and
    `stripEchoedLabels` exists anyway. A demonstration moves the failure rate, never to zero, so
    none of those backstops may be dropped as "the prompt handles it".
  - Pending work is `title_zh IS NULL AND pub_ts > now − 24h`. That one bound keeps `title_zh IS
    NULL` from matching the whole historical table, decides how far back switching on reaches, and
    stops a permanently-failing row from blocking everything older than it.
  - `title_zh` is three-valued: NULL = pending, `''` = settled with no translation, non-empty = the
    translation. Only the worker distinguishes NULL from `''`; every reader treats both as "show
    the original". A failed request writes nothing and is retried; a successful one always settles.
  - Any OpenAI-compatible `/chat/completions` (`llm_config`, re-read every tick, editable from
    SettingsModal). `base_url` arrives over HTTP → restricted to https or loopback, and upstream
    response bodies are never echoed to the client.
  - The original title is never overwritten. The **list shows only the translation**;
    **ArticleReader shows both**; search matches `title` and `title_zh` alike.
  - Future article-level AI output (body translation, summaries) must **not** follow this shape:
    on-demand from the reader, output in a side table — never a body-sized column here.
- **Article AI (AI 摘要 / 翻译正文)** is that on-demand shape: `POST /api/articles/:id/ai` with
  `{kind, text}`, streamed back as SSE, stored in `article_ai` keyed `(article_id, kind)`.
  The **client sends the text it is showing** — RSS body or the Readability 全文, which is never
  persisted — and the row keeps a `source_hash`, so the same text replays without a model call
  and a different text regenerates. Nothing is stored for a partial run. The body is split
  into ≤1200-rune pieces at paragraph/sentence boundaries, **one request per piece**
  (`internal/translate/body.go`), so it fits Ollama's default 4k context without touching the
  Modelfile. Gated by `llm_config` being *reachable* (`Ready()`), not by the title switch
  (`enabled`) — a click is its own intent. The reader hides 翻译正文 for a mostly-Han body and
  both actions until the store sees a configured endpoint. Output is plain paragraphs, not
  HTML: an 8B model does not round-trip markup. Maintenance purges `article_ai` orphans.
  Rationale: `docs/plan-article-ai-opml-export.md`.
  - **The endpoint is `codex/gpt-6.1-terra` through the local magpie gateway**
    (`http://127.0.0.1:3425/v1`, any key), paid from a subscription quota that expires unused. Its
    native API is Responses, but on Luna the `/chat/completions` shim showed the same output class
    as native Responses, so this stays one plain client: don't add a Responses path. The shim
    **ignores `max_tokens`**, and each call carries thousands of prompt tokens added behind the
    gateway. Don't move back to `codex/gpt-6-luna` without re-measuring: it appends stray tokens
    that `clean` does not catch (`做客}}`, `三分彩`). Measurements: `docs/plan-magpie-gpt6-luna.md`.
  - **A local Ollama endpoint** (`http://localhost:11434/v1`) must serve a
    **general instruct model that does not think**. Both halves are scar tissue:
    - A *dedicated translation* model (Hunyuan-MT-7B and friends) cannot run this prompt. Its chat
      template has no multi-turn support, so `exampleTurns` is silently dropped, and it has no
      instruction layer to honour 「只有「标题：」后面那一行需要翻译」 — measured, it translated the
      **摘要 instead of the 标题 in 6 of 10 titles**, and `maxGrowth` cannot catch that because a
      translated summary fits inside the bound. Its native single-instruction template is correct
      but discards both the summary context and the editorial register.
    - A *thinking* model empties every row. The app sends DeepSeek's `thinking:{"type":"disabled"}`;
      Ollama ignores it without a 400, so the 400-retry never fires, and `maxCompletionTokens`
      truncates the model mid-thought into **empty content** — which the worker settles as "no
      translation, don't retry", permanently. Stock `qwen3:8b` translated 0 of 10.
    - The fix is baked into the model artifact, not the request: `scripts/ollama/Modelfile.translate`
      derives `feedoverflow-translate` from `qwen3:8b` with `/no_think` forced in the template. That
      keeps `internal/translate` a plain OpenAI-compatible client with no per-provider branch —
      Ollama's `reasoning_effort:"none"` would work too, and is deliberately not sent for that reason.
      Recreate it after an Ollama reinstall or the app silently stops translating.
  - Rationale: `docs/plan-title-translation.md`, `docs/plan-translation-context.md`,
    `docs/plan-local-llm-ollama.md`.
- Auth: when `AUTH_USER`/`AUTH_PASS` are set, every `/api/*` request on the public router requires
  a valid session cookie (no localhost bypass — gated by socket, not IP). Login is rate-limited.

**SQLite tables:**
- `feeds(id, name, url, last_fetched_at, push_enabled, last_notified_ts)`
- `collections(id, name, position, created_at)` + `collection_rules(id, collection_id, feed_id, include, exclude)` — saved multi-feed streams
- `article_states(article_id, feed_id, feed_name, feed_url, title, link, pub_date, pub_ts, summary, content, author, audio_url, audio_duration, is_starred, updated_at, content_updated_at, play_position, play_updated_at, last_opened_at, title_zh)` — durable record of every fetched article
- `settings(key, value)` — e.g. `rsshub_base_url`
- `sessions(token, created_at)` — 30-day TTL
- `favicon_cache(domain, image, content_type, fetched_at)` — 30-day positive / 1-day negative TTL
- `push_subscriptions(endpoint, p256dh, auth, user_agent, created_at)` — one row per registered device
- `push_keys(id, public_key, private_key)` — the single VAPID keypair; deliberately *not* in
  `settings`, which `GET /api/settings` serializes wholesale
- `llm_config(id, base_url, api_key, model, enabled)` — the single translation endpoint + the
  global on/off switch; out of `settings` for the same reason as `push_keys`
- `article_ai(article_id, kind, source_hash, model, content, created_at)` — on-demand summary /
  body translation per article, `PRIMARY KEY (article_id, kind)`; body-sized, hence its own table

**API:**
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/feeds` | list feeds |
| POST | `/api/feeds` | add feed |
| POST | `/api/feeds/import-opml` | bulk import from OPML |
| GET | `/api/feeds/export-opml` | the subscription list as an OPML attachment (inverse of import) |
| PATCH | `/api/feeds/:id` | rename feed, repoint its `url`, and/or toggle `push_enabled` (all optional) |
| DELETE | `/api/feeds/:id` | remove feed + purge its non-starred articles |
| GET | `/api/feeds/:id/articles` | articles for one feed, up to 500; `?summary=1` |
| GET | `/api/collections` | list collections with their rules |
| POST | `/api/collections` | create a collection (name + rules) |
| PATCH | `/api/collections/:id` | rename and/or replace rules (both fields optional) |
| DELETE | `/api/collections/:id` | remove a collection (articles untouched) |
| GET | `/api/collections/:id/articles` | the collection's merged stream; `?summary=1` |
| GET | `/api/all-articles` | merged + sorted, up to 500; `?mode=latest\|digest`, `?summary=1` |
| GET | `/api/today` | today's articles, same `?mode=` toggle; `?summary=1` |
| GET | `/api/search` | `?q=` substring over title/title_zh/summary/content (`?scope=starred\|feed&feedId=`); 100 per page, newest first, `next` cursor (`?cursor=`), `?before=<date>`, `?count=1` adds `total` |
| GET | `/api/trend` | per-day match counts + totals for `?q=` (`a\|b` = synonyms) over `?days=7\|30\|90`; matching articles (≤500, `?limit=`), `?day=` narrows them |
| GET | `/api/starred` | starred articles |
| GET | `/api/podcasts` | episodes with a non-empty `audio_url` |
| GET | `/api/history` | recently opened articles (`last_opened_at DESC`), default 200 (`?limit=1..500`, `?summary=1`) |
| GET | `/api/starred/count` | badge count |
| POST | `/api/articles/star` | upsert `is_starred` |
| GET | `/api/articles/:id` | one article (content included) — used only by the push deep link |
| GET | `/api/articles/:id/content` | cached full content |
| POST | `/api/articles/:id/ai` | `{kind: summary\|translation, text}` → SSE stream of `piece` frames then `done`; cached by text hash |
| GET | `/api/fetch-content?url=` | Readability extraction |
| GET | `/api/favicon?domain=` | cached feed favicon (BLOB) |
| GET\|POST | `/api/current-article` | in-memory "currently open" article (for MCP) |
| GET | `/api/podcast-progress` | recent playback positions, id → seconds (200 newest) |
| POST | `/api/podcast-progress` | upsert one episode's position |
| DELETE | `/api/podcast-progress/:id` | forget one episode's position |
| GET\|PATCH | `/api/settings` | read/update settings |
| POST | `/api/login` `/api/logout` | session auth |
| GET | `/api/auth-check` | whether the request is authed |
| GET | `/api/push/key` | VAPID public key (generated on first call) + device count |
| POST | `/api/push/subscribe` `/api/push/unsubscribe` | register/drop this device's push endpoint |
| GET | `/api/notifications/since` | read-only pull notifications (`?after=<ms>`) for push-enabled active feeds (Android shell); ≤3/feed, ≤15 total, 24h max lookback |
| GET\|PATCH | `/api/llm/config` | translation endpoint/model/`enabled` + whether a key is stored (`key_set`; the key itself is never returned) |
| POST | `/api/llm/config/test` | translate one fixed string through the stored config |

### MCP server (`internal/mcp`)

Mounted at `POST /mcp` on `NewLocalRouter` only (loopback, no auth by design). 15 tools, each a
thin self-call into `http://127.0.0.1:LOCAL_API_PORT/api/...` (`internal/mcp/client.go`) rather
than duplicating `internal/httpapi`'s handler logic: `list_feeds`, `add_feed`, `rename_feed`,
`delete_feed`, `import_opml`, `get_all_articles`, `get_today_articles`, `get_starred_articles`,
`get_feed_articles`, `get_starred_count`, `toggle_star`, `get_current_article`,
`fetch_article_content`, `get_keyword_trend` (`/api/trend?limit=30` — buckets for the shape, 30
headlines to explain it), `search_articles` (`/api/search?count=1` — the search box's `LIKE`, one literal
substring, 100 per page with `total` and a `next` cursor, `before` to jump to a date; `feed_id` or
`starred` narrow it, never both).

The three list tools call their endpoint with `?summary=1`; the two cross-feed ones also pin
`?mode=digest` — digest doesn't shrink the response (both modes cap at 500), it changes who fills
it, so one high-volume feed can't read to an agent as "the other feeds published nothing". The list
endpoints strip `summary`/`content` by default for the browser's sake, but an MCP client has no
reader pane, so bare titles give it nothing to decide on. `?summary=1` adds back only the RSS
summary — never `content`, which stays behind `fetch_article_content`. `get_starred_articles` needs
no flag: `/api/starred` has always returned both.
