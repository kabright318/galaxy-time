import { Router } from 'express'
import db from '../db.js'
import { apiCache } from '../utils/cache.js'

const router = Router()

// Helper: get start of current ISO week (Monday)
function getCurrentWeekStart(): string {
  const now = new Date()
  const day = now.getDay()
  const diff = now.getDate() - day + (day === 0 ? -6 : 1)
  const monday = new Date(now.setDate(diff))
  return monday.toISOString().split('T')[0]
}

// Helper: get start of current month
function getCurrentMonthStart(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

// GET /api/reports/dashboard
router.get('/dashboard', (_req, res) => {
  const weekStart = getCurrentWeekStart()

  // Total hours all time (from time_entries directly — never loses data)
  const totalRow = db.prepare('SELECT COALESCE(SUM(hours), 0) as total FROM time_entries').get() as any
  const totalHours = totalRow.total

  // Hours this week
  const weekRow = db.prepare('SELECT COALESCE(SUM(hours), 0) as total FROM time_entries WHERE date >= ?').get(weekStart) as any
  const hoursThisWeek = weekRow.total

  // Active epics
  const epicRow = db.prepare('SELECT COUNT(*) as count FROM shortcut_epics WHERE completed = 0').get() as any
  const activeEpics = epicRow.count

  // Active developers
  const devRow = db.prepare('SELECT COUNT(DISTINCT developer_name) as count FROM time_entries').get() as any
  const activeDevelopers = devRow.count

  // Per-team summaries (exclude hidden teams)
  const groups = db.prepare('SELECT id, name FROM shortcut_groups WHERE hidden = 0 ORDER BY name').all() as any[]
  const teams = groups.map((g: any) => {
    // Hours for this team: LEFT JOIN to avoid losing hours for unsynced stories
    const teamTotal = db.prepare(`
      SELECT COALESCE(SUM(te.hours), 0) as total
      FROM time_entries te
      LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
      WHERE ss.group_id = ?
    `).get(g.id) as any

    const teamWeek = db.prepare(`
      SELECT COALESCE(SUM(te.hours), 0) as total
      FROM time_entries te
      LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
      WHERE ss.group_id = ? AND te.date >= ?
    `).get(g.id, weekStart) as any

    // Multi-group epic filtering: check both primary group_id and group_ids JSON array
    const teamActiveEpics = db.prepare(`
      SELECT COUNT(*) as count FROM shortcut_epics
      WHERE (group_id = ? OR group_ids LIKE ?) AND completed = 0
    `).get(g.id, `%"${g.id}"%`) as any

    // Top epic by hours
    const topEpic = db.prepare(`
      SELECT se.name, COALESCE(SUM(te.hours), 0) as hours
      FROM time_entries te
      JOIN shortcut_stories ss ON ss.id = te.story_id
      JOIN shortcut_epics se ON se.id = ss.epic_id
      WHERE ss.group_id = ?
      GROUP BY se.id
      ORDER BY hours DESC
      LIMIT 1
    `).get(g.id) as any

    const estimatedEpics = db.prepare(`
      SELECT COUNT(*) as count FROM shortcut_epics se
      JOIN epic_estimates ee ON ee.epic_id = se.id
      WHERE se.group_id = ? OR se.group_ids LIKE ?
    `).get(g.id, `%"${g.id}"%`) as any

    return {
      groupId: g.id,
      name: g.name,
      activeEpics: teamActiveEpics.count,
      estimatedEpicCount: estimatedEpics.count,
      totalHours: teamTotal.total,
      hoursThisWeek: teamWeek.total,
      topEpic: topEpic ? { name: topEpic.name, hours: topEpic.hours } : null,
    }
  })

  // Add "Uncategorized" bucket for hours with NULL story_id or unmatched stories
  const uncatTotal = db.prepare(`
    SELECT COALESCE(SUM(te.hours), 0) as total
    FROM time_entries te
    WHERE te.story_id IS NULL
       OR te.story_id NOT IN (SELECT id FROM shortcut_stories)
  `).get() as any

  const uncatWeek = db.prepare(`
    SELECT COALESCE(SUM(te.hours), 0) as total
    FROM time_entries te
    WHERE (te.story_id IS NULL
       OR te.story_id NOT IN (SELECT id FROM shortcut_stories))
       AND te.date >= ?
  `).get(weekStart) as any

  if (uncatTotal.total > 0) {
    teams.push({
      groupId: '__uncategorized__',
      name: 'Uncategorized',
      activeEpics: 0,
      estimatedEpicCount: 0,
      totalHours: uncatTotal.total,
      hoursThisWeek: uncatWeek.total,
      topEpic: null,
    })
  }

  // Monthly hours
  const monthlyHours = db.prepare(`
    SELECT strftime('%Y-%m', date) as month, SUM(hours) as hours
    FROM time_entries
    GROUP BY month
    ORDER BY month
  `).all() as { month: string; hours: number }[]

  // Recent uploads
  const recentUploads = db.prepare('SELECT * FROM csv_uploads ORDER BY uploaded_at DESC LIMIT 5').all()

  res.json({ totalHours, hoursThisWeek, activeEpics, activeDevelopers, monthlyHours, teams, recentUploads })
})

// GET /api/reports/all-teams — aggregate report across all visible (non-hidden) teams
router.get('/all-teams', async (_req, res) => {
  const groups = db.prepare('SELECT id, name FROM shortcut_groups WHERE hidden = 0 ORDER BY name').all() as { id: string; name: string }[]

  if (groups.length === 0) {
    res.json({
      groupId: 'all',
      name: 'All Teams',
      totalHours: 0,
      developerCount: 0,
      epics: [],
      developers: [],
      weeklyPoints: [],
      unplanned: { byType: [], monthlyHours: [], stories: [] },
    })
    return
  }

  const groupIds = groups.map(g => g.id)
  const ph = groupIds.map(() => '?').join(',')
  const groupIdsLike = groupIds.map(id => `%"${id}"%`)

  // Total hours across all visible teams
  const totalRow = db.prepare(`
    SELECT COALESCE(SUM(te.hours), 0) as total
    FROM time_entries te
    LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.group_id IN (${ph})
  `).get(...groupIds) as any

  // Developer count
  const devRow = db.prepare(`
    SELECT COUNT(DISTINCT te.developer_name) as count
    FROM time_entries te
    LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.group_id IN (${ph})
  `).get(...groupIds) as any

  // Epics across all visible teams (deduplicated via DISTINCT)
  const likeConditions = groupIdsLike.map(() => 'group_ids LIKE ?').join(' OR ')
  const epics = db.prepare(`
    SELECT id, name, state, completed, app_url, deadline
    FROM shortcut_epics
    WHERE group_id IN (${ph}) OR ${likeConditions}
    ORDER BY completed ASC, name ASC
  `).all(...groupIds, ...groupIdsLike) as any[]

  // Deduplicate epics (multi-group epics could match multiple conditions)
  const seenEpicIds = new Set<number>()
  const uniqueEpics = epics.filter((e: any) => {
    if (seenEpicIds.has(e.id)) return false
    seenEpicIds.add(e.id)
    return true
  })

  const epicSummaries = uniqueEpics.map((epic: any) => {
    const epicHours = db.prepare(`
      SELECT COALESCE(SUM(te.hours), 0) as total
      FROM time_entries te
      JOIN shortcut_stories ss ON ss.id = te.story_id
      WHERE ss.epic_id = ?
    `).get(epic.id) as any

    const estimate = db.prepare('SELECT estimated_hours FROM epic_estimates WHERE epic_id = ?').get(epic.id) as any

    const points = db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN estimate IS NOT NULL THEN estimate ELSE 0 END), 0) as total,
             COALESCE(SUM(CASE WHEN completed = 1 AND estimate IS NOT NULL THEN estimate ELSE 0 END), 0) as completed
      FROM shortcut_stories WHERE epic_id = ?
    `).get(epic.id) as any

    const stories = db.prepare('SELECT COUNT(*) as total, SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END) as completed FROM shortcut_stories WHERE epic_id = ?').get(epic.id) as any

    const devHours = db.prepare(`
      SELECT te.developer_name as name, SUM(te.hours) as hours
      FROM time_entries te
      JOIN shortcut_stories ss ON ss.id = te.story_id
      WHERE ss.epic_id = ?
      GROUP BY te.developer_name
      ORDER BY hours DESC
    `).all(epic.id) as any[]

    const dateRange = db.prepare(`
      SELECT MIN(te.date) as startDate, MAX(te.date) as endDate
      FROM time_entries te
      JOIN shortcut_stories ss ON ss.id = te.story_id
      WHERE ss.epic_id = ?
    `).get(epic.id) as any

    return {
      epicId: epic.id,
      name: epic.name,
      state: epic.state,
      completed: !!epic.completed,
      appUrl: epic.app_url,
      totalHours: epicHours.total,
      estimatedHours: estimate?.estimated_hours ?? null,
      totalPoints: points.total,
      completedPoints: points.completed,
      storyCount: stories.total,
      completedStoryCount: stories.completed,
      developerHours: devHours,
      startDate: dateRange?.startDate ?? null,
      endDate: dateRange?.endDate ?? null,
    }
  })

  epicSummaries.sort((a: any, b: any) => {
    const stateCompare = (a.state || '').localeCompare(b.state || '')
    if (stateCompare !== 0) return stateCompare
    if (a.startDate && b.startDate) return a.startDate.localeCompare(b.startDate)
    if (a.startDate && !b.startDate) return -1
    if (!a.startDate && b.startDate) return 1
    return 0
  })

  // Unplanned work across all visible teams
  const monthStart = getCurrentMonthStart()

  const unplannedCounts = db.prepare(`
    SELECT ss.story_type,
           COUNT(*) as storyCount,
           SUM(CASE WHEN ss.completed = 1 THEN 1 ELSE 0 END) as completedCount,
           COALESCE(SUM(ss.estimate), 0) as totalPoints
    FROM shortcut_stories ss
    WHERE ss.group_id IN (${ph}) AND ss.epic_id IS NULL
    GROUP BY ss.story_type
  `).all(...groupIds) as any[]

  const unplannedHours = db.prepare(`
    SELECT ss.story_type, COALESCE(SUM(te.hours), 0) as totalHours
    FROM time_entries te
    JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.group_id IN (${ph}) AND ss.epic_id IS NULL
    GROUP BY ss.story_type
  `).all(...groupIds) as any[]

  const unplannedCountsThisMonth = db.prepare(`
    SELECT ss.story_type,
           COUNT(*) as storyCount,
           COALESCE(SUM(ss.estimate), 0) as totalPoints
    FROM shortcut_stories ss
    WHERE ss.group_id IN (${ph}) AND ss.epic_id IS NULL
      AND ss.id IN (SELECT DISTINCT story_id FROM time_entries WHERE date >= ? AND story_id IS NOT NULL)
    GROUP BY ss.story_type
  `).all(...groupIds, monthStart) as any[]

  const unplannedHoursThisMonth = db.prepare(`
    SELECT ss.story_type, COALESCE(SUM(te.hours), 0) as totalHours
    FROM time_entries te
    JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.group_id IN (${ph}) AND ss.epic_id IS NULL AND te.date >= ?
    GROUP BY ss.story_type
  `).all(...groupIds, monthStart) as any[]

  const hoursMap = new Map(unplannedHours.map((h: any) => [h.story_type, h.totalHours]))
  const thisMonthCountsMap = new Map(unplannedCountsThisMonth.map((c: any) => [c.story_type, c]))
  const thisMonthHoursMap = new Map(unplannedHoursThisMonth.map((h: any) => [h.story_type, h.totalHours]))
  const unplannedByType = unplannedCounts.map((c: any) => {
    const tmCounts = thisMonthCountsMap.get(c.story_type)
    return {
      storyType: c.story_type,
      storyCount: c.storyCount,
      completedCount: c.completedCount,
      totalPoints: c.totalPoints,
      totalHours: hoursMap.get(c.story_type) || 0,
      thisMonthStoryCount: tmCounts?.storyCount || 0,
      thisMonthPoints: tmCounts?.totalPoints || 0,
      thisMonthHours: thisMonthHoursMap.get(c.story_type) || 0,
    }
  })

  const unplannedMonthly = db.prepare(`
    SELECT ss.story_type as storyType,
           strftime('%Y-%m', te.date) as month,
           COALESCE(SUM(te.hours), 0) as hours
    FROM time_entries te
    JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.group_id IN (${ph}) AND ss.epic_id IS NULL
    GROUP BY ss.story_type, month
    ORDER BY month DESC
  `).all(...groupIds) as any[]

  const unplannedStories = db.prepare(`
    SELECT ss.id, ss.name, ss.story_type as storyType, ss.estimate,
           ss.workflow_state_name as state, ss.workflow_state_type as stateType,
           ss.completed, ss.app_url as appUrl, ss.completed_at as completedAt,
           COALESCE(SUM(te.hours), 0) as totalHours,
           COALESCE(
             strftime('%Y-%m', ss.completed_at),
             strftime('%Y-%m', MAX(te.date)),
             NULL
           ) as storyMonth
    FROM shortcut_stories ss
    LEFT JOIN time_entries te ON te.story_id = ss.id
    WHERE ss.group_id IN (${ph}) AND ss.epic_id IS NULL
    GROUP BY ss.id
    ORDER BY ss.story_type, storyMonth DESC, totalHours DESC
  `).all(...groupIds) as any[]

  const unplanned = {
    byType: unplannedByType,
    monthlyHours: unplannedMonthly,
    stories: unplannedStories.map((s: any) => ({
      ...s,
      completed: !!s.completed,
      estimate: s.estimate ?? null,
      completedAt: s.completedAt ?? null,
      storyMonth: s.storyMonth ?? null,
    })),
  }

  // Developer summary across all visible teams
  const developers = db.prepare(`
    SELECT te.developer_name as name, SUM(te.hours) as hours
    FROM time_entries te
    LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.group_id IN (${ph})
    GROUP BY te.developer_name
    ORDER BY hours DESC
  `).all(...groupIds) as any[]

  // Weekly velocity — merge per-team velocity data
  const velocityCacheKey = 'velocity:all'
  const weeklyPoints = await apiCache.getOrFetch<{ week: string; points: number; stories: any[] }[]>(
    velocityCacheKey,
    async () => {
      const allWeekData = new Map<string, { week: string; points: number; stories: any[] }>()

      for (const group of groups) {
        const teamCacheKey = `velocity:${group.id}`
        const teamData = apiCache.get<{ week: string; points: number; stories: any[] }[]>(teamCacheKey)
        if (teamData) {
          for (const entry of teamData) {
            if (!allWeekData.has(entry.week)) {
              allWeekData.set(entry.week, { week: entry.week, points: 0, stories: [] })
            }
            const combined = allWeekData.get(entry.week)!
            combined.points += entry.points
            combined.stories.push(...entry.stories)
          }
        }
      }

      // If we got data from per-team caches, use it
      if (allWeekData.size > 0) {
        return [...allWeekData.values()].sort((a, b) => a.week.localeCompare(b.week))
      }

      // Fallback: aggregate from DB across all visible teams
      const weeklyStoryRows = db.prepare(`
        SELECT date(ss.completed_at, 'weekday 0', '-6 days') as week_key,
               ss.id as storyId,
               ss.name,
               ss.story_type as storyType,
               COALESCE(ss.estimate, 0) as points,
               ss.app_url as appUrl,
               ss.completed_at as completedAt,
               COALESCE(te.hours, 0) as hours
        FROM shortcut_stories ss
        LEFT JOIN (
          SELECT story_id, SUM(hours) as hours
          FROM time_entries
          GROUP BY story_id
        ) te ON te.story_id = ss.id
        WHERE ss.group_id IN (${ph}) AND ss.completed = 1 AND ss.completed_at IS NOT NULL
        ORDER BY week_key, hours DESC
      `).all(...groupIds) as any[]

      const weekMap = new Map<string, { week: string; points: number; stories: any[] }>()
      for (const row of weeklyStoryRows) {
        if (!weekMap.has(row.week_key)) {
          weekMap.set(row.week_key, { week: row.week_key, points: 0, stories: [] })
        }
        const entry = weekMap.get(row.week_key)!
        entry.points += row.points
        entry.stories.push({
          storyId: row.storyId,
          name: row.name,
          storyType: row.storyType,
          points: row.points,
          appUrl: row.appUrl,
          hours: row.hours,
          completedAt: row.completedAt,
        })
      }

      return [...weekMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, v]) => v)
    }
  )

  res.json({
    groupId: 'all',
    name: 'All Teams',
    totalHours: totalRow.total,
    developerCount: devRow.count,
    epics: epicSummaries,
    developers,
    weeklyPoints,
    unplanned,
  })
})

// GET /api/reports/all-teams/rejects — aggregate QA rejects across visible teams
router.get('/all-teams/rejects', (req, res) => {
  const groups = db.prepare('SELECT id FROM shortcut_groups WHERE hidden = 0').all() as { id: string }[]
  if (groups.length === 0) {
    res.json({ groupId: 'all', totalRejects: 0, thisMonthRejects: 0, unplannedRejects: 0, epicRejects: [], thisMonthEpicRejects: [], thisMonthUnplannedRejects: 0, error: null })
    return
  }

  const groupIds = groups.map(g => g.id)
  const ph = groupIds.map(() => '?').join(',')

  // Use all cached reject counts
  const stories = db.prepare(`SELECT id, epic_id FROM shortcut_stories WHERE group_id IN (${ph})`).all(...groupIds) as { id: number; epic_id: number | null }[]
  const storyIds = stories.map(s => s.id)

  if (storyIds.length === 0) {
    res.json({ groupId: 'all', totalRejects: 0, thisMonthRejects: 0, unplannedRejects: 0, epicRejects: [], thisMonthEpicRejects: [], thisMonthUnplannedRejects: 0, error: null })
    return
  }

  const storyPh = storyIds.map(() => '?').join(',')
  const allCached = db.prepare(
    `SELECT story_id, reject_count FROM qa_rejects WHERE story_id IN (${storyPh})`
  ).all(...storyIds) as { story_id: number; reject_count: number }[]
  const cachedMap = new Map(allCached.map(c => [c.story_id, c.reject_count]))

  // Story-to-epic mapping
  const storyEpicMap = new Map(stories.map(s => [s.id, s.epic_id]))
  const epicNameRows = db.prepare(`
    SELECT id, name FROM shortcut_epics WHERE id IN (SELECT DISTINCT epic_id FROM shortcut_stories WHERE group_id IN (${ph}) AND epic_id IS NOT NULL)
  `).all(...groupIds) as { id: number; name: string }[]
  const epicNameMap = new Map(epicNameRows.map(e => [e.id, e.name]))

  const epicRejectCounts = new Map<number, number>()
  let unplannedRejects = 0
  for (const [storyId, count] of cachedMap) {
    if (count > 0) {
      const epicId = storyEpicMap.get(storyId)
      if (epicId) {
        epicRejectCounts.set(epicId, (epicRejectCounts.get(epicId) || 0) + count)
      } else {
        unplannedRejects += count
      }
    }
  }

  const totalRejects = [...cachedMap.values()].reduce((sum, c) => sum + c, 0)
  const epicRejects = [...epicRejectCounts.entries()]
    .map(([epicId, rejects]) => ({ epicId, name: epicNameMap.get(epicId) || `Epic #${epicId}`, rejects }))
    .sort((a, b) => b.rejects - a.rejects)

  const rejectMonthStart = getCurrentMonthStart()
  const thisMonthRejectsRow = db.prepare(`
    SELECT COUNT(*) as rejects FROM qa_reject_events qre
    JOIN shortcut_stories ss ON ss.id = qre.story_id
    WHERE ss.group_id IN (${ph}) AND date(qre.rejected_at) >= ?
  `).get(...groupIds, rejectMonthStart) as { rejects: number }

  const thisMonthByEpic = db.prepare(`
    SELECT ss.epic_id, se.name as epicName, COUNT(*) as rejects
    FROM qa_reject_events qre
    JOIN shortcut_stories ss ON ss.id = qre.story_id
    LEFT JOIN shortcut_epics se ON se.id = ss.epic_id
    WHERE ss.group_id IN (${ph}) AND date(qre.rejected_at) >= ?
    GROUP BY ss.epic_id
    ORDER BY rejects DESC
  `).all(...groupIds, rejectMonthStart) as { epic_id: number | null; epicName: string | null; rejects: number }[]

  const thisMonthEpicRejects = thisMonthByEpic
    .filter(r => r.epic_id !== null)
    .map(r => ({ epicId: r.epic_id!, name: r.epicName || `Epic #${r.epic_id}`, rejects: r.rejects }))
  const thisMonthUnplannedRejects = thisMonthByEpic
    .filter(r => r.epic_id === null)
    .reduce((sum, r) => sum + r.rejects, 0)

  res.json({
    groupId: 'all',
    totalRejects,
    thisMonthRejects: thisMonthRejectsRow.rejects,
    unplannedRejects,
    epicRejects,
    thisMonthEpicRejects,
    thisMonthUnplannedRejects,
    error: null,
  })
})

// GET /api/reports/all-teams/rejects/weekly
router.get('/all-teams/rejects/weekly', (_req, res) => {
  const groups = db.prepare('SELECT id FROM shortcut_groups WHERE hidden = 0').all() as { id: string }[]
  if (groups.length === 0) {
    res.json({ groupId: 'all', weeklyRejects: [], thisMonthRejects: 0 })
    return
  }

  const groupIds = groups.map(g => g.id)
  const ph = groupIds.map(() => '?').join(',')

  const now = new Date()
  const twelveWeeksAgo = new Date(now)
  twelveWeeksAgo.setDate(twelveWeeksAgo.getDate() - 84)
  const cutoff = twelveWeeksAgo.toISOString().split('T')[0]

  const rows = db.prepare(`
    SELECT date(qre.rejected_at, 'weekday 0', '-6 days') as week,
           COUNT(*) as rejects
    FROM qa_reject_events qre
    JOIN shortcut_stories ss ON ss.id = qre.story_id
    WHERE ss.group_id IN (${ph}) AND date(qre.rejected_at) >= ?
    GROUP BY week
    ORDER BY week ASC
  `).all(...groupIds, cutoff) as { week: string; rejects: number }[]

  const weeklyMonthStart = getCurrentMonthStart()
  const thisMonthRow = db.prepare(`
    SELECT COUNT(*) as rejects FROM qa_reject_events qre
    JOIN shortcut_stories ss ON ss.id = qre.story_id
    WHERE ss.group_id IN (${ph}) AND date(qre.rejected_at) >= ?
  `).get(...groupIds, weeklyMonthStart) as { rejects: number }

  res.json({
    groupId: 'all',
    weeklyRejects: rows,
    thisMonthRejects: thisMonthRow.rejects,
  })
})

// GET /api/reports/team/:groupId
router.get('/team/:groupId', async (req, res) => {
  const { groupId } = req.params

  const group = db.prepare('SELECT id, name FROM shortcut_groups WHERE id = ?').get(groupId) as any
  if (!group) {
    res.status(404).json({ error: 'Team not found' })
    return
  }

  // Total hours for this team (LEFT JOIN to avoid losing unsynced story hours)
  const totalRow = db.prepare(`
    SELECT COALESCE(SUM(te.hours), 0) as total
    FROM time_entries te
    LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.group_id = ?
  `).get(groupId) as any

  // Developer count for this team
  const devRow = db.prepare(`
    SELECT COUNT(DISTINCT te.developer_name) as count
    FROM time_entries te
    LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.group_id = ?
  `).get(groupId) as any

  // Epics for this team (including multi-group epics)
  const epics = db.prepare(`
    SELECT id, name, state, completed, app_url, deadline
    FROM shortcut_epics
    WHERE group_id = ? OR group_ids LIKE ?
    ORDER BY completed ASC, name ASC
  `).all(groupId, `%"${groupId}"%`) as any[]

  const epicSummaries = epics.map((epic: any) => {
    const epicHours = db.prepare(`
      SELECT COALESCE(SUM(te.hours), 0) as total
      FROM time_entries te
      JOIN shortcut_stories ss ON ss.id = te.story_id
      WHERE ss.epic_id = ?
    `).get(epic.id) as any

    const estimate = db.prepare('SELECT estimated_hours FROM epic_estimates WHERE epic_id = ?').get(epic.id) as any

    const points = db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN estimate IS NOT NULL THEN estimate ELSE 0 END), 0) as total,
             COALESCE(SUM(CASE WHEN completed = 1 AND estimate IS NOT NULL THEN estimate ELSE 0 END), 0) as completed
      FROM shortcut_stories WHERE epic_id = ?
    `).get(epic.id) as any

    const stories = db.prepare('SELECT COUNT(*) as total, SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END) as completed FROM shortcut_stories WHERE epic_id = ?').get(epic.id) as any

    const devHours = db.prepare(`
      SELECT te.developer_name as name, SUM(te.hours) as hours
      FROM time_entries te
      JOIN shortcut_stories ss ON ss.id = te.story_id
      WHERE ss.epic_id = ?
      GROUP BY te.developer_name
      ORDER BY hours DESC
    `).all(epic.id) as any[]

    // Date range: earliest and latest dates with hours coded to this epic
    const dateRange = db.prepare(`
      SELECT MIN(te.date) as startDate, MAX(te.date) as endDate
      FROM time_entries te
      JOIN shortcut_stories ss ON ss.id = te.story_id
      WHERE ss.epic_id = ?
    `).get(epic.id) as any

    return {
      epicId: epic.id,
      name: epic.name,
      state: epic.state,
      completed: !!epic.completed,
      appUrl: epic.app_url,
      totalHours: epicHours.total,
      estimatedHours: estimate?.estimated_hours ?? null,
      totalPoints: points.total,
      completedPoints: points.completed,
      storyCount: stories.total,
      completedStoryCount: stories.completed,
      developerHours: devHours,
      startDate: dateRange?.startDate ?? null,
      endDate: dateRange?.endDate ?? null,
    }
  })

  // Sort epics: by state (alphabetical), then by startDate (nulls last)
  epicSummaries.sort((a: any, b: any) => {
    // First sort by state alphabetically
    const stateCompare = (a.state || '').localeCompare(b.state || '')
    if (stateCompare !== 0) return stateCompare
    // Then by startDate ascending, nulls last
    if (a.startDate && b.startDate) return a.startDate.localeCompare(b.startDate)
    if (a.startDate && !b.startDate) return -1
    if (!a.startDate && b.startDate) return 1
    return 0
  })

  // --- Unplanned work: stories not in any epic ---

  // 1. Story counts & points by type
  const unplannedCounts = db.prepare(`
    SELECT ss.story_type,
           COUNT(*) as storyCount,
           SUM(CASE WHEN ss.completed = 1 THEN 1 ELSE 0 END) as completedCount,
           COALESCE(SUM(ss.estimate), 0) as totalPoints
    FROM shortcut_stories ss
    WHERE ss.group_id = ? AND ss.epic_id IS NULL
    GROUP BY ss.story_type
  `).all(groupId) as any[]

  // 2. Hours by type
  const unplannedHours = db.prepare(`
    SELECT ss.story_type, COALESCE(SUM(te.hours), 0) as totalHours
    FROM time_entries te
    JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.group_id = ? AND ss.epic_id IS NULL
    GROUP BY ss.story_type
  `).all(groupId) as any[]

  // 2b. This month's story counts & points by type (stories with hours logged this month)
  const monthStart = getCurrentMonthStart()
  const unplannedCountsThisMonth = db.prepare(`
    SELECT ss.story_type,
           COUNT(*) as storyCount,
           COALESCE(SUM(ss.estimate), 0) as totalPoints
    FROM shortcut_stories ss
    WHERE ss.group_id = ? AND ss.epic_id IS NULL
      AND ss.id IN (SELECT DISTINCT story_id FROM time_entries WHERE date >= ? AND story_id IS NOT NULL)
    GROUP BY ss.story_type
  `).all(groupId, monthStart) as any[]

  // 2c. This month's hours by type
  const unplannedHoursThisMonth = db.prepare(`
    SELECT ss.story_type, COALESCE(SUM(te.hours), 0) as totalHours
    FROM time_entries te
    JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.group_id = ? AND ss.epic_id IS NULL AND te.date >= ?
    GROUP BY ss.story_type
  `).all(groupId, monthStart) as any[]

  // Merge counts + hours into byType summaries
  const hoursMap = new Map(unplannedHours.map((h: any) => [h.story_type, h.totalHours]))
  const thisMonthCountsMap = new Map(unplannedCountsThisMonth.map((c: any) => [c.story_type, c]))
  const thisMonthHoursMap = new Map(unplannedHoursThisMonth.map((h: any) => [h.story_type, h.totalHours]))
  const unplannedByType = unplannedCounts.map((c: any) => {
    const tmCounts = thisMonthCountsMap.get(c.story_type)
    return {
      storyType: c.story_type,
      storyCount: c.storyCount,
      completedCount: c.completedCount,
      totalPoints: c.totalPoints,
      totalHours: hoursMap.get(c.story_type) || 0,
      thisMonthStoryCount: tmCounts?.storyCount || 0,
      thisMonthPoints: tmCounts?.totalPoints || 0,
      thisMonthHours: thisMonthHoursMap.get(c.story_type) || 0,
    }
  })

  // 3. Monthly hours by story type
  const unplannedMonthly = db.prepare(`
    SELECT ss.story_type as storyType,
           strftime('%Y-%m', te.date) as month,
           COALESCE(SUM(te.hours), 0) as hours
    FROM time_entries te
    JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.group_id = ? AND ss.epic_id IS NULL
    GROUP BY ss.story_type, month
    ORDER BY month DESC
  `).all(groupId) as any[]

  // 4. Individual stories with hours + month bucket for grouping
  const unplannedStories = db.prepare(`
    SELECT ss.id, ss.name, ss.story_type as storyType, ss.estimate,
           ss.workflow_state_name as state, ss.workflow_state_type as stateType,
           ss.completed, ss.app_url as appUrl, ss.completed_at as completedAt,
           COALESCE(SUM(te.hours), 0) as totalHours,
           COALESCE(
             strftime('%Y-%m', ss.completed_at),
             strftime('%Y-%m', MAX(te.date)),
             NULL
           ) as storyMonth
    FROM shortcut_stories ss
    LEFT JOIN time_entries te ON te.story_id = ss.id
    WHERE ss.group_id = ? AND ss.epic_id IS NULL
    GROUP BY ss.id
    ORDER BY ss.story_type, storyMonth DESC, totalHours DESC
  `).all(groupId) as any[]

  const unplanned = {
    byType: unplannedByType,
    monthlyHours: unplannedMonthly,
    stories: unplannedStories.map((s: any) => ({
      ...s,
      completed: !!s.completed,
      estimate: s.estimate ?? null,
      completedAt: s.completedAt ?? null,
      storyMonth: s.storyMonth ?? null,
    })),
  }

  // Developer summary for the team (LEFT JOIN to capture all hours)
  const developers = db.prepare(`
    SELECT te.developer_name as name, SUM(te.hours) as hours
    FROM time_entries te
    LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.group_id = ?
    GROUP BY te.developer_name
    ORDER BY hours DESC
  `).all(groupId) as any[]

  // Weekly velocity — Shortcut search API bucketed by completed_at week (deduplicated via getOrFetch)
  const velocityCacheKey = `velocity:${groupId}`

  const weeklyPoints = await apiCache.getOrFetch<{ week: string; points: number; stories: any[] }[]>(
    velocityCacheKey,
    async () => {
      // Determine date range from time_entries for this team
      const dateRange = db.prepare(`
        SELECT MIN(te.date) as earliest, MAX(te.date) as latest
        FROM time_entries te
        JOIN shortcut_stories ss ON ss.id = te.story_id
        WHERE ss.group_id = ?
      `).get(groupId) as { earliest: string | null; latest: string | null }

      const velocityTokenRow = db.prepare("SELECT value FROM settings WHERE key = 'apiToken'").get() as { value: string } | undefined
      if (velocityTokenRow?.value && dateRange.earliest) {
        try {
          const { ShortcutApi } = await import('../services/shortcutApi.js')
          const api = new ShortcutApi(velocityTokenRow.value)
          const stories = await api.searchStories(
            `is:completed team:"${group.name}" completed:${dateRange.earliest}..${dateRange.latest}`
          )

          // Helper: compute Monday of the week for a given date
          function getWeekMonday(dateStr: string): string {
            const d = new Date(dateStr)
            const day = d.getUTCDay()
            const diff = day === 0 ? -6 : 1 - day
            d.setUTCDate(d.getUTCDate() + diff)
            return d.toISOString().split('T')[0]
          }

          // Batch-query hours from local time_entries
          const storyIds = stories.map(s => s.id)
          const hoursMap = new Map<number, number>()
          if (storyIds.length > 0) {
            for (let i = 0; i < storyIds.length; i += 500) {
              const batch = storyIds.slice(i, i + 500)
              const placeholders = batch.map(() => '?').join(',')
              const rows = db.prepare(
                `SELECT story_id, SUM(hours) as hours FROM time_entries WHERE story_id IN (${placeholders}) GROUP BY story_id`
              ).all(...batch) as { story_id: number; hours: number }[]
              for (const r of rows) {
                hoursMap.set(r.story_id, r.hours)
              }
            }
          }

          // Bucket stories by completed_at week — search API with completed: filter always has dates
          const weekMap = new Map<string, { week: string; points: number; stories: any[] }>()
          for (const s of stories) {
            const completedAt = s.completed_at_override || s.completed_at
            if (!completedAt) continue
            const weekKey = getWeekMonday(completedAt)
            if (!weekMap.has(weekKey)) {
              weekMap.set(weekKey, { week: weekKey, points: 0, stories: [] })
            }
            const entry = weekMap.get(weekKey)!
            const pts = s.estimate || 0
            entry.points += pts
            entry.stories.push({
              storyId: s.id,
              name: s.name,
              storyType: s.story_type,
              points: pts,
              appUrl: s.app_url,
              hours: hoursMap.get(s.id) || 0,
              completedAt,
            })
          }

          return [...weekMap.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([, v]) => v)
        } catch (err: any) {
          console.warn('Failed to fetch velocity from Shortcut API, falling back to DB:', err.message)
        }
      }

      // DB fallback if API was unavailable or failed
      const weeklyStoryRows = db.prepare(`
        SELECT date(ss.completed_at, 'weekday 0', '-6 days') as week_key,
               ss.id as storyId,
               ss.name,
               ss.story_type as storyType,
               COALESCE(ss.estimate, 0) as points,
               ss.app_url as appUrl,
               ss.completed_at as completedAt,
               COALESCE(te.hours, 0) as hours
        FROM shortcut_stories ss
        LEFT JOIN (
          SELECT story_id, SUM(hours) as hours
          FROM time_entries
          GROUP BY story_id
        ) te ON te.story_id = ss.id
        WHERE ss.group_id = ? AND ss.completed = 1 AND ss.completed_at IS NOT NULL
        ORDER BY week_key, hours DESC
      `).all(groupId) as any[]

      const weekMap = new Map<string, { week: string; points: number; stories: any[] }>()
      for (const row of weeklyStoryRows) {
        if (!weekMap.has(row.week_key)) {
          weekMap.set(row.week_key, { week: row.week_key, points: 0, stories: [] })
        }
        const entry = weekMap.get(row.week_key)!
        entry.points += row.points
        entry.stories.push({
          storyId: row.storyId,
          name: row.name,
          storyType: row.storyType,
          points: row.points,
          appUrl: row.appUrl,
          hours: row.hours,
          completedAt: row.completedAt,
        })
      }

      return [...weekMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, v]) => v)
    }
  )

  res.json({
    groupId: group.id,
    name: group.name,
    totalHours: totalRow.total,
    developerCount: devRow.count,
    epics: epicSummaries,
    developers,
    weeklyPoints,
    unplanned,
  })
})

// GET /api/reports/epic/:epicId
router.get('/epic/:epicId', (req, res) => {
  const epicId = parseInt(req.params.epicId, 10)

  const epic = db.prepare('SELECT * FROM shortcut_epics WHERE id = ?').get(epicId) as any
  if (!epic) {
    res.status(404).json({ error: 'Epic not found' })
    return
  }

  const estimate = db.prepare('SELECT estimated_hours FROM epic_estimates WHERE epic_id = ?').get(epicId) as any

  // Total hours (keep INNER JOIN — scoped to this epic's stories)
  const totalRow = db.prepare(`
    SELECT COALESCE(SUM(te.hours), 0) as total
    FROM time_entries te
    JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.epic_id = ?
  `).get(epicId) as any

  // Total points
  const pointsRow = db.prepare(`
    SELECT COALESCE(SUM(estimate), 0) as total FROM shortcut_stories WHERE epic_id = ?
  `).get(epicId) as any

  // Story counts
  const storyCounts = db.prepare(`
    SELECT COUNT(*) as total, SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END) as completed
    FROM shortcut_stories WHERE epic_id = ?
  `).get(epicId) as any

  // Stories with hours breakdown
  const stories = db.prepare(`
    SELECT id, name, workflow_state_name, workflow_state_type, estimate, story_type, app_url, completed
    FROM shortcut_stories WHERE epic_id = ?
    ORDER BY id
  `).all(epicId) as any[]

  const storyReports = stories.map((s: any) => {
    const storyHours = db.prepare('SELECT COALESCE(SUM(hours), 0) as total FROM time_entries WHERE story_id = ?').get(s.id) as any
    const devHours = db.prepare(`
      SELECT developer_name as name, SUM(hours) as hours
      FROM time_entries WHERE story_id = ?
      GROUP BY developer_name ORDER BY hours DESC
    `).all(s.id) as any[]

    return {
      storyId: s.id,
      name: s.name,
      state: s.workflow_state_name || 'Unknown',
      stateType: s.workflow_state_type || 'unstarted',
      points: s.estimate,
      totalHours: storyHours.total,
      storyType: s.story_type || 'feature',
      appUrl: s.app_url,
      developerHours: devHours,
    }
  })

  // Developer breakdown for the epic
  const developerBreakdown = db.prepare(`
    SELECT te.developer_name as name, SUM(te.hours) as hours
    FROM time_entries te
    JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.epic_id = ?
    GROUP BY te.developer_name
    ORDER BY hours DESC
  `).all(epicId) as any[]

  // Weekly hours for the epic
  const weeklyHours = db.prepare(`
    SELECT date(te.date, 'weekday 0', '-6 days') as week,
           SUM(te.hours) as hours
    FROM time_entries te
    JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE ss.epic_id = ?
    GROUP BY week
    ORDER BY week
  `).all(epicId) as any[]

  const totalPoints = pointsRow.total
  const totalHours = totalRow.total

  res.json({
    epicId: epic.id,
    name: epic.name,
    state: epic.state,
    completed: !!epic.completed,
    deadline: epic.deadline,
    appUrl: epic.app_url,
    totalHours,
    estimatedHours: estimate?.estimated_hours ?? null,
    totalPoints,
    hoursPerPoint: totalPoints > 0 ? Math.round((totalHours / totalPoints) * 100) / 100 : null,
    storyCount: storyCounts.total,
    completedStoryCount: storyCounts.completed,
    stories: storyReports,
    developerBreakdown,
    weeklyHours: weeklyHours.map((w: any) => ({ week: w.week, hours: w.hours })),
  })
})

// GET /api/reports/developer/:name
router.get('/developer/:name', (req, res) => {
  const devName = decodeURIComponent(req.params.name)
  const weekStart = getCurrentWeekStart()
  const monthStart = getCurrentMonthStart()

  // Total hours (directly from time_entries — never loses data)
  const totalRow = db.prepare('SELECT COALESCE(SUM(hours), 0) as total FROM time_entries WHERE developer_name = ?').get(devName) as any
  const weekRow = db.prepare('SELECT COALESCE(SUM(hours), 0) as total FROM time_entries WHERE developer_name = ? AND date >= ?').get(devName, weekStart) as any
  const monthRow = db.prepare('SELECT COALESCE(SUM(hours), 0) as total FROM time_entries WHERE developer_name = ? AND date >= ?').get(devName, monthStart) as any

  // Hours by team (LEFT JOIN to capture hours for unsynced/null stories)
  const hoursByTeam = db.prepare(`
    SELECT sg.name as teamName, SUM(te.hours) as hours
    FROM time_entries te
    LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
    LEFT JOIN shortcut_groups sg ON sg.id = ss.group_id
    WHERE te.developer_name = ?
    GROUP BY sg.id
    ORDER BY hours DESC
  `).all(devName) as any[]

  // Epic breakdown (LEFT JOIN to capture hours for unsynced/null stories)
  const epicBreakdown = db.prepare(`
    SELECT se.name as epicName,
           sg.name as teamName,
           SUM(te.hours) as hours,
           COUNT(DISTINCT te.story_id) as storiesTouched,
           MIN(te.date) as startDate,
           MAX(te.date) as endDate
    FROM time_entries te
    LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
    LEFT JOIN shortcut_epics se ON se.id = ss.epic_id
    LEFT JOIN shortcut_groups sg ON sg.id = ss.group_id
    WHERE te.developer_name = ?
    GROUP BY ss.epic_id
    ORDER BY hours DESC
  `).all(devName) as any[]

  // Weekly hours (directly from time_entries — no joins needed)
  const weeklyHours = db.prepare(`
    SELECT date(date, 'weekday 0', '-6 days') as week,
           SUM(hours) as hours
    FROM time_entries
    WHERE developer_name = ?
    GROUP BY week
    ORDER BY week
  `).all(devName) as any[]

  // Story-level details (LEFT JOIN to show all entries even with unsynced stories)
  const storyDetails = db.prepare(`
    SELECT te.date, te.story_id as storyId, ss.name as storyName,
           se.name as epicName, sg.name as teamName,
           te.hours, te.description
    FROM time_entries te
    LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
    LEFT JOIN shortcut_epics se ON se.id = ss.epic_id
    LEFT JOIN shortcut_groups sg ON sg.id = ss.group_id
    WHERE te.developer_name = ?
    ORDER BY te.date DESC, te.story_id
  `).all(devName) as any[]

  res.json({
    name: devName,
    totalHours: totalRow.total,
    hoursThisWeek: weekRow.total,
    hoursThisMonth: monthRow.total,
    hoursByTeam,
    epicBreakdown: epicBreakdown.map((e: any) => ({
      epicName: e.epicName || 'No Epic',
      teamName: e.teamName || 'No Team',
      hours: e.hours,
      storiesTouched: e.storiesTouched,
      dateRange: { start: e.startDate, end: e.endDate },
    })),
    weeklyHours: weeklyHours.map((w: any) => ({ week: w.week, hours: w.hours })),
    storyDetails,
  })
})

// GET /api/reports/monthly?month=YYYY-MM
router.get('/monthly', async (req, res) => {
  let month = req.query.month as string
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    const now = new Date()
    month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  }

  const startDate = `${month}-01`
  const [year, mon] = month.split('-').map(Number)
  const lastDay = new Date(year, mon, 0).getDate()
  const endDate = `${month}-${String(lastDay).padStart(2, '0')}`

  // KPI: total hours
  const totalHoursRow = db.prepare(
    `SELECT COALESCE(SUM(hours), 0) as total FROM time_entries WHERE date >= ? AND date <= ?`
  ).get(startDate, endDate) as any
  const totalHours = totalHoursRow.total

  // KPI: total points completed + developer points attribution — cached Shortcut API query
  let totalPointsCompleted = 0
  // Developer points: { [dev]: { [week]: points } }
  let developerWeeklyPoints: { week: string; developers: { name: string; points: number }[] }[] = []

  // Past months won't change — cache longer
  const nowDate = new Date()
  const isCurrentMonth = month === `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`
  const monthlyTtl = isCurrentMonth ? 5 * 60 * 1000 : 30 * 60 * 1000

  const monthlyCacheKey = `monthly-data:${month}`
  const monthlyData = await apiCache.getOrFetch(
    monthlyCacheKey,
    async (): Promise<{ totalPointsCompleted: number; developerWeeklyPoints: typeof developerWeeklyPoints }> => {
      const tokenRow = db.prepare("SELECT value FROM settings WHERE key = 'apiToken'").get() as { value: string } | undefined
      if (tokenRow?.value) {
        try {
          const { ShortcutApi } = await import('../services/shortcutApi.js')
          const api = new ShortcutApi(tokenRow.value)
          const stories = await api.searchStories(`completed:${startDate}..${endDate}`)
          const points = stories.reduce((sum, s) => sum + (s.estimate || 0), 0)

          // Attribute each story's points to the developer who logged the most hours
          const storyIds = stories.map(s => s.id)
          const topDevMap = new Map<number, string>()
          if (storyIds.length > 0) {
            for (let i = 0; i < storyIds.length; i += 500) {
              const batch = storyIds.slice(i, i + 500)
              const placeholders = batch.map(() => '?').join(',')
              const rows = db.prepare(`
                SELECT story_id, developer_name, SUM(hours) as hours
                FROM time_entries
                WHERE story_id IN (${placeholders})
                GROUP BY story_id, developer_name
                ORDER BY story_id, hours DESC
              `).all(...batch) as { story_id: number; developer_name: string; hours: number }[]
              const seen = new Set<number>()
              for (const r of rows) {
                if (!seen.has(r.story_id)) {
                  topDevMap.set(r.story_id, r.developer_name)
                  seen.add(r.story_id)
                }
              }
            }
          }

          // Helper: compute Monday of the week
          function getWeekMonday(dateStr: string): string {
            const d = new Date(dateStr)
            const day = d.getUTCDay()
            const diff = day === 0 ? -6 : 1 - day
            d.setUTCDate(d.getUTCDate() + diff)
            return d.toISOString().split('T')[0]
          }

          // Bucket points by week and developer
          const devWeekPointsMap = new Map<string, Map<string, number>>()
          for (const s of stories) {
            const pts = s.estimate || 0
            if (pts === 0) continue
            const completedAt = s.completed_at_override || s.completed_at
            if (!completedAt) continue
            const weekKey = getWeekMonday(completedAt)
            const dev = topDevMap.get(s.id) || 'Unattributed'

            if (!devWeekPointsMap.has(weekKey)) {
              devWeekPointsMap.set(weekKey, new Map())
            }
            const devMap = devWeekPointsMap.get(weekKey)!
            devMap.set(dev, (devMap.get(dev) || 0) + pts)
          }

          const devWeeklyPts = [...devWeekPointsMap.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([week, devMap]) => ({
              week,
              developers: [...devMap.entries()]
                .map(([name, pts]) => ({ name, points: pts }))
                .sort((a, b) => a.name.localeCompare(b.name)),
            }))

          return { totalPointsCompleted: points, developerWeeklyPoints: devWeeklyPts }
        } catch (err: any) {
          console.warn('Failed to fetch points from Shortcut API, falling back to DB:', err.message)
        }
      }

      // DB fallback
      const pointsRow = db.prepare(`
        SELECT COALESCE(SUM(ss.estimate), 0) as total
        FROM shortcut_stories ss
        WHERE ss.completed = 1
          AND ss.completed_at IS NOT NULL
          AND date(ss.completed_at) >= ? AND date(ss.completed_at) <= ?
      `).get(startDate, endDate) as any
      return { totalPointsCompleted: pointsRow.total, developerWeeklyPoints: [] }
    },
    monthlyTtl
  )
  totalPointsCompleted = monthlyData.totalPointsCompleted
  developerWeeklyPoints = monthlyData.developerWeeklyPoints

  // KPI: unplanned hours (stories with no epic, or no story at all)
  const unplannedRow = db.prepare(`
    SELECT COALESCE(SUM(te.hours), 0) as total
    FROM time_entries te
    LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
    WHERE te.date >= ? AND te.date <= ?
      AND (ss.epic_id IS NULL OR te.story_id IS NULL)
  `).get(startDate, endDate) as any
  const totalUnplannedHours = unplannedRow.total
  const unplannedPercent = totalHours > 0
    ? Math.round((totalUnplannedHours / totalHours) * 10000) / 100
    : 0

  // Team hours (for column chart)
  const teamHoursRows = db.prepare(`
    SELECT sg.name as teamName, sg.id as teamId,
           COALESCE(SUM(te.hours), 0) as hours
    FROM time_entries te
    LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
    LEFT JOIN shortcut_groups sg ON sg.id = ss.group_id
    WHERE te.date >= ? AND te.date <= ?
    GROUP BY sg.id
    ORDER BY hours DESC
  `).all(startDate, endDate) as any[]
  const teamHours = teamHoursRows.map((r: any) => ({
    teamName: r.teamName || 'Uncategorized',
    teamId: r.teamId || '',
    hours: r.hours,
  }))

  // Developer weekly utilization (heatmap)
  const devWeeklyRows = db.prepare(`
    SELECT date(date, 'weekday 0', '-6 days') as week,
           developer_name,
           SUM(hours) as hours
    FROM time_entries
    WHERE date >= ? AND date <= ?
    GROUP BY week, developer_name
    ORDER BY week, developer_name
  `).all(startDate, endDate) as any[]

  const devWeekMap = new Map<string, { week: string; developers: { name: string; hours: number }[] }>()
  for (const row of devWeeklyRows) {
    const key = row.week
    if (!devWeekMap.has(key)) {
      devWeekMap.set(key, { week: key, developers: [] })
    }
    devWeekMap.get(key)!.developers.push({ name: row.developer_name, hours: row.hours })
  }

  // Estimate vs Actual: epics with hours in this month
  const epicEstimateRows = db.prepare(`
    SELECT se.id as epicId, se.name as epicName, sg.name as teamName, se.state,
           ee.estimated_hours as estimatedHours,
           COALESCE(SUM(te.hours), 0) as actualHours,
           COALESCE(SUM(CASE WHEN te.date >= ? AND te.date <= ? THEN te.hours ELSE 0 END), 0) as monthlyHours
    FROM shortcut_epics se
    JOIN shortcut_stories ss ON ss.epic_id = se.id
    LEFT JOIN time_entries te ON te.story_id = ss.id
    LEFT JOIN shortcut_groups sg ON sg.id = se.group_id
    LEFT JOIN epic_estimates ee ON ee.epic_id = se.id
    WHERE se.id IN (
      SELECT DISTINCT ss2.epic_id FROM time_entries te2
      JOIN shortcut_stories ss2 ON ss2.id = te2.story_id
      WHERE te2.date >= ? AND te2.date <= ? AND ss2.epic_id IS NOT NULL
    )
    GROUP BY se.id
    ORDER BY monthlyHours DESC
  `).all(startDate, endDate, startDate, endDate) as any[]
  const epicEstimates = epicEstimateRows.map((r: any) => ({
    epicId: r.epicId,
    epicName: r.epicName,
    teamName: r.teamName || null,
    estimatedHours: r.estimatedHours ?? null,
    actualHours: r.actualHours,
    monthlyHours: r.monthlyHours,
    state: r.state,
  }))

  // Unplanned work by team
  const unplannedByTeamRows = db.prepare(`
    SELECT sg.name as teamName, sg.id as teamId,
           COALESCE(SUM(te.hours), 0) as hours,
           COUNT(DISTINCT te.story_id) as storyCount,
           COALESCE(SUM(CASE WHEN ss.story_type = 'bug' THEN te.hours ELSE 0 END), 0) as bugHours,
           COALESCE(SUM(CASE WHEN ss.story_type = 'feature' THEN te.hours ELSE 0 END), 0) as featureHours,
           COALESCE(SUM(CASE WHEN ss.story_type = 'chore' THEN te.hours ELSE 0 END), 0) as choreHours
    FROM time_entries te
    LEFT JOIN shortcut_stories ss ON ss.id = te.story_id
    LEFT JOIN shortcut_groups sg ON sg.id = ss.group_id
    WHERE te.date >= ? AND te.date <= ?
      AND (ss.epic_id IS NULL OR te.story_id IS NULL)
    GROUP BY sg.id
    ORDER BY hours DESC
  `).all(startDate, endDate) as any[]
  const unplannedByTeam = unplannedByTeamRows.map((r: any) => ({
    teamName: r.teamName || 'Uncategorized',
    teamId: r.teamId || '',
    hours: r.hours,
    storyCount: r.storyCount,
    bugHours: r.bugHours,
    featureHours: r.featureHours,
    choreHours: r.choreHours,
  }))

  res.json({
    month,
    totalHours,
    totalPointsCompleted,
    totalUnplannedHours,
    unplannedPercent,
    teamHours,
    developerWeekly: Array.from(devWeekMap.values()),
    developerWeeklyPoints,
    epicEstimates,
    unplannedByTeam,
  })
})

// GET /api/reports/story/:storyId/timeline
router.get('/story/:storyId/timeline', async (req, res) => {
  const storyId = parseInt(req.params.storyId, 10)

  // Time entries from DB
  const timeEntries = db.prepare(`
    SELECT date, hours, description, developer_name as developerName
    FROM time_entries
    WHERE story_id = ?
    ORDER BY date DESC
  `).all(storyId) as { date: string; hours: number; description: string | null; developerName: string }[]

  // Attempt Shortcut API calls for comments + history (deduplicated via getOrFetch)
  let comments: any[] = []
  let history: any[] = []
  let shortcutError: string | null = null

  const timelineCacheKey = `timeline:${storyId}`
  try {
    const timeline = await apiCache.getOrFetch(
      timelineCacheKey,
      async () => {
        const tokenRow = db.prepare("SELECT value FROM settings WHERE key = 'apiToken'").get() as { value: string } | undefined
        if (!tokenRow?.value) return { comments: [] as any[], history: [] as any[] }
        const { ShortcutApi } = await import('../services/shortcutApi.js')
        const api = new ShortcutApi(tokenRow.value)
        const [rawComments, rawHistory] = await Promise.all([
          api.getStoryComments(storyId),
          api.getStoryHistory(storyId),
        ])
        return { comments: rawComments, history: rawHistory }
      }
    )
    comments = timeline.comments
    history = timeline.history
  } catch (err: any) {
    shortcutError = err.message || 'Failed to fetch Shortcut data'
  }

  // Resolve member IDs to names via cached shortcut_members table
  const memberIds = new Set<string>()
  comments.forEach((c: any) => { if (c.author_id) memberIds.add(c.author_id) })
  history.forEach((h: any) => { if (h.member_id) memberIds.add(h.member_id) })

  const memberMap = new Map<string, string>()
  if (memberIds.size > 0) {
    const placeholders = [...memberIds].map(() => '?').join(',')
    const members = db.prepare(
      `SELECT id, name FROM shortcut_members WHERE id IN (${placeholders})`
    ).all(...memberIds) as { id: string; name: string }[]
    members.forEach(m => memberMap.set(m.id, m.name))
  }

  // Build workflow state lookup for resolving state IDs to names
  const workflowStateMap = new Map<number, string>()
  const wfRows = db.prepare(
    `SELECT DISTINCT workflow_state_id as id, workflow_state_name as name FROM shortcut_stories WHERE workflow_state_name IS NOT NULL`
  ).all() as { id: number; name: string }[]
  wfRows.forEach(r => workflowStateMap.set(r.id, r.name))

  // Build unified timeline
  const timeline: any[] = []

  for (const entry of timeEntries) {
    timeline.push({
      type: 'time_entry',
      date: entry.date,
      developerName: entry.developerName,
      hours: entry.hours,
      description: entry.description,
    })
  }

  for (const c of comments) {
    timeline.push({
      type: 'comment',
      date: c.created_at?.split('T')[0] || '',
      timestamp: c.created_at,
      author: memberMap.get(c.author_id) || c.author_id,
      text: c.text,
    })
  }

  for (const h of history) {
    const author = memberMap.get(h.member_id) || h.member_id || 'System'
    const date = h.changed_at?.split('T')[0] || ''

    // Each history entry has an actions[] array and references[] at top level
    let hasStatusChange = false
    if (Array.isArray(h.actions)) {
      for (const action of h.actions) {
        // changes is an object (not array) with field names as keys
        if (action.changes && action.changes.workflow_state_id) {
          const oldId = action.changes.workflow_state_id.old
          const newId = action.changes.workflow_state_id.new
          // Resolve names from references first, then local DB
          let fromState = String(oldId)
          let toState = String(newId)
          if (Array.isArray(h.references)) {
            for (const ref of h.references) {
              if (ref.entity_type === 'workflow-state') {
                if (ref.id === oldId && ref.name) fromState = ref.name
                if (ref.id === newId && ref.name) toState = ref.name
              }
            }
          }
          if (fromState === String(oldId)) fromState = workflowStateMap.get(oldId) || fromState
          if (toState === String(newId)) toState = workflowStateMap.get(newId) || toState
          timeline.push({
            type: 'status_change',
            date,
            timestamp: h.changed_at,
            author,
            fromState,
            toState,
          })
          hasStatusChange = true
        }
      }
    }

    // Only add as generic activity if it wasn't a status change
    if (!hasStatusChange) {
      const actionName = Array.isArray(h.actions) && h.actions.length > 0
        ? h.actions.map((a: any) => a.name || a.action).filter(Boolean).join(', ')
        : 'updated'
      timeline.push({
        type: 'activity',
        date,
        timestamp: h.changed_at,
        author,
        action: actionName,
      })
    }
  }

  // Sort by date descending, then by timestamp for same-day items
  timeline.sort((a, b) => {
    const dateCompare = b.date.localeCompare(a.date)
    if (dateCompare !== 0) return dateCompare
    const aTime = a.timestamp || `${a.date}T23:59:59`
    const bTime = b.timestamp || `${b.date}T23:59:59`
    return bTime.localeCompare(aTime)
  })

  res.json({ storyId, timeEntries, timeline, shortcutError })
})

// GET /api/reports/epic/:epicId/rejects
// GET /api/reports/epic/:epicId/rejects — pure DB query, data populated by sync
router.get('/epic/:epicId/rejects', (req, res) => {
  const epicId = parseInt(req.params.epicId, 10)

  const epic = db.prepare('SELECT id FROM shortcut_epics WHERE id = ?').get(epicId) as any
  if (!epic) {
    res.status(404).json({ error: 'Epic not found' })
    return
  }

  const stories = db.prepare(`
    SELECT ss.id, ss.name, COALESCE(qr.reject_count, 0) as reject_count
    FROM shortcut_stories ss
    LEFT JOIN qa_rejects qr ON qr.story_id = ss.id
    WHERE ss.epic_id = ?
  `).all(epicId) as { id: number; name: string; reject_count: number }[]

  const storyRejects = stories
    .filter(s => s.reject_count > 0)
    .map(s => ({ storyId: s.id, name: s.name, rejects: s.reject_count }))
    .sort((a, b) => b.rejects - a.rejects)

  const totalRejects = storyRejects.reduce((sum, s) => sum + s.rejects, 0)

  res.json({ epicId, totalRejects, storyRejects, error: null })
})

// GET /api/reports/team/:groupId/rejects — pure DB query, data populated by sync
router.get('/team/:groupId/rejects', (req, res) => {
  const { groupId } = req.params

  const group = db.prepare('SELECT id FROM shortcut_groups WHERE id = ?').get(groupId) as any
  if (!group) {
    res.status(404).json({ error: 'Team not found' })
    return
  }

  // All stories for this team with their cached reject data
  const stories = db.prepare(`
    SELECT ss.id, ss.epic_id, COALESCE(qr.reject_count, 0) as reject_count
    FROM shortcut_stories ss
    LEFT JOIN qa_rejects qr ON qr.story_id = ss.id
    WHERE ss.group_id = ?
  `).all(groupId) as { id: number; epic_id: number | null; reject_count: number }[]

  if (stories.length === 0) {
    res.json({
      groupId, totalRejects: 0, thisMonthRejects: 0, unplannedRejects: 0,
      epicRejects: [], thisMonthEpicRejects: [], thisMonthUnplannedRejects: 0,
      error: null, dataComplete: true, scannedPercent: 100,
    })
    return
  }

  // Aggregate by epic
  const epicRejectCounts = new Map<number, number>()
  const epicIdSet = new Set<number>()
  let unplannedRejects = 0
  let totalRejects = 0
  for (const s of stories) {
    if (s.reject_count > 0) {
      totalRejects += s.reject_count
      if (s.epic_id) {
        epicIdSet.add(s.epic_id)
        epicRejectCounts.set(s.epic_id, (epicRejectCounts.get(s.epic_id) || 0) + s.reject_count)
      } else {
        unplannedRejects += s.reject_count
      }
    }
  }

  // Epic names
  const epicNameMap = new Map<number, string>()
  const epicIds = [...epicIdSet]
  if (epicIds.length > 0) {
    const ph = epicIds.map(() => '?').join(',')
    const rows = db.prepare(`SELECT id, name FROM shortcut_epics WHERE id IN (${ph})`).all(...epicIds) as { id: number; name: string }[]
    rows.forEach(r => epicNameMap.set(r.id, r.name))
  }

  const epicRejects = epicIds
    .map(id => ({ epicId: id, name: epicNameMap.get(id) || `Epic #${id}`, rejects: epicRejectCounts.get(id)! }))
    .sort((a, b) => b.rejects - a.rejects)

  // This month's rejects from qa_reject_events
  const rejectMonthStart = getCurrentMonthStart()
  const thisMonthRejectsRow = db.prepare(`
    SELECT COUNT(*) as rejects FROM qa_reject_events qre
    JOIN shortcut_stories ss ON ss.id = qre.story_id
    WHERE ss.group_id = ? AND date(qre.rejected_at) >= ?
  `).get(groupId, rejectMonthStart) as { rejects: number }

  // This month's rejects broken down by epic
  const thisMonthByEpic = db.prepare(`
    SELECT ss.epic_id, se.name as epicName, COUNT(*) as rejects
    FROM qa_reject_events qre
    JOIN shortcut_stories ss ON ss.id = qre.story_id
    LEFT JOIN shortcut_epics se ON se.id = ss.epic_id
    WHERE ss.group_id = ? AND date(qre.rejected_at) >= ?
    GROUP BY ss.epic_id
    ORDER BY rejects DESC
  `).all(groupId, rejectMonthStart) as { epic_id: number | null; epicName: string | null; rejects: number }[]

  const thisMonthEpicRejects = thisMonthByEpic
    .filter(r => r.epic_id !== null)
    .map(r => ({ epicId: r.epic_id!, name: r.epicName || `Epic #${r.epic_id}`, rejects: r.rejects }))
  const thisMonthUnplannedRejects = thisMonthByEpic
    .filter(r => r.epic_id === null)
    .reduce((sum, r) => sum + r.rejects, 0)

  // Staleness: how many stories have been scanned?
  const scannedCount = db.prepare(`
    SELECT COUNT(*) as cnt FROM qa_rejects WHERE story_id IN (
      SELECT id FROM shortcut_stories WHERE group_id = ?
    )
  `).get(groupId) as { cnt: number }
  const scannedPercent = stories.length > 0 ? Math.round((scannedCount.cnt / stories.length) * 100) : 100

  res.json({
    groupId,
    totalRejects,
    thisMonthRejects: thisMonthRejectsRow.rejects,
    unplannedRejects,
    epicRejects,
    thisMonthEpicRejects,
    thisMonthUnplannedRejects,
    error: null,
    dataComplete: scannedCount.cnt >= stories.length,
    scannedPercent,
  })
})

