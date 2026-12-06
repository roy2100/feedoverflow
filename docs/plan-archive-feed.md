# Plan: Archive Feed (`feeds.archived`)

## Goal

Allow archiving a feed — analogous to archiving a GitHub repository: the feed stops fetching/updating upstream, but its row and stored `article_states` history remain intact for browsing, global/scoped search, keyword trends, and collections. Archiving is non-destructive and reversible at any time.

## Key Design Decisions

1. **Schema**: Add `archived INTEGER NOT NULL DEFAULT 0` to `feeds` via an idempotent `ALTER TABLE` in `internal/db/db.go`. Keeping the `feeds` row intact (same `id`, `name`, `url`) means `CleanupOrphans` never treats archived articles as orphans, existing collections/history/stars stay wired, and `idx_feeds_url` still guards against duplicate URLs.
2. **Fetch & poll stop**:
   - `jobs/poller.go` (`pollAllFeeds`): skip archived feeds (no fetch, no push).
   - `cache/cache.go` (`StartCacheWarming`, `EnsureFresh`): skip archived feeds. Opening an archived feed serves stored `article_states` rows directly with zero upstream network calls.
3. **Push & edit invariants** (`PATCH /api/feeds/:id`):
   - Archiving a feed (`archived: true`) also sets `push_enabled = 0` so an archived feed never displays an active bell or triggers the "device not subscribed" warning.
   - Editing `url` on an archived feed (or while simultaneously archiving it) is rejected with `400` — changing URL validates upstream and resets `last_fetched_at`, which contradicts the frozen state; unarchive first. Renaming and deleting remain allowed.
   - `POST /api/feeds` hitting an archived URL returns `409` with a dedicated message (`该 Feed 已归档，可在管理中取消归档`) instead of a generic duplicate error.
4. **2GB size-cap protection (confirmed: Option A)**:
   - `jobs/maintenance.go` (`EnforceSizeCap`) excludes articles belonging to archived feeds, matching the protection given to starred articles. Archived feeds hold older articles by definition; without protection they would be the first rows deleted when the DB hits `DB_MAX_SIZE_MB`, defeating the purpose of archiving to preserve history.
5. **Views & exports**:
   - `全部` / `今日` in `digest` mode (`listArticles`) iterate only active feeds (`store.ActiveFeedIDs`), so archived feeds do not dilute active feeds' quota or repeatedly surface stale articles. `latest` mode naturally ages them out.
   - Search (`/api/search`), Trend (`/api/trend`), Collections, Starred, Podcasts, and History keep reading `article_states` without filtering out archived feeds.
   - OPML export (`GET /api/feeds/export-opml`) exports **active feeds only** (confirmed: Option A), since OPML has no `archived` flag and exporting dead/stopped feeds would cause another reader to poll them.
6. **MCP**:
   - `list_feeds` automatically includes `archived`.
   - Add `archive_feed(id, archived)` tool calling `PATCH /api/feeds/:id`.
7. **Frontend UX**:
   - **Sidebar (`FeedSidebar`)**: `订阅源` shows active feeds only; when `archivedFeeds.length > 0`, render a collapsible `已归档 (N)` section below it (collapsed by default, auto-expanded when an archived feed is selected).
   - **List banner (`ArticleList`)**: Reuse `topSlot` when viewing an archived feed to render a compact read-only notice (`已归档 · 不再自动更新，保留历史文章供查看与搜索`) with a one-click `取消归档` button.
   - **Manage modal (`FeedsPanel`)**: Group into active feeds (top) and archived feeds (bottom). Add a one-click `Archive` / `ArchiveRestore` button per row (reversible, no two-step confirm). Hide the push bell on archived rows and disable URL editing while archived.
   - **Collections (`CollectionsPanel`)**: Label archived feeds with `（已归档）` in rule summaries and dropdowns.

## Steps

