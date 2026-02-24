import { Router } from 'express'
import db from '../db.js'

const router = Router()

// GET /api/epics/:epicId/estimate
router.get('/:epicId/estimate', (req, res) => {
  const epicId = parseInt(req.params.epicId, 10)
  const row = db.prepare('SELECT estimated_hours, notes FROM epic_estimates WHERE epic_id = ?').get(epicId) as
    | { estimated_hours: number; notes: string | null }
    | undefined

  res.json(row || null)
})

// PUT /api/epics/:epicId/estimate
router.put('/:epicId/estimate', (req, res) => {
  const epicId = parseInt(req.params.epicId, 10)
  const { estimatedHours, notes } = req.body

  if (typeof estimatedHours !== 'number' || estimatedHours < 0) {
    res.status(400).json({ error: 'estimatedHours must be a non-negative number' })
    return
  }

  db.prepare(`
    INSERT INTO epic_estimates (epic_id, estimated_hours, notes)
    VALUES (?, ?, ?)
    ON CONFLICT(epic_id) DO UPDATE SET
      estimated_hours = excluded.estimated_hours,
      notes = excluded.notes,
      updated_at = CURRENT_TIMESTAMP
  `).run(epicId, estimatedHours, notes || null)

  res.json({ success: true })
})

export default router
