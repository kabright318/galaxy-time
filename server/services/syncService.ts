import db from '../db.js'
import { ShortcutApi } from './shortcutApi.js'
import { apiCache } from '../utils/cache.js'
import { detectRejects } from '../utils/rejectDetector.js'

interface SyncDetails {
  groupsSynced: number
  epicsSynced: number
  membersSynced: number
  storiesSynced: number
  rejectsSynced: number
  orphanStoriesResolved: number
  staleEpicsRemoved: number
  staleStoriesRemoved: number
  warnings: string[]
}

interface SyncState {
  status: 'idle' | 'syncing' | 'error'
  lastSynced: string | null
  error: string | null
  details: SyncDetails | null
}

const state: SyncState = {
  status: 'idle',
  lastSynced: null,
  error: null,
  details: null,
}

export function getSyncStatus(): SyncState {
  return { ...state, details: state.details ? { ...state.details } : null }
}

function getApi(): ShortcutApi {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'apiToken'").get() as { value: string } | undefined
  if (!row?.value) {
    throw new Error('No API token configured')
  }
  return new ShortcutApi(row.value)
}

// Build a workflow state lookup map: stateId -> { name, type }
async function buildWorkflowMap(api: ShortcutApi): Promise<Map<number, { name: string; type: string }>> {
  const workflows = await api.getWorkflows()
  const map = new Map<number, { name: string; type: string }>()
  for (const wf of workflows) {
    for (const s of wf.states) {
      map.set(s.id, { name: s.name, type: s.type })
    }
  }
  console.log(`Built workflow map with ${map.size} states from ${workflows.length} workflows`)
  return map
}

