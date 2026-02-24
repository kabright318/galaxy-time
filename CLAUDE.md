# Developer Time Tracker — Project Context

## Overview

Internal tool for tracking developer time across teams, epics, and stories. Integrates with Shortcut (project management tool) for story/epic metadata. Time data is uploaded via CSV exports from a time tracking tool.

## Tech Stack

- **Frontend**: React 19 + TypeScript + Vite 7 + Tailwind CSS 4
- **Backend**: Express 5 + better-sqlite3 (SQLite)
- **Data fetching**: TanStack React Query v5
- **Charts**: Recharts 3
- **Date utilities**: date-fns 4
- **CSV parsing**: PapaParse 5
- **File uploads**: react-dropzone + multer
- **Dev server**: `concurrently` runs Vite + tsx watch in parallel

## Commands

- `npm run dev` — Start both client (Vite) and server (tsx watch) concurrently
- `npm run dev:client` — Start Vite dev server only
- `npm run dev:server` — Start Express server with tsx watch
- `npm run build` — `tsc -b && vite build`
- `npx tsc --noEmit` — Type check without building
- `npx vite build` — Build frontend only (faster for checking compilation)

## Project Structure

```
server/
  index.ts                    — Express app entry, mounts all routes
  db.ts                       — SQLite database init, schema, migrations
  routes/
    reports.ts                — GET /api/reports/dashboard, all-teams, all-teams/rejects, all-teams/rejects/weekly, team/:groupId, epic/:epicId, developer/:name, monthly, story/:storyId/timeline, epic/:epicId/rejects, team/:groupId/rejects, team/:groupId/rejects/weekly
    csv.ts                    — POST /api/csv/preview, /api/csv/upload, GET /api/csv/uploads
    shortcut.ts               — POST /api/shortcut/sync, GET /api/shortcut/sync/status, groups (?includeHidden=true), PUT groups/:id/hidden, epics
    epics.ts                  — PUT /api/epics/:epicId/estimate
    settings.ts               — GET/PUT /api/settings, POST /api/settings/test-connection, GET /api/settings/export
    search.ts                 — GET /api/search?q=
  services/
    shortcutApi.ts            — Shortcut REST API client (groups, epics, stories, workflows, members, story history) with priority support
    syncService.ts            — Full sync orchestrator (groups → epics → stories → orphans), 3 upsert paths
    csvParser.ts              — CSV file parsing and time entry extraction
  utils/
    rateLimiter.ts            — Token-bucket rate limiter with priority queues (high/low) for Shortcut API calls
    cache.ts                  — In-memory TTL cache for Shortcut API responses (5-min default, 30-min for past months)

src/
  App.tsx                     — React Router setup
  main.tsx                    — Entry point
  api/
    client.ts                 — Typed fetch wrappers for all API endpoints
  types/
    reports.ts                — TeamReport, EpicSummary, WeeklyPointsEntry, UnplannedWork, UnplannedTypeSummary, UnplannedStory, MonthlyAnalysisData, MonthlyEpicEstimate, StoryTimeline, EpicRejects, TeamRejects, TeamWeeklyRejects, etc.
    shortcut.ts               — SyncStatus, SyncDetails, ShortcutGroup (with hidden field), ShortcutEpic, ShortcutStory
    csv.ts                    — CsvUpload, CsvParseResult, CsvUploadResult
  hooks/
    useTeamReport.ts          — React Query hooks for team report (useTeamReport) and all-teams report (useAllTeamsReport)
    useEpicReport.ts          — React Query hook for epic detail data
    useDashboard.ts           — React Query hook for dashboard summary
    useDeveloper.ts           — React Query hook for developer report
    useTeams.ts               — React Query hooks for visible teams (useTeams) and all teams including hidden (useAllTeams)
    useMonthlyAnalysis.ts     — React Query hook for monthly analysis data
    useKeyboardShortcuts.ts   — Global keyboard shortcut handler
  pages/
    DashboardPage.tsx         — Home page with team cards and summary stats
    TeamDashboardPage.tsx     — Team detail wrapper (loads data, delegates to TeamDashboardContent)
    AllTeamsPage.tsx          — All Teams aggregate page (same layout as team page, aggregates visible teams)
    EpicDetailPage.tsx        — Epic detail: budget card, story table, weekly hours chart, burndown
    DeveloperViewPage.tsx     — Developer detail: hours by team, epic breakdown, weekly chart
    MonthlyAnalysisPage.tsx   — Monthly analysis: KPIs, team hours chart, dev utilization heatmap, estimate vs actual, unplanned by team
    UploadPage.tsx            — CSV upload interface
    SettingsPage.tsx          — API token config, sync trigger, data export
  components/
    layout/
      AppShell.tsx            — Main layout wrapper with sidebar
      Sidebar.tsx             — Left nav sidebar (dark theme, w-60)
      Header.tsx              — Top header bar
    common/
      DataTable.tsx           — Generic sortable table component (supports rowClassName prop for conditional row styling)
      MetricCard.tsx          — Stat display card
      ProgressBar.tsx         — Progress bar component
      StatusBadge.tsx         — Workflow state badge (color-coded by state type)
      EmptyState.tsx          — Empty state placeholder
      Skeleton.tsx            — Loading skeleton component
      SearchDialog.tsx        — Global search dialog (Cmd+K)
      Toast.tsx               — Toast notification component
    csv/
      CsvUploader.tsx         — Drag-and-drop CSV upload with preview
      UploadHistory.tsx       — Upload history list
    dashboard/
      EpicCard.tsx            — Epic summary card for dashboard
    team/
      TeamDashboardContent.tsx — Shared team dashboard rendering (velocity chart, QA rejects, unplanned, epics, developers)
    epic/
      EpicEstimate.tsx        — Inline epic budget estimate editor
      StoryTable.tsx          — Story list table for epic detail page (red highlighting for stories where hours > 2x points)
      StoryTimelineSidebar.tsx — Sliding sidebar showing story state transitions timeline
  contexts/
    ToastContext.tsx           — Toast notification context provider
  utils/
    formatters.ts             — formatHours, formatDateShort, formatDate, formatCost, formatPercent, formatNumber
```