// GET /api/reports/team/:groupId/rejects/weekly
router.get('/team/:groupId/rejects/weekly', (req, res) => {
  const { groupId } = req.params

  const group = db.prepare('SELECT id FROM shortcut_groups WHERE id = ?').get(groupId) as any
  if (!group) {
    res.status(404).json({ error: 'Team not found' })
    return
  }

  // Last 12 weeks from today
  const now = new Date()
  const twelveWeeksAgo = new Date(now)
  twelveWeeksAgo.setDate(twelveWeeksAgo.getDate() - 84)
  const cutoff = twelveWeeksAgo.toISOString().split('T')[0]

  const rows = db.prepare(`
    SELECT date(qre.rejected_at, 'weekday 0', '-6 days') as week,
           COUNT(*) as rejects
    FROM qa_reject_events qre
    JOIN shortcut_stories ss ON ss.id = qre.story_id
    WHERE ss.group_id = ? AND date(qre.rejected_at) >= ?
    GROUP BY week
    ORDER BY week ASC
  `).all(groupId, cutoff) as { week: string; rejects: number }[]

  const weeklyMonthStart = getCurrentMonthStart()
  const thisMonthRow = db.prepare(`
    SELECT COUNT(*) as rejects FROM qa_reject_events qre
    JOIN shortcut_stories ss ON ss.id = qre.story_id
    WHERE ss.group_id = ? AND date(qre.rejected_at) >= ?
  `).get(groupId, weeklyMonthStart) as { rejects: number }

  res.json({
    groupId,
    weeklyRejects: rows,
    thisMonthRejects: thisMonthRow.rejects,
  })
})

export default router