export async function syncAll(force = false): Promise<void> {
  if (state.status === 'syncing') return

  state.status = 'syncing'
  state.error = null
  state.details = {
    groupsSynced: 0,
    epicsSynced: 0,
    membersSynced: 0,
    storiesSynced: 0,
    rejectsSynced: 0,
    orphanStoriesResolved: 0,
    staleEpicsRemoved: 0,
    staleStoriesRemoved: 0,
    warnings: [],
  }

  try {
    const api = getApi()
    const now = new Date().toISOString()

    // 1. Sync groups
    const groups = await api.getGroups()
    const upsertGroup = db.prepare(`
      INSERT INTO shortcut_groups (id, name, member_ids, last_synced)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, member_ids=excluded.member_ids, last_synced=excluded.last_synced
    `)
    const groupTx = db.transaction(() => {
      for (const g of groups) {
        upsertGroup.run(g.id, g.name, JSON.stringify(g.member_ids), now)
      }
    })
    groupTx()
    state.details.groupsSynced = groups.length
    console.log(`Synced ${groups.length} groups`)

    // 2. Sync epics
    const epics = await api.getEpics()
    const upsertEpic = db.prepare(`
      INSERT INTO shortcut_epics (id, name, group_id, group_ids, state, epic_state_id, completed, deadline, app_url, last_synced)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name=excluded.name, group_id=excluded.group_id, group_ids=excluded.group_ids,
        state=excluded.state, epic_state_id=excluded.epic_state_id, completed=excluded.completed,
        deadline=excluded.deadline, app_url=excluded.app_url, last_synced=excluded.last_synced
    `)
    const epicTx = db.transaction(() => {
      for (const e of epics) {
        upsertEpic.run(e.id, e.name, e.group_id, JSON.stringify(e.group_ids), e.state, e.epic_state_id, e.completed ? 1 : 0, e.deadline, e.app_url, now)
      }
    })
    epicTx()
    state.details.epicsSynced = epics.length
    console.log(`Synced ${epics.length} epics`)

    // 3. Clean up stale epics (deleted in Shortcut)
    const apiEpicIds = epics.map(e => e.id)
    if (apiEpicIds.length > 0) {
      // Chunk to respect SQLite's bind parameter limit (999)
      const staleRemoved = deleteStaleRows('shortcut_epics', 'id', apiEpicIds)
      state.details.staleEpicsRemoved = staleRemoved
      if (staleRemoved > 0) {
        console.log(`Removed ${staleRemoved} stale epics`)
      }
    }

    // 4. Sync members
    const members = await api.getMembers()
    const upsertMember = db.prepare(`
      INSERT INTO shortcut_members (id, name, email, last_synced)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, email=excluded.email, last_synced=excluded.last_synced
    `)
    const memberTx = db.transaction(() => {
      for (const m of members) {
        upsertMember.run(m.id, m.profile.name, m.profile.email_address, now)
      }
    })
    memberTx()
    state.details.membersSynced = members.length
    console.log(`Synced ${members.length} members`)

    // 5. Build workflow map (used for story sync)
    const workflowMap = await buildWorkflowMap(api)

    // 6. Sync stories for tracked/active epics
    const { storiesSynced, staleRemoved } = await syncStoriesForTrackedEpics(api, workflowMap, now, force)
    state.details.storiesSynced = storiesSynced
    state.details.staleStoriesRemoved = staleRemoved

    // 7. Resolve orphan stories (referenced in time_entries but not in shortcut_stories)
    const orphansResolved = await syncOrphanStories(api, workflowMap, now)
    state.details.orphanStoriesResolved = orphansResolved

    // 8. Scan QA reject data for stories
    const rejectsSynced = await syncQaRejects(api, now)
    state.details.rejectsSynced = rejectsSynced

    state.status = 'idle'
    state.lastSynced = now

    // Selective cache invalidation — only clear data that may have changed
    apiCache.invalidateByPrefix('velocity:')   // team velocity may have changed
    apiCache.invalidateByPrefix('timeline:')   // story states may have changed
    // Only invalidate current month's points — past months are immutable
    const currentMonth = `${now.slice(0, 7)}` // "YYYY-MM" from ISO string
    apiCache.invalidateByPrefix(`monthly-data:${currentMonth}`)

    console.log('Sync complete:', JSON.stringify(state.details))
  } catch (err: any) {
    state.status = 'error'
    state.error = err.message
    if (state.details) {
      state.details.warnings.push(`Sync failed: ${err.message}`)
    }
    console.error('Sync failed:', err.message)
  }
}