## Database Schema (SQLite)

**`time_entries`** — Hours logged from CSV uploads
- `id`, `csv_upload_id` (FK), `date`, `story_id` (nullable), `story_url`, `description`, `developer_name`, `hours`

**`shortcut_stories`** — Cached from Shortcut API
- `id`, `name`, `epic_id`, `group_id`, `estimate`, `story_type` (feature/bug/chore)
- `workflow_state_id`, `workflow_state_name`, `workflow_state_type` (unstarted/started/done)
- `completed` (BOOLEAN), `completed_at` (DATETIME — prefers `completed_at_override`, falls back to `completed_at` from Shortcut API)
- `app_url`, `owner_ids` (JSON), `labels` (JSON), `last_synced`

**`shortcut_epics`** — Cached from Shortcut API
- `id`, `name`, `group_id`, `group_ids` (JSON), `state`, `epic_state_id`, `completed`, `deadline`, `app_url`, `last_synced`

**`shortcut_groups`** — Teams from Shortcut
- `id` (TEXT), `name`, `member_ids` (JSON), `hidden` (INTEGER, 0=visible, 1=hidden), `last_synced`

**`shortcut_members`** — Members from Shortcut
- `id` (TEXT), `name`, `email`, `last_synced`

**`epic_estimates`** — User-entered budget estimates
- `epic_id` (PK), `estimated_hours`, `notes`, `updated_at`

**`csv_uploads`** — Upload tracking
- `id`, `filename`, `uploaded_at`, `week_start_date`, `week_end_date`, `row_count`

**`settings`** — Key-value store
- `key` (PK), `value` — Stores `apiToken`, `workspaceSlug`

**`qa_rejects`** — Cached reject counts per story (1-hour TTL)
- `story_id` (PK), `reject_count`, `last_checked`

**`qa_reject_events`** — Individual reject event timestamps (for week-over-week chart)
- `id` (PK), `story_id`, `rejected_at`, `from_state`, `to_state`, UNIQUE(story_id, rejected_at)
- Index on `rejected_at` for week bucketing queries

## Key Constants & Patterns

- **Hourly rate**: `$24/hour` — defined as `HOURLY_RATE = 24` in `src/utils/formatters.ts`
- **Cost formatting**: `formatCost(hours)` returns `$X,XXX` string
- **Date formatting**: `formatDateShort(dateStr)` returns "Jan 15" format via date-fns
- **SQLite week grouping**: `date(te.date, 'weekday 0', '-6 days')` for weekly aggregation (computes Monday of each week)
- **SQLite month grouping**: `strftime('%Y-%m', te.date)` for monthly aggregation
- **Collapsible pattern**: `useState<string | null>` toggle with SVG chevron rotation
- **Status badge colors**: done=green, started=blue, unstarted=gray (in StatusBadge component)
- **Epic sorting**: By state alphabetically, then startDate ascending (nulls last)

