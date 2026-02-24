import { Router } from 'express'
import db from '../db.js'

const router = Router()

// GET /api/search?q=QUERY
router.get('/', (req, res) => {
  const q = (req.query.q as string || '').trim()
  if (!q || q.length < 2) {
    res.json({ epics: [], stories: [], developers: [] })
    return
  }

  const pattern = `%${q}%`

  const epics = db.prepare(`
    SELECT id, name, state FROM shortcut_epics
    WHERE name LIKE ? LIMIT 10
  `).all(pattern) as { id: number; name: string; state: string }[]

  const stories = db.prepare(`
    SELECT id, name, epic_id as epicId FROM shortcut_stories
    WHERE name LIKE ? LIMIT 10
  `).all(pattern) as { id: number; name: string; epicId: number | null }[]

  const developers = db.prepare(`
    SELECT DISTINCT developer_name as name FROM time_entries
    WHERE developer_name LIKE ? ORDER BY name LIMIT 10
  `).all(pattern) as { name: string }[]

  res.json({ epics, stories, developers })
})

export default router