async function syncStoriesForTrackedEpics(
  api: ShortcutApi,
  workflowMap: Map<number, { name: string; type: string }>,
  now: string,
  force = false
): Promise<{ storiesSynced: number; staleRemoved: number }> {
  // Find epic IDs that have time entries logged against their stories
  const trackedEpics = db.prepare(`
    SELECT DISTINCT se.id
    FROM shortcut_epics se
    JOIN shortcut_stories ss ON ss.epic_id = se.id
    JOIN time_entries te ON te.story_id = ss.id
  `).all() as { id: number }[]

  // Also include all non-completed epics so we have fresh story data
  const activeEpics = db.prepare(`
    SELECT id FROM shortcut_epics WHERE completed = 0
  `).all() as { id: number }[]

  const epicIds = new Set([
    ...trackedEpics.map(e => e.id),
    ...activeEpics.map(e => e.id),
  ])

  // Filter out epics that belong exclusively to hidden groups
  const hiddenGroupIds = new Set(
    (db.prepare('SELECT id FROM shortcut_groups WHERE hidden = 1').all() as { id: string }[]).map(g => g.id)
  )
  if (hiddenGroupIds.size > 0) {
    const epicIdArr = [...epicIds]
    if (epicIdArr.length > 0) {
      for (let i = 0; i < epicIdArr.length; i += 500) {
        const batch = epicIdArr.slice(i, i + 500)
        const placeholders = batch.map(() => '?').join(',')
        const rows = db.prepare(
          `SELECT id, group_id, group_ids FROM shortcut_epics WHERE id IN (${placeholders})`
        ).all(...batch) as { id: number; group_id: string | null; group_ids: string | null }[]
        for (const row of rows) {
          const groupList = [row.group_id, ...(JSON.parse(row.group_ids || '[]') as string[])].filter(Boolean) as string[]
          if (groupList.length > 0 && groupList.every(gid => hiddenGroupIds.has(gid))) {
            epicIds.delete(row.id)
          }
        }
      }
      console.log(`Filtered to ${epicIds.size} epics after excluding hidden teams`)
    }
  }

  if (epicIds.size === 0) {
    console.log('No epics to sync stories for')
    return { storiesSynced: 0, staleRemoved: 0 }
  }

  console.log(`Syncing stories for ${epicIds.size} epics...`)

  const upsertStory = db.prepare(`
    INSERT INTO shortcut_stories (id, name, epic_id, group_id, estimate, story_type, workflow_state_id, workflow_state_name, workflow_state_type, completed, completed_at, app_url, owner_ids, labels, last_synced)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name=excluded.name, epic_id=excluded.epic_id, group_id=excluded.group_id,
      estimate=excluded.estimate, story_type=excluded.story_type,
      workflow_state_id=excluded.workflow_state_id, workflow_state_name=excluded.workflow_state_name,
      workflow_state_type=excluded.workflow_state_type, completed=excluded.completed,
      completed_at=excluded.completed_at,
      app_url=excluded.app_url, owner_ids=excluded.owner_ids, labels=excluded.labels,
      last_synced=excluded.last_synced
  `)

  let totalStories = 0
  let totalStaleRemoved = 0

  let skippedEpics = 0

  for (const epicId of epicIds) {
    // Skip epics synced within the last 10 minutes (unless force=true)
    if (!force) {
      const epicRow = db.prepare(
        'SELECT last_synced FROM shortcut_epics WHERE id = ?'
      ).get(epicId) as { last_synced: string | null } | undefined
      if (epicRow?.last_synced) {
        const ageMinutes = (Date.now() - new Date(epicRow.last_synced).getTime()) / 60000
        if (ageMinutes < 10) {
          skippedEpics++
          continue
        }
      }
    }

    try {
      const stories = await api.getEpicStories(epicId)
      const storyIds = stories.map(s => s.id)

      const tx = db.transaction(() => {
        for (const s of stories) {
          const wfState = workflowMap.get(s.workflow_state_id)
          if (!wfState) {
            console.warn(`Workflow state ${s.workflow_state_id} not found for story ${s.id} — storing null`)
          }
          upsertStory.run(
            s.id, s.name, s.epic_id, s.group_id, s.estimate, s.story_type,
            s.workflow_state_id, wfState?.name ?? null, wfState?.type ?? null,
            s.completed ? 1 : 0, s.completed_at_override ?? s.completed_at ?? null, s.app_url,
            JSON.stringify(s.owner_ids), JSON.stringify(s.labels), now
          )
        }

        // Remove stories from DB for this epic that are no longer in the API response
        // (story was moved to another epic or deleted)
        // Only clean up if API returned data — empty response might be an error
        if (storyIds.length > 0) {
          const staleRemoved = deleteStaleStoriesForEpic(epicId, storyIds)
          totalStaleRemoved += staleRemoved
        }
      })
      tx()
      totalStories += stories.length
    } catch (err: any) {
      const warning = `Failed to sync stories for epic ${epicId}: ${err.message}`
      console.warn(warning)
      if (state.details) {
        state.details.warnings.push(warning)
      }
    }
  }

  if (skippedEpics > 0) {
    console.log(`Skipped ${skippedEpics} recently-synced epics`)
  }
  console.log(`Synced ${totalStories} stories across ${epicIds.size - skippedEpics} epics, removed ${totalStaleRemoved} stale stories`)
  return { storiesSynced: totalStories, staleRemoved: totalStaleRemoved }
}