## Shortcut API Sync

The sync service (`syncService.ts`) runs in this order:
1. Sync groups
2. Sync epics
3. Clean stale epics
4. Sync members
5. Build workflow state map (stateId → {name, type})
6. Sync stories for tracked/active epics (3 upsert paths: epic stories, orphan stories, single epic sync)
7. Resolve orphan stories (referenced in time_entries but not in shortcut_stories)

**RawStory fields from API**: `id`, `name`, `epic_id`, `group_id`, `estimate`, `story_type`, `workflow_state_id`, `completed`, `completed_at`, `completed_at_override`, `app_url`, `owner_ids`, `labels`

## Shortcut Search API

`ShortcutApi.searchStories(query)` in `shortcutApi.ts` — used for accurate points/velocity data.
- **Method**: GET `/api/v3/search/stories?query=...&page_size=25` (NOT POST)
- **Pagination**: `next` field is a full URL path — append to `https://api.app.shortcut.com`, don't pass as body param
- **Search operators**: `completed:YYYY-MM-DD..YYYY-MM-DD`, `is:completed`, `team:"Team Name"` — AND logic by default
- **Used by**:
  - Monthly analysis: `completed:${startDate}..${endDate}` → sum estimates for total points
  - Team velocity: `is:completed team:"${group.name}"` → bucket by `completed_at` week

## API Response Cache

