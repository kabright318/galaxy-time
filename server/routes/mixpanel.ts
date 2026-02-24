import { Router } from 'express'
import db from '../db.js'
import { apiCache } from '../utils/cache.js'

const router = Router()

function getMixpanelCredentials(): { username: string; secret: string; projectId: string } | null {
  const getVal = (key: string) =>
    (db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined)?.value
  const username = getVal('mixpanelUsername')
  const secret = getVal('mixpanelSecret')
  const projectId = getVal('mixpanelProjectId')
  if (!username || !secret || !projectId) return null
  return { username, secret, projectId }
}

function mixpanelAuth(username: string, secret: string): string {
  return `Basic ${Buffer.from(`${username}:${secret}`).toString('base64')}`
}

// Helper: fetch raw export data from Mixpanel
// Returns JSONL (newline-delimited JSON) — each line is { event, properties: { time, company, ... } }
async function fetchRawExport(
  creds: { username: string; secret: string; projectId: string },
  fromDate: string,
  toDate: string,
  eventFilter?: string,
): Promise<{ event: string; properties: Record<string, any> }[]> {
  const auth = mixpanelAuth(creds.username, creds.secret)

  const url = new URL('https://data.mixpanel.com/api/2.0/export')
  url.searchParams.set('project_id', creds.projectId)
  url.searchParams.set('from_date', fromDate)
  url.searchParams.set('to_date', toDate)
  if (eventFilter) {
    // Mixpanel raw export uses JSON array for event filter
    url.searchParams.set('event', JSON.stringify([eventFilter]))
  }

  const response = await fetch(url.toString(), {
    headers: { 'Authorization': auth, 'Accept': 'text/plain' },
  })

  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(`Mixpanel export API returned ${response.status}: ${body.slice(0, 200)}`)
  }

  const text = await response.text()
  const results: { event: string; properties: Record<string, any> }[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      results.push(JSON.parse(line))
    } catch { /* skip malformed lines */ }
  }
  return results
}