// Fetch stories that are referenced in time_entries but don't exist in shortcut_stories
async function syncOrphanStories(
  api: ShortcutApi,
  workflowMap: Map<number, { name: string; type: string }>,
  now: string
): Promise<number> {
  const orphans = db.prepare(`
    SELECT DISTINCT te.story_id
    FROM time_entries te
    WHERE te.story_id IS NOT NULL
      AND te.story_id NOT IN (SELECT id FROM shortcut_stories)
  `).all() as { story_id: number }[]

  if (orphans.length === 0) return 0

  console.log(`Found ${orphans.length} orphan story IDs in time_entries, fetching from API...`)

  const upsertStory = db.prepare(`
    INSERT INTO shortcut_stories (id, name, epic_id, group_id, estimate, story_type, workflow_state_id, workflow_state_name, workflow_state_type, completed, completed_at, app_url, owner_ids, labels, last_synced)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name=excluded.name, epic_id=excluded.epic_id, group_id=excluded.group_id,
      estimate=excluded.estimate, story_type=excluded.story_type,
      workflow_state_id=excluded.workflow_state_id, workflow_state_name=excluded.workflow_state_name,
      workflow_state_type=excluded.workflow_state_type, completed=excluded.completed,
      completed_at=excluded.completed_at,
      app_url=excluded.app_url, owner_ids=excluded.owner_ids, labels=excluded.labels,
      last_synced=excluded.last_synced
  `)

  let resolved = 0
  // Fetch orphans in parallel batches of 10 (instead of sequentially)
  const BATCH_SIZE = 10
  for (let i = 0; i < orphans.length; i += BATCH_SIZE) {
    const batch = orphans.slice(i, i + BATCH_SIZE)
    const results = await Promise.all(
      batch.map(async ({ story_id }) => {
        try {
          return await api.getStory(story_id)
        } catch (err: any) {
          const warning = `Failed to fetch orphan story ${story_id}: ${err.message}`
          console.warn(warning)
          if (state.details) {
            state.details.warnings.push(warning)
          }
          return null
        }
      })
    )
    for (const s of results) {
      if (!s) continue
      const wfState = workflowMap.get(s.workflow_state_id)
      upsertStory.run(
        s.id, s.name, s.epic_id, s.group_id, s.estimate, s.story_type,
        s.workflow_state_id, wfState?.name ?? null, wfState?.type ?? null,
        s.completed ? 1 : 0, s.completed_at_override ?? s.completed_at ?? null, s.app_url,
        JSON.stringify(s.owner_ids), JSON.stringify(s.labels), now
      )
      resolved++
    }
  }

  console.log(`Resolved ${resolved}/${orphans.length} orphan stories`)
  return resolved
}

