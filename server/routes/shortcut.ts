import { Router } from 'express'
import db from '../db.js'
import { syncAll, getSyncStatus } from '../services/syncService.js'
import { apiCache } from '../utils/cache.js'

const router = Router()

// POST /api/shortcut/sync — trigger data sync (?force=true to skip incremental skip)
router.post('/sync', (req, res) => {
  const status = getSyncStatus()
  if (status.status === 'syncing') {
    res.json({ status: 'already syncing' })
    return
  }
  const force = req.query.force === 'true'
  // Fire and forget — sync runs in background
  syncAll(force)
  res.json({ status: 'syncing' })
})

// GET /api/shortcut/sync/status — current sync state
router.get('/sync/status', (_req, res) => {
  res.json(getSyncStatus())
})

// GET /api/shortcut/groups — cached teams from SQLite (?includeHidden=true for all)
router.get('/groups', (req, res) => {
  const includeHidden = req.query.includeHidden === 'true'
  const sql = includeHidden
    ? 'SELECT id, name, member_ids, hidden, last_synced FROM shortcut_groups ORDER BY name'
    : 'SELECT id, name, member_ids, hidden, last_synced FROM shortcut_groups WHERE hidden = 0 ORDER BY name'
  const groups = db.prepare(sql).all()
  res.json(groups.map((g: any) => ({
    ...g,
    member_ids: JSON.parse(g.member_ids || '[]'),
    hidden: !!g.hidden,
  })))
})

// PUT /api/shortcut/groups/:id/hidden — toggle team visibility
router.put('/groups/:id/hidden', (req, res) => {
  const { id } = req.params
  const { hidden } = req.body
  const group = db.prepare('SELECT id FROM shortcut_groups WHERE id = ?').get(id) as any
  if (!group) {
    res.status(404).json({ error: 'Group not found' })
    return
  }
  db.prepare('UPDATE shortcut_groups SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id)
  apiCache.invalidateByPrefix('velocity:all')
  res.json({ success: true, id, hidden: !!hidden })
})

// GET /api/shortcut/epics — cached epics, optional ?groupId= filter
router.get('/epics', (req, res) => {
  const { groupId } = req.query
  let epics
  if (groupId) {
    epics = db.prepare(`
      SELECT id, name, group_id, group_ids, state, epic_state_id, completed, deadline, app_url, last_synced
      FROM shortcut_epics
      WHERE group_id = ? OR group_ids LIKE ?
      ORDER BY name
    `).all(groupId, `%${groupId}%`)
  } else {
    epics = db.prepare(`
      SELECT id, name, group_id, group_ids, state, epic_state_id, completed, deadline, app_url, last_synced
      FROM shortcut_epics ORDER BY name
    `).all()
  }
  res.json(epics.map((e: any) => ({
    ...e,
    group_ids: JSON.parse(e.group_ids || '[]'),
    completed: !!e.completed,
  })))
})

// GET /api/shortcut/epics/:id/stories — cached stories for an epic
router.get('/epics/:id/stories', (req, res) => {
  const stories = db.prepare(`
    SELECT id, name, epic_id, group_id, estimate, story_type, workflow_state_id,
           workflow_state_name, workflow_state_type, completed, app_url, owner_ids, labels, last_synced
    FROM shortcut_stories
    WHERE epic_id = ?
    ORDER BY id
  `).all(req.params.id)
  res.json(stories.map((s: any) => ({
    ...s,
    completed: !!s.completed,
    owner_ids: JSON.parse(s.owner_ids || '[]'),
    labels: JSON.parse(s.labels || '[]'),
  })))
})

// GET /api/shortcut/workflows — cached workflow states
router.get('/workflows', (_req, res) => {
  // Return distinct workflow states from cached stories
  const states = db.prepare(`
    SELECT DISTINCT workflow_state_id as id, workflow_state_name as name, workflow_state_type as type
    FROM shortcut_stories
    WHERE workflow_state_name IS NOT NULL
    ORDER BY workflow_state_type, workflow_state_name
  `).all()
  res.json(states)
})

export default router