// Helper: fetch user profiles from Mixpanel Engage API to resolve distinct_id → $company
// Returns a map of distinct_id → company name. Falls back gracefully if Engage API is unavailable.
async function fetchUserCompanyMap(
  creds: { username: string; secret: string; projectId: string },
  distinctIds: Set<string>,
): Promise<Record<string, string>> {
  const cacheKey = 'mixpanel:userCompanyMap'
  const cached = apiCache.get<Record<string, string>>(cacheKey)
  if (cached) return cached

  const auth = mixpanelAuth(creds.username, creds.secret)
  const map: Record<string, string> = {}

  try {
    // Fetch all user profiles with $company property using pagination
    let sessionId: string | null = null
    let page = 0
    let hasMore = true

    while (hasMore) {
      const params = new URLSearchParams()
      params.set('project_id', creds.projectId)
      params.set('output_properties', JSON.stringify(['$company']))
      if (sessionId) {
        params.set('session_id', sessionId)
        params.set('page', String(page))
      }

      const response = await fetch(
        `https://mixpanel.com/api/query/engage?${params.toString()}`,
        {
          method: 'POST',
          headers: {
            'Authorization': auth,
            'Accept': 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        },
      )

      if (!response.ok) {
        const body = await response.text().catch(() => '')
        console.warn(`Mixpanel Engage API returned ${response.status}: ${body.slice(0, 200)}`)
        // If Engage API is not available (402/403), return empty map — caller will use distinct_id
        break
      }

      const data = await response.json() as {
        results: { $distinct_id: string; $properties: Record<string, any> }[]
        session_id?: string
        total?: number
        page?: number
        page_size?: number
      }

      for (const profile of data.results || []) {
        const company = profile.$properties?.$company
        if (company && typeof company === 'string') {
          map[profile.$distinct_id] = company
        }
      }

      // Handle pagination
      if (!sessionId && data.session_id) {
        sessionId = data.session_id
      }
      const totalProfiles = data.total || 0
      const pageSize = data.page_size || 1000
      page++
      hasMore = page * pageSize < totalProfiles && data.results?.length > 0
    }

    // Cache for 10 minutes — user profiles don't change frequently
    apiCache.set(cacheKey, map, 10 * 60 * 1000)
    console.log(`Fetched ${Object.keys(map).length} user→company mappings from Mixpanel Engage API`)
  } catch (err: any) {
    console.warn('Failed to fetch user profiles from Mixpanel Engage API:', err.message)
    // Return empty map — caller will fall back to distinct_id
  }

  return map
}

// ---------- Metadata helpers: read/write SQLite for instant dropdown loading ----------

interface MetadataRow { key: string; data: string; updated_at: string }

/** Read cached metadata from SQLite. Returns null if not found. */
function getMetadata(key: string): { data: string[]; updatedAt: string } | null {
  const row = db.prepare('SELECT data, updated_at FROM mixpanel_metadata WHERE key = ?').get(key) as MetadataRow | undefined
  if (!row) return null
  try {
    return { data: JSON.parse(row.data) as string[], updatedAt: row.updated_at }
  } catch { return null }
}

/** Write metadata to SQLite. */
function setMetadata(key: string, data: string[]): void {
  db.prepare(`
    INSERT INTO mixpanel_metadata (key, data, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
  `).run(key, JSON.stringify(data))
}

/** Run the expensive 30-day raw event scan, persist modules/events to SQLite, return summary. */
async function runMetadataScan(creds: { username: string; secret: string; projectId: string }) {
  const toDate = new Date()
  const fromDate = new Date(toDate)
  fromDate.setUTCDate(fromDate.getUTCDate() - 30)
  const fmt = (d: Date) => d.toISOString().split('T')[0]

  const rows = await fetchRawExport(creds, fmt(fromDate), fmt(toDate))

  // Extract unique modules
  const moduleSet = new Set<string>()
  // Extract events globally and per-module
  const allEvents = new Set<string>()
  const eventsByModule: Record<string, Set<string>> = {}

  for (const row of rows) {
    const mod = row.properties?.module || row.properties?.Module
    if (mod && typeof mod === 'string') moduleSet.add(mod)
    if (!row.event) continue
    allEvents.add(row.event)
    if (mod && typeof mod === 'string') {
      if (!eventsByModule[mod]) eventsByModule[mod] = new Set()
      eventsByModule[mod].add(row.event)
    }
  }

  // Persist to SQLite in a transaction
  const modules = Array.from(moduleSet).sort((a, b) => a.localeCompare(b))
  const events = Array.from(allEvents).sort((a, b) => a.localeCompare(b))

  const transaction = db.transaction(() => {
    setMetadata('modules', modules)
    setMetadata('events', events)
    for (const [mod, evts] of Object.entries(eventsByModule)) {
      setMetadata(`events:${mod}`, Array.from(evts).sort((a, b) => a.localeCompare(b)))
    }
  })
  transaction()

  return { modules: modules.length, events: events.length, rawRows: rows.length }
}

// POST /api/mixpanel/scan — trigger a fresh 30-day scan and persist metadata to SQLite
// This is the only endpoint that does the expensive Mixpanel raw export for dropdowns.
let scanInProgress = false
router.post('/scan', async (_req, res) => {
  if (scanInProgress) {
    res.json({ status: 'already_running' })
    return
  }

  const creds = getMixpanelCredentials()
  if (!creds) {
    res.status(400).json({ error: 'Mixpanel not configured' })
    return
  }

  scanInProgress = true
  try {
    const summary = await runMetadataScan(creds)
    res.json({ status: 'complete', ...summary })
  } catch (err: any) {
    console.error('Mixpanel metadata scan error:', err.message)
    res.status(500).json({ error: err.message || 'Scan failed' })
  } finally {
    scanInProgress = false
  }
})

// GET /api/mixpanel/scan/status — check if metadata exists and when it was last refreshed
router.get('/scan/status', (_req, res) => {
  const meta = getMetadata('modules')
  const creds = getMixpanelCredentials()
  res.json({
    configured: !!creds,
    hasData: !!meta,
    lastScanned: meta?.updatedAt || null,
    scanning: scanInProgress,
  })
})

// GET /api/mixpanel/modules — instant read from SQLite
router.get('/modules', async (_req, res) => {
  const creds = getMixpanelCredentials()
  if (!creds) {
    res.status(400).json({ error: 'Mixpanel not configured' })
    return
  }

  const meta = getMetadata('modules')
  if (meta) {
    res.json(meta.data)
    return
  }

  // First-time: no data yet, trigger a scan in the background and return empty for now
  res.json([])
  // Fire-and-forget background scan
  runMetadataScan(creds).catch(err => console.error('Background scan failed:', err.message))
})

// GET /api/mixpanel/events — instant read from SQLite
// Optional query param: ?module=X to filter events to only those with that module property
router.get('/events', async (req, res) => {
  const moduleFilter = (req.query.module as string) || ''

  const creds = getMixpanelCredentials()
  if (!creds) {
    res.status(400).json({ error: 'Mixpanel not configured' })
    return
  }

  const cacheKey = moduleFilter ? `events:${moduleFilter}` : 'events'
  const meta = getMetadata(cacheKey)
  if (meta) {
    res.json(meta.data)
    return
  }

  // Fallback: if module-specific data doesn't exist, try all events
  if (moduleFilter) {
    const allMeta = getMetadata('events')
    if (allMeta) {
      res.json(allMeta.data)
      return
    }
  }

  // No data at all — return empty, background scan will populate
  res.json([])
})

// GET /api/mixpanel/epic/:epicId/config — get saved usage config
router.get('/epic/:epicId/config', (req, res) => {
  const epicId = parseInt(req.params.epicId, 10)
  const row = db.prepare('SELECT go_live_date, mixpanel_event, module FROM epic_usage_config WHERE epic_id = ?').get(epicId) as
    | { go_live_date: string | null; mixpanel_event: string | null; module: string | null }
    | undefined

  res.json(row || null)
})

// PUT /api/mixpanel/epic/:epicId/config — save usage config
router.put('/epic/:epicId/config', (req, res) => {
  const epicId = parseInt(req.params.epicId, 10)
  const { goLiveDate, mixpanelEvent, module } = req.body

  db.prepare(`
    INSERT INTO epic_usage_config (epic_id, go_live_date, mixpanel_event, module, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(epic_id) DO UPDATE SET
      go_live_date = excluded.go_live_date,
      mixpanel_event = excluded.mixpanel_event,
      module = excluded.module,
      updated_at = CURRENT_TIMESTAMP
  `).run(epicId, goLiveDate || null, mixpanelEvent || null, module || null)

  res.json({ success: true })
})

// GET /api/mixpanel/epic/:epicId/data — fetch and aggregate Mixpanel raw export data
router.get('/epic/:epicId/data', async (req, res) => {
  const { goLiveDate, event } = req.query as { goLiveDate: string; event: string }

  if (!goLiveDate || !event) {
    res.status(400).json({ error: 'goLiveDate and event are required' })
    return
  }

  const cacheKey = `mixpanel:usage:${event}:${goLiveDate}`
  const cached = apiCache.get(cacheKey)
  if (cached) {
    res.json(cached)
    return
  }

  const creds = getMixpanelCredentials()
  if (!creds) {
    res.status(400).json({ error: 'Mixpanel not configured' })
    return
  }

  try {
    // Compute 6 weeks before and 6 weeks after go-live, aligned to Monday boundaries
    const goLive = new Date(goLiveDate + 'T00:00:00Z')

    // Find Monday of the go-live week
    const goLiveDay = goLive.getUTCDay()
    const goLiveMonday = new Date(goLive)
    goLiveMonday.setUTCDate(goLiveMonday.getUTCDate() - ((goLiveDay + 6) % 7))

    // 6 weeks before = start from 6 weeks before go-live Monday
    const fromDate = new Date(goLiveMonday)
    fromDate.setUTCDate(fromDate.getUTCDate() - 42)

    // 6 weeks after = end at go-live Monday + 6 weeks - 1 day (Sunday)
    let toDate = new Date(goLiveMonday)
    toDate.setUTCDate(toDate.getUTCDate() + 41)

    // Cap toDate at today — Mixpanel raw export rejects future dates
    const today = new Date()
    today.setUTCHours(0, 0, 0, 0)
    if (toDate > today) {
      toDate = today
    }

    const fmt = (d: Date) => d.toISOString().split('T')[0]

    // Fetch raw events from Mixpanel export API, filtered to the specific event
    const rows = await fetchRawExport(creds, fmt(fromDate), fmt(toDate), event)

    // Collect unique distinct_ids from events, then resolve to company names via Engage API
    const distinctIds = new Set<string>()
    for (const row of rows) {
      const did = row.properties?.distinct_id
      if (did) distinctIds.add(String(did))
    }
    const userCompanyMap = await fetchUserCompanyMap(creds, distinctIds)

    // Build 12 weekly buckets (Mon-Sun), but only include weeks that start on or before today
    const weeks: { start: string; end: string }[] = []
    const cursor = new Date(fromDate)
    for (let w = 0; w < 12; w++) {
      const weekStart = new Date(cursor)
      if (weekStart > today) break // don't include fully-future weeks
      const weekEnd = new Date(cursor)
      weekEnd.setUTCDate(weekEnd.getUTCDate() + 6)
      weeks.push({ start: fmt(weekStart), end: fmt(weekEnd) })
      cursor.setUTCDate(cursor.getUTCDate() + 7)
    }
    const numWeeks = weeks.length

    // Aggregate per company per week from raw events
    // Company is resolved via: distinct_id → Engage API $company profile property
    const companyData: Record<string, number[]> = {}

    for (const row of rows) {
      const props = row.properties || {}
      const distinctId = props.distinct_id ? String(props.distinct_id) : ''
      // Resolve company: Engage API lookup, then fall back to event-level company prop, then distinct_id
      const company = userCompanyMap[distinctId]
        || props.company || props.Company
        || distinctId
        || '(unknown)'
      // time is unix epoch in seconds
      const time = props.time
      if (!time) continue
      const dateStr = new Date(time * 1000).toISOString().split('T')[0]

      if (!companyData[company]) companyData[company] = new Array(numWeeks).fill(0)
      for (let w = 0; w < numWeeks; w++) {
        if (dateStr >= weeks[w].start && dateStr <= weeks[w].end) {
          companyData[company][w] += 1
          break
        }
      }
    }

    // Build weekly totals for line chart
    const weekLabels = weeks.map(w => w.start)
    const weeklyTotals = weeks.map((_week, i) => {
      return Object.values(companyData).reduce((sum, arr) => sum + arr[i], 0)
    })

    // 4-week moving average
    const chart = weekLabels.map((label, i) => {
      const windowStart = Math.max(0, i - 3)
      const window = weeklyTotals.slice(windowStart, i + 1)
      const avg = window.reduce((sum, c) => sum + c, 0) / window.length
      return {
        week: label,
        count: weeklyTotals[i],
        movingAvg: Math.round(avg * 10) / 10,
      }
    })

    // Company breakdown — "before" = weeks before go-live Monday, "after" = weeks from go-live Monday onward
    // Find the index of the go-live week (first week whose start >= goLiveMonday)
    const goLiveMondayStr = fmt(goLiveMonday)
    let goLiveWeekIdx = numWeeks // default: all weeks are "before" if go-live is in the future
    for (let w = 0; w < numWeeks; w++) {
      if (weeks[w].start >= goLiveMondayStr) {
        goLiveWeekIdx = w
        break
      }
    }

    const companies = Object.entries(companyData).map(([name, weekCounts]) => {
      const totalBefore = weekCounts.slice(0, goLiveWeekIdx).reduce((s, c) => s + c, 0)
      const totalAfter = weekCounts.slice(goLiveWeekIdx).reduce((s, c) => s + c, 0)
      return {
        company: name,
        weeks: weekCounts,
        totalBefore,
        totalAfter,
        delta: totalAfter - totalBefore,
      }
    })

    // Sort by delta descending
    companies.sort((a, b) => b.delta - a.delta)

    // Total row
    const totalRow = {
      company: 'Total',
      weeks: Array.from({ length: numWeeks }, (_, i) => companies.reduce((s, c) => s + c.weeks[i], 0)),
      totalBefore: companies.reduce((s, c) => s + c.totalBefore, 0),
      totalAfter: companies.reduce((s, c) => s + c.totalAfter, 0),
      delta: companies.reduce((s, c) => s + c.delta, 0),
    }

    const result = {
      weeks: weekLabels,
      goLiveDate,
      goLiveWeek: fmt(goLiveMonday),
      goLiveWeekIdx,
      chart,
      companies,
      totalRow,
    }

    apiCache.set(cacheKey, result, 5 * 60 * 1000)
    res.json(result)
  } catch (err: any) {
    console.error('Mixpanel usage data error:', err.message)
    res.status(500).json({ error: err.message || 'Failed to fetch usage data from Mixpanel' })
  }
})

export default router