async function syncQaRejects(api: ShortcutApi, now: string): Promise<number> {
  const REJECT_CACHE_TTL_HOURS = 24
  const MAX_REJECTS_PER_SYNC = 150
  const BATCH_SIZE = 10

  const cacheThreshold = new Date(Date.now() - REJECT_CACHE_TTL_HOURS * 60 * 60 * 1000).toISOString()

  // 1. Never scanned (not in qa_rejects at all) — only visible teams
  const neverScanned = db.prepare(`
    SELECT ss.id FROM shortcut_stories ss
    LEFT JOIN qa_rejects qr ON qr.story_id = ss.id
    WHERE qr.story_id IS NULL
      AND ss.group_id IN (SELECT id FROM shortcut_groups WHERE hidden = 0)
  `).all() as { id: number }[]

  // 2. Active (not completed) stories with expired cache
  const expiredActive = db.prepare(`
    SELECT ss.id FROM shortcut_stories ss
    JOIN qa_rejects qr ON qr.story_id = ss.id
    WHERE ss.completed = 0 AND qr.last_fetched < ?
      AND ss.group_id IN (SELECT id FROM shortcut_groups WHERE hidden = 0)
  `).all(cacheThreshold) as { id: number }[]

  // 3. Stories with rejects but no events (backfill for temporal data)
  const needsBackfill = db.prepare(`
    SELECT qr.story_id as id FROM qa_rejects qr
    LEFT JOIN qa_reject_events qre ON qre.story_id = qr.story_id
    WHERE qr.reject_count > 0 AND qre.story_id IS NULL
    GROUP BY qr.story_id
  `).all() as { id: number }[]

  // Deduplicate and prioritize: backfill first, then never-scanned, then expired
  const seen = new Set<number>()
  const prioritized: number[] = []
  for (const list of [needsBackfill, neverScanned, expiredActive]) {
    for (const s of list) {
      if (!seen.has(s.id)) {
        seen.add(s.id)
        prioritized.push(s.id)
      }
    }
  }

  const toScan = prioritized.slice(0, MAX_REJECTS_PER_SYNC)

  if (toScan.length === 0) {
    console.log('QA rejects: all stories up to date')
    return 0
  }

  console.log(`QA rejects: scanning ${toScan.length} stories (${seen.size} total need scanning)...`)

  // Invalidate backfill stories so they get re-scanned with event recording
  const backfillSet = new Set(needsBackfill.map(s => s.id))
  const backfillInBatch = toScan.filter(id => backfillSet.has(id))
  if (backfillInBatch.length > 0) {
    const ph = backfillInBatch.map(() => '?').join(',')
    db.prepare(`DELETE FROM qa_rejects WHERE story_id IN (${ph})`).run(...backfillInBatch)
  }

  // Build workflow state lookup
  const workflowStateMap = new Map<number, string>()
  const wfRows = db.prepare(
    `SELECT DISTINCT workflow_state_id as id, workflow_state_name as name FROM shortcut_stories WHERE workflow_state_name IS NOT NULL`
  ).all() as { id: number; name: string }[]
  wfRows.forEach(r => workflowStateMap.set(r.id, r.name))

  const upsert = db.prepare(
    'INSERT INTO qa_rejects (story_id, reject_count, last_fetched) VALUES (?, ?, ?) ON CONFLICT(story_id) DO UPDATE SET reject_count = excluded.reject_count, last_fetched = excluded.last_fetched'
  )
  const insertEvent = db.prepare(
    'INSERT OR IGNORE INTO qa_reject_events (story_id, rejected_at, from_state, to_state) VALUES (?, ?, ?, ?)'
  )

  let synced = 0

  for (let i = 0; i < toScan.length; i += BATCH_SIZE) {
    const batch = toScan.slice(i, i + BATCH_SIZE)
    const results = await Promise.all(
      batch.map(async (storyId) => {
        try {
          const history = await api.getStoryHistoryLowPriority(storyId)
          return detectRejects(history, workflowStateMap, storyId)
        } catch {
          return { storyId, rejects: 0, rejectEvents: [] }
        }
      })
    )

    const tx = db.transaction(() => {
      for (const { storyId, rejects, rejectEvents } of results) {
        upsert.run(storyId, rejects, now)
        for (const evt of rejectEvents) {
          insertEvent.run(evt.storyId, evt.rejectedAt, evt.fromState, evt.toState)
        }
      }
    })
    tx()
    synced += results.length
  }

  console.log(`QA rejects: scanned ${synced} stories`)
  return synced
}