`apiCache` singleton from `server/utils/cache.ts` — in-memory TTL cache to avoid repeated Shortcut API calls.
- **Cache keys**: `velocity:{groupId}`, `velocity:all` (all-teams aggregate), `monthly-points:{month}`, `timeline:{storyId}`
- **TTL**: 5 min default; 30 min for past months (data won't change)
- **Invalidation**: `apiCache.invalidate()` called after successful sync in `syncService.ts`
- **Effect**: Team velocity loads drop from ~6s to ~9ms on cache hit

## Team Dashboard Page Features (TeamDashboardPage.tsx)

This is the most complex page. Key sections:

### Velocity Chart
- Recharts `LineChart` showing completed story points per week
- Data from Shortcut search API (`is:completed team:"TEAM_NAME"`) — bucketed by actual `completed_at` date, not time-entry date
- Hours per story enriched from local `time_entries` table
- Results cached in `apiCache` (key: `velocity:{groupId}`, 5-min TTL)
- Falls back to DB-only query if API unavailable
- 6-week moving average line (dashed green)
- Click a data point → sliding sidebar opens from right with story list
- Custom dot renderer highlights selected week's point

### Velocity Week Sidebar (VelocityWeekSidebar component)
- Fixed position, right side, `w-[420px]`, z-50
- Slide-in animation: `translate-x-full` → `translate-x-0`, duration-300
- Semi-transparent backdrop overlay (click to close)
- Header: week date, total points, hours, story count
- Story rows: type color dot, name (Shortcut link), type label, points badge, hours, completed date
- Completed date: uses `completed_at` from Shortcut API, falls back to `MAX(te.date)`

### Unplanned Work Section
- Shows stories NOT in any epic, grouped by type (feature/bug/chore)
- Three clickable type cards with "This Mo." and "Overall" rows (story count, points, hours, cost)
- Type icons: ★ feature (indigo), ● bug (red), ◆ chore (gray) — defined in `TYPE_CONFIG`
- Click a type card → expanded story list shows ALL types (not filtered), grouped by month (most recent first)
- Stories with no date grouped under "In Progress" at top
- Each story row: type icon, name (Shortcut link), StatusBadge, points, hours

### Epic List
- **Active** epics (state === "In Progress") and **Roadmap** epics (all other non-completed: To Do, Backlog, etc.) shown in separate sections
- Epics sorted by state then start date
- Each row: name + StatusBadge, date range (calendar icon + "Jan 15 – Mar 20" + duration pill), stories, points, hours, progress bar, Shortcut link, cost column
- Cost column shows actual vs budget in red when over
- Completed epics in collapsible section
- Date range: `DateRangeCell` component tucked under epic name, `text-[11px] text-gray-400`
- Duration pill: color-coded (green ≤30d, blue ≤90d, amber ≤180d, red >180d)

### QA Rejects Section (QARejectsSection component)
- Dedicated section with "This Month" and "Total" KPI tiles (clickable to expand/collapse)
- Week-over-week bar chart (red bars, Recharts BarChart) — data from `GET /api/reports/team/:groupId/rejects/weekly`
- Collapsible epic breakdown table: shows per-epic reject counts + "Unplanned Work" row for stories without epics
- Clicking "This Month" KPI → shows only epics with rejects this month; "Total" → all-time
- Uses `qa_reject_events` table for temporal data (week bucketing, this-month filtering)
- Uses `qa_rejects` table as cache for per-story reject counts (1-hour TTL)
- Targeted backfill: stories with `reject_count > 0` but no `qa_reject_events` rows are re-fetched
- Uses low-priority rate limiter to avoid blocking interactive requests

### Developer Summary
- DataTable with developer name (links to developer view), hours, horizontal bar

## Epic Detail Page Features (EpicDetailPage.tsx)

- Budget vs Actual callout card at top (red border when over budget)
- Shows Actual cost, Budget, and Variance (under/over) with `formatCost()`
- MetricCard grid: stories, points, hours/point, actual cost, rejects KPI
- Story table with red row highlighting when hours > 2x story points
- Click a story row → StoryTimelineSidebar slides in showing state transitions
- Weekly hours chart, burndown chart

## Monthly Analysis Page Features (MonthlyAnalysisPage.tsx)

Replaced the former Trends page. Route: `/monthly`

- **Month selector**: `<input type="month">` in top-right, defaults to current month
- **4 KPI cards**: Total Hours, Points Completed, Unplanned Hours, Unplanned % (red if >30%)
- **Team Hours bar chart**: Column chart showing hours per team for the selected month
- **Developer Utilization heatmap**: Table of developers × weeks, color-coded cells (green=45h, red>45h, yellow=partial)
- **Estimate vs Actual table**: All epics with hours that month — shows estimate, actual hours, monthly hours, status
- **Unplanned Work by Team table**: Teams with unplanned hours, story count, breakdown by bug/feature/chore hours
- Unplanned work = stories with `epic_id IS NULL`

Backend: `GET /api/reports/monthly?month=YYYY-MM` — Points Completed KPI fetched from Shortcut search API (`completed:START..END`), cached in `apiCache` (key: `monthly-points:{month}`). Other KPIs from SQL queries. Falls back to DB if API unavailable.

## Rate Limiter Priority System

The Shortcut API rate limiter (`rateLimiter.ts`) supports priority queues:
- **High priority** (default): Used by interactive endpoints like story timeline
- **Low priority**: Used by bulk background operations like rejects calculations
- High-priority requests always drain before low-priority ones
- `shortcutApi.ts` exposes `getStoryHistoryLowPriority()` for bulk operations

## Rejects System

Both team and epic pages show reject counts — how many times stories were moved backward in workflow state (QA → In Progress).

**Backend endpoints:**
- `GET /api/reports/epic/:epicId/rejects` — per-epic reject counts
- `GET /api/reports/team/:groupId/rejects` — team totals: `totalRejects`, `thisMonthRejects`, `unplannedRejects`, `epicRejects[]`, `thisMonthEpicRejects[]`, `thisMonthUnplannedRejects`
- `GET /api/reports/team/:groupId/rejects/weekly` — last 12 weeks bucketed for bar chart: `weeklyRejects[]`, `thisMonthRejects`

**Data storage:**
- `qa_rejects` table: per-story cache with 1-hour TTL; uses ALL cached data (even expired) for totals
- `qa_reject_events` table: individual reject timestamps for temporal queries (week-over-week, this-month filtering)
- Events stored via `INSERT OR IGNORE` when QA→In Progress transitions detected in story history
- Targeted backfill: stories with `reject_count > 0` but no events get re-fetched from API

**Key patterns:**
- Uses Shortcut story history API to detect backward state transitions (`h.changed_at` from `RawHistoryEntry`)
- Bulk operations use low-priority rate limiter to avoid blocking interactive requests
- Backfill cap: `max(100, backfillIds.length)` for per-story event population

## Data Flow for Common Operations

### CSV Upload → Time Entries
1. Upload CSV via `CsvUploader` → `/api/csv/upload`
2. PapaParse parses rows → extract date, story_id (from URL), developer_name, hours
3. Insert into `time_entries` table with `csv_upload_id`

### Shortcut Sync → Story/Epic Data
1. Trigger sync via `/api/shortcut/sync` (POST)
2. `syncAll()` in `syncService.ts` fetches groups, epics, members, workflows, stories
3. Upserts into respective tables with `ON CONFLICT DO UPDATE`
4. Cleans up stale records (deleted in Shortcut)

### Team Report Query
1. `GET /api/reports/team/:groupId`
2. Joins `time_entries` ↔ `shortcut_stories` ↔ `shortcut_epics`
3. Returns: totalHours, developers, epics (with date ranges, costs), weeklyPoints (with story details), unplanned work

## Recent Work History

### Session 1 (prior)
- CSV upload troubleshooting (user resolved)
- Fixed CSV hours discrepancy (932 vs 943.5 hours) — 5 bugs fixed
- Shortcut API sync debugging — 5 tasks completed

### Session 2
1. **Epic date columns**: Added start/end date, duration pill, status-based sorting to team epic list
2. **Date UI iteration**: Consolidated 3 columns into inline `DateRangeCell` under epic name; iterated on text visibility (lighter color, calendar icon, en-dash)
3. **Unplanned Work section**: Added above epics — stories not in any epic, broken by type with monthly table and expandable story lists
4. **Dollar amounts**: Added `formatCost()` helper ($24/hr), cost to unplanned tiles, epic cost column (actual vs budget, red if over), epic detail budget card
5. **Velocity chart**: Changed to only count completed story points; added click-to-see-stories with sliding sidebar; added `completed_at` to DB schema and Shortcut sync

### Session 3
1. **Blank teams page fix**: `useMemo` for `epicRejectMap` was placed after early returns in `TeamDashboardPage.tsx`, violating React Rules of Hooks. Fixed by moving it before the early returns.
2. **Slow story sidebar fix**: Rejects endpoint bulk API calls were consuming rate limiter tokens, blocking interactive story timeline calls. Fixed by adding priority queue support (high/low) to the rate limiter; rejects use low priority.
3. **Red highlighting for over-hours stories**: Stories on the epic page where hours > 2x story points are highlighted with red background row and red hours text. Added `rowClassName` prop to `DataTable` component.
4. **Monthly Analysis page**: Replaced the Trends tab entirely. New page with month selector, 4 KPIs (total hours, points completed, unplanned hours, unplanned %), team hours column chart, developer utilization heatmap by week, estimate vs actual table (with monthly hours column), and unplanned work by team table. Deleted `TrendsPage.tsx`, `useTrends.ts`, `useEstimates.ts`. Added `MonthlyAnalysisPage.tsx`, `useMonthlyAnalysis.ts`. New backend endpoint `GET /api/reports/monthly`. Route changed from `/trends` to `/monthly`.

### Session 4
1. **Fixed Points Completed showing 0 on Monthly Analysis**: Sync was storing only `completed_at_override` (rarely used manual override) into DB `completed_at` column, ignoring the system-generated `completed_at`. Fixed `RawStory` interface to include `completed_at` field, updated all 3 upsert locations in `syncService.ts` to use `completed_at_override ?? completed_at ?? null`.
2. **Fixed Points Completed showing wrong number (222 vs 459)**: DB-only query missed stories in completed/untracked epics. Switched monthly points KPI to use Shortcut search API (`completed:START..END`). Key discoveries: search endpoint is GET not POST, and `next` pagination token is a full URL path.
3. **Team velocity chart accuracy**: Same DB incompleteness issue. Switched to Shortcut search API (`is:completed team:"TEAM_NAME"`), bucketing stories by actual `completed_at` date instead of time-entry date. Hours enriched from local `time_entries` table. DB query kept as fallback.
4. **In-memory API response cache**: Created `server/utils/cache.ts` — `MemoryCache` class with TTL, max 100 entries, prefix invalidation. Cached: team velocity (5 min), monthly points (5 min current / 30 min past), story timeline comments+history (5 min). Cache cleared on sync. Result: team dashboard loads dropped from ~6s to ~9ms on cache hit.
5. **Added `searchStories()` to ShortcutApi**: New method in `shortcutApi.ts` — handles GET request + full pagination for Shortcut search endpoint. Used by monthly and team velocity endpoints.
6. **Pending from this session**: Split team epics into Active (In Progress state) vs Roadmap (To Do state) sections on Team Dashboard page.

### Session 5
1. **Split team epics into Active/Roadmap**: Active (state === "In Progress") and Roadmap (all other non-completed) sections on TeamDashboardPage. Completed epics collapsible section unchanged.
2. **Fixed velocity chart**: Ensured Shortcut search API with `completed:START..END` is used for full history and accurate points data.
3. **Hours/points toggle on heatmap**: Added toggle to Developer Utilization heatmap on Monthly Analysis page. Points mode attributes story points to the developer who logged the most hours.

### Session 6
1. **Unplanned work "This Month" + "Overall"**: Type cards now show two rows — "This Mo." (stories with hours logged this month) and "Overall". Backend adds `thisMonthStoryCount`, `thisMonthPoints`, `thisMonthHours` per type.
2. **Unplanned expanded by month**: Stories grouped by `storyMonth` (YYYY-MM from `completed_at` or latest `time_entries.date`). "In Progress" stories (null date) shown first, then months descending. Shows ALL types with icons (★/●/◆).
3. **QA Rejects section**: New `QARejectsSection` component with "This Month" and "Total" KPI tiles, week-over-week BarChart, and collapsible epic breakdown table. Added `qa_reject_events` DB table for temporal reject data.
4. **QA rejects accuracy fixes**: Per-story targeted backfill for `qa_reject_events`; uses ALL cached `qa_rejects` data (even expired) for totals; higher backfill cap; separate `thisMonthEpicRejects` and `thisMonthUnplannedRejects` for filtered views.
5. **Unplanned stories in QA rejects**: Added `unplannedRejects` count showing rejects on stories without epics.
6. **Collapsible epic breakdown**: KPI tiles are clickable buttons with chevrons; table collapsed by default, shown on click. "This Month" KPI shows only this-month epics; "Total" shows all-time.
7. **Fixed pre-existing Recharts type errors**: Fixed `Formatter` type annotation issues across DashboardPage, DeveloperViewPage, EpicDetailPage, MonthlyAnalysisPage, TeamDashboardPage. Removed unused imports.
8. **New API endpoint**: `GET /api/reports/team/:groupId/rejects/weekly` — last 12 weeks of reject counts for bar chart.
9. **New API client function**: `getTeamWeeklyRejects(groupId)` in `src/api/client.ts`.
10. **New types**: `TeamWeeklyRejects`, updated `UnplannedTypeSummary` (thisMonth fields), `UnplannedStory` (completedAt, storyMonth), `TeamRejects` (thisMonthRejects, unplannedRejects, thisMonthEpicRejects, thisMonthUnplannedRejects).

### Session 7
1. **Hidden teams**: Added `hidden` column to `shortcut_groups` table. Teams can be toggled visible/hidden via sidebar "Manage" mode. Hidden teams are excluded from sidebar navigation, dashboard cards, and all-teams aggregation.
2. **Sync optimization for hidden teams**: Sync still upserts all groups from Shortcut API (keeps list fresh), but skips syncing stories for epics that belong exclusively to hidden groups. Velocity search API calls naturally skipped since hidden teams don't appear in navigation.
3. **All Teams page**: New `/all-teams` route showing aggregated data across all visible (non-hidden) teams. Uses identical layout to individual team pages (velocity chart, QA rejects, unplanned work, epic list, developer summary).
4. **All-teams backend endpoints**: `GET /api/reports/all-teams` (aggregate report), `GET /api/reports/all-teams/rejects` (aggregate rejects), `GET /api/reports/all-teams/rejects/weekly` (aggregate weekly rejects). Velocity aggregation merges per-team cached data, falling back to DB aggregate.
5. **Groups API changes**: `GET /api/shortcut/groups` now returns `hidden` field and defaults to visible-only; accepts `?includeHidden=true` for manage UI. New `PUT /api/shortcut/groups/:id/hidden` endpoint toggles visibility.
6. **Refactored TeamDashboardPage**: Extracted all rendering logic into shared `TeamDashboardContent` component (`src/components/team/TeamDashboardContent.tsx`). Both `TeamDashboardPage` and `AllTeamsPage` are thin wrappers that load data and delegate rendering. `QARejectsSection` accepts `weeklyRejectsFetcher` prop to support both team-specific and all-teams fetchers.
7. **Sidebar manage mode**: "Manage" button next to "Teams" header toggles between nav mode (visible teams as links) and manage mode (all teams with toggle switches). Uses `useAllTeams()` hook + `setTeamHidden` mutation with React Query cache invalidation.
8. **New frontend functions**: `getAllGroups()`, `setTeamHidden()`, `getAllTeamsReport()`, `getAllTeamsRejects()`, `getAllTeamsWeeklyRejects()` in API client. `useAllTeams()`, `useAllTeamsReport()` hooks.
9. **Cache invalidation**: `velocity:all` cache key invalidated when a team's hidden state changes. Dashboard query filters hidden teams via `WHERE hidden = 0`.