1. **Backend**:
   - `internal/db/db.go`: add `ALTER TABLE feeds ADD COLUMN archived INTEGER NOT NULL DEFAULT 0`.
   - `internal/model/model.go`: add `Archived bool` (`json:"archived"`) to `Feed`.
   - `internal/store/`: update `ListFeeds`, `GetFeed`, add `ActiveFeedIDs`, `SetFeedArchived`, `FeedURLArchived` (or `FeedByURL`), and update `PushEnabledFeed` to also guard `COALESCE(archived, 0) = 0`.
   - `internal/cache/cache.go`: short-circuit `EnsureFresh` and skip archived feeds in `StartCacheWarming`.
   - `internal/jobs/poller.go`: skip archived feeds in `pollAllFeeds`.
   - `internal/jobs/maintenance.go`: exclude archived feeds' articles in `EnforceSizeCap`.
   - `internal/httpapi/`: update `patchFeed` (`archived` field, disallow URL edit on archived feed), `postFeed` (clear 409 message for archived URL), `getExportOPML` (active feeds only), `listArticles` (`ActiveFeedIDs` for digest).
   - `internal/mcp/tools.go`: add `archive_feed` tool.
   - Add unit tests covering DB migration, store, cache, poller, maintenance size-cap protection, httpapi (patch/post/opml/digest), and MCP.
2. **Frontend**:
   - `client/src/types.ts`: add `archived?: boolean` to `Feed` and `FeedPatch`.
   - `client/src/store.ts`: keep `selectedView.feed` in sync when `updateFeed` patches `archived`.
   - `client/src/components/FeedSidebar.tsx`: split active vs collapsible `已归档 (N)` section.
   - `client/src/components/FeedsPanel.tsx`: group active/archived, add archive/unarchive button, hide bell & lock URL input for archived rows.
   - `client/src/components/CollectionsPanel.tsx`: mark archived feeds with `（已归档）`.
   - `client/src/App.tsx` (and mobile `ListPage.tsx`): pass archived banner into `ArticleList`'s `topSlot` with one-click `取消归档`.
   - Add/update Vitest tests and ensure `styleScale.test.ts`, `typecheck`, `fmt:check`, `lint` all pass.
3. **Verify & document**:
   - Run `cd server-go && make check` and `cd client && npm test && npm run typecheck` and `npm run fmt:check && npm run lint`.
   - Append `## Outcome` to this plan doc.

## Outcome

Shipped as planned with both confirmed defaults (Option 1A: archived feed articles are fully protected from `EnforceSizeCap` like starred articles; Option 2A: OPML export includes active feeds only).

### What Shipped
- **Backend (`server-go/`)**:
  - `feeds.archived INTEGER NOT NULL DEFAULT 0` migration (`internal/db/db.go`) and `model.Feed.Archived`.
  - `cache.EnsureFresh`, `cache.StartCacheWarming`, and `jobs.pollAllFeeds` skip archived feeds.
  - `jobs.EnforceSizeCap` excludes articles belonging to archived feeds via `NOT EXISTS`.
  - `PATCH /api/feeds/:id` supports `archived` (archiving clears `push_enabled`; URL edits and enabling push are rejected with 400 while archived; rename/delete remain allowed).
  - `POST /api/feeds` returns a dedicated 409 message when the URL belongs to an archived feed.
  - `GET /api/feeds/export-opml` and `listArticles` (`mode=digest`) operate on active feeds only.
  - Added `archive_feed` MCP tool.
- **Frontend (`client/`)**:
  - `FeedSidebar`: active feeds under `订阅源`, collapsible `已归档 (N)` section below (collapsed by default, auto-expands when viewing an archived feed).
  - `ArchivedBanner`: read-only notice in `ArticleList`'s `topSlot` (desktop and mobile) with one-click `取消归档`.
  - `FeedsPanel`: active/archived grouping, one-click archive/unarchive button, hidden push bell and locked URL editor for archived rows, OPML export gated on active feeds.
  - `CollectionsPanel`: archived feeds labeled `（已归档）` in rule summaries and selectors.
- **Verification**: `make check` (Go vet, staticcheck, unit tests), Vitest (291 tests including `styleScale.test.ts`), `tsc --noEmit`, `oxfmt --check`, and `oxlint` all passed clean.

### Follow-up Ideas
- If archived feeds grow large and the user ever wants to browse beyond the 500-item `ListLimit` without searching, add pagination/load-more to `GET /api/feeds/:id/articles`.