export async function syncEpicStories(epicId: number): Promise<void> {
  const api = getApi()
  const now = new Date().toISOString()
  const workflowMap = await buildWorkflowMap(api)

  const stories = await api.getEpicStories(epicId)
  const upsertStory = db.prepare(`
    INSERT INTO shortcut_stories (id, name, epic_id, group_id, estimate, story_type, workflow_state_id, workflow_state_name, workflow_state_type, completed, completed_at, app_url, owner_ids, labels, last_synced)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name=excluded.name, epic_id=excluded.epic_id, group_id=excluded.group_id,
      estimate=excluded.estimate, story_type=excluded.story_type,
      workflow_state_id=excluded.workflow_state_id, workflow_state_name=excluded.workflow_state_name,
      workflow_state_type=excluded.workflow_state_type, completed=excluded.completed,
      completed_at=excluded.completed_at,
      app_url=excluded.app_url, owner_ids=excluded.owner_ids, labels=excluded.labels,
      last_synced=excluded.last_synced
  `)

  const storyIds = stories.map(s => s.id)

  const tx = db.transaction(() => {
    for (const s of stories) {
      const wfState = workflowMap.get(s.workflow_state_id)
      upsertStory.run(
        s.id, s.name, s.epic_id, s.group_id, s.estimate, s.story_type,
        s.workflow_state_id, wfState?.name ?? null, wfState?.type ?? null,
        s.completed ? 1 : 0, s.completed_at_override ?? s.completed_at ?? null, s.app_url,
        JSON.stringify(s.owner_ids), JSON.stringify(s.labels), now
      )
    }

    // Clean up stale stories for this epic
    if (storyIds.length > 0) {
      deleteStaleStoriesForEpic(epicId, storyIds)
    }
  })
  tx()
}

// Helper: delete rows from a table where the id column is NOT in the given set
// Handles SQLite's 999 bind parameter limit by chunking
function deleteStaleRows(table: string, idColumn: string, keepIds: (number | string)[]): number {
  const CHUNK_SIZE = 900 // Leave room for other params
  let totalRemoved = 0

  if (keepIds.length <= CHUNK_SIZE) {
    const placeholders = keepIds.map(() => '?').join(',')
    const result = db.prepare(`DELETE FROM ${table} WHERE ${idColumn} NOT IN (${placeholders})`).run(...keepIds)
    return result.changes
  }

  // For large sets, use a temp table approach
  db.exec('CREATE TEMP TABLE IF NOT EXISTS _keep_ids (id TEXT)')
  db.exec('DELETE FROM _keep_ids')
  const insertKeep = db.prepare('INSERT INTO _keep_ids (id) VALUES (?)')
  const insertTx = db.transaction(() => {
    for (const id of keepIds) {
      insertKeep.run(String(id))
    }
  })
  insertTx()

  const result = db.prepare(`DELETE FROM ${table} WHERE CAST(${idColumn} AS TEXT) NOT IN (SELECT id FROM _keep_ids)`).run()
  totalRemoved = result.changes
  db.exec('DROP TABLE IF EXISTS _keep_ids')

  return totalRemoved
}

// Helper: delete stories for a specific epic that are NOT in the given ID set
function deleteStaleStoriesForEpic(epicId: number, keepStoryIds: number[]): number {
  if (keepStoryIds.length === 0) return 0

  const CHUNK_SIZE = 900
  if (keepStoryIds.length <= CHUNK_SIZE) {
    const placeholders = keepStoryIds.map(() => '?').join(',')
    const result = db.prepare(
      `DELETE FROM shortcut_stories WHERE epic_id = ? AND id NOT IN (${placeholders})`
    ).run(epicId, ...keepStoryIds)
    return result.changes
  }

  // For very large epics, use temp table approach
  db.exec('CREATE TEMP TABLE IF NOT EXISTS _keep_story_ids (id INTEGER)')
  db.exec('DELETE FROM _keep_story_ids')
  const insertKeep = db.prepare('INSERT INTO _keep_story_ids (id) VALUES (?)')
  const insertTx = db.transaction(() => {
    for (const id of keepStoryIds) {
      insertKeep.run(id)
    }
  })
  insertTx()

  const result = db.prepare(
    'DELETE FROM shortcut_stories WHERE epic_id = ? AND id NOT IN (SELECT id FROM _keep_story_ids)'
  ).run(epicId)
  db.exec('DROP TABLE IF EXISTS _keep_story_ids')

  return result.changes
}
