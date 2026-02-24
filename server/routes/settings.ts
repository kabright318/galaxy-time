import { Router } from 'express'
import db from '../db.js'

const router = Router()

// GET /api/settings — return current settings with masked token
router.get('/', (_req, res) => {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  const settings: Record<string, string> = {}
  for (const row of rows) {
    if ((row.key === 'apiToken' || row.key === 'mixpanelSecret') && row.value) {
      settings[row.key] = row.value.slice(0, 4) + '•'.repeat(Math.max(0, row.value.length - 4))
    } else {
      settings[row.key] = row.value
    }
  }
  res.json(settings)
})

// PUT /api/settings — upsert settings
router.put('/', (req, res) => {
  const { apiToken, workspaceSlug, mixpanelUsername, mixpanelSecret, mixpanelProjectId } = req.body
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')

  const transaction = db.transaction(() => {
    if (apiToken !== undefined) {
      // Don't overwrite real token with masked version from the UI
      const isMasked = typeof apiToken === 'string' && apiToken.includes('\u2022')
      if (!isMasked) {
        upsert.run('apiToken', apiToken.trim())
      }
    }
    if (workspaceSlug !== undefined) {
      upsert.run('workspaceSlug', workspaceSlug.trim())
    }
    if (mixpanelUsername !== undefined) {
      upsert.run('mixpanelUsername', mixpanelUsername.trim())
    }
    if (mixpanelSecret !== undefined) {
      const isMasked = typeof mixpanelSecret === 'string' && mixpanelSecret.includes('\u2022')
      if (!isMasked) {
        upsert.run('mixpanelSecret', mixpanelSecret.trim())
      }
    }
    if (mixpanelProjectId !== undefined) {
      upsert.run('mixpanelProjectId', mixpanelProjectId.trim())
    }
  })

  transaction()
  res.json({ success: true })
})

// POST /api/settings/test-connection — test Shortcut API connectivity
router.post('/test-connection', async (_req, res) => {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'apiToken'").get() as { value: string } | undefined
  const token = row?.value

  if (!token) {
    res.status(400).json({ connected: false, error: 'No API token configured' })
    return
  }

  try {
    const response = await fetch('https://api.app.shortcut.com/api/v3/member', {
      headers: { 'Shortcut-Token': token },
    })

    if (response.ok) {
      const member = await response.json() as { mention_name?: string }
      res.json({ connected: true, user: member.mention_name || 'Unknown' })
    } else if (response.status === 401) {
      res.json({ connected: false, error: 'Invalid API token' })
    } else {
      res.json({ connected: false, error: `Shortcut API returned ${response.status}` })
    }
  } catch (err) {
    res.json({ connected: false, error: 'Failed to connect to Shortcut API' })
  }
})

// POST /api/settings/test-mixpanel — test Mixpanel API connectivity
router.post('/test-mixpanel', async (_req, res) => {
  const getVal = (key: string) =>
    (db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined)?.value

  const username = getVal('mixpanelUsername')
  const secret = getVal('mixpanelSecret')
  const projectId = getVal('mixpanelProjectId')

  if (!username || !secret || !projectId) {
    res.status(400).json({ connected: false, error: 'Mixpanel credentials not fully configured' })
    return
  }

  try {
    const auth = Buffer.from(`${username}:${secret}`).toString('base64')
    // Use raw export API — available on free/all plans (unlike Query API which needs paid)
    const today = new Date().toISOString().split('T')[0]
    const url = `https://data.mixpanel.com/api/2.0/export?project_id=${projectId}&from_date=${today}&to_date=${today}`
    const response = await fetch(url, {
      headers: { 'Authorization': `Basic ${auth}`, 'Accept': 'text/plain' },
    })

    const body = await response.text().catch(() => '')
    console.log(`Mixpanel test [${response.status}]: ${body.slice(0, 200)}`)

    if (response.ok) {
      res.json({ connected: true })
    } else if (response.status === 401 || response.status === 403) {
      res.json({ connected: false, error: 'Invalid Mixpanel credentials' })
    } else {
      res.json({ connected: false, error: `Mixpanel API returned ${response.status}: ${body.slice(0, 200)}` })
    }
  } catch {
    res.json({ connected: false, error: 'Failed to connect to Mixpanel API' })
  }
})

// GET /api/settings/export — export all data as JSON
router.get('/export', (_req, res) => {
  const data = {
    exportedAt: new Date().toISOString(),
    settings: (() => {
      const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
      const s: Record<string, string> = {}
      for (const r of rows) {
        if (r.key === 'apiToken') continue // never export token
        s[r.key] = r.value
      }
      return s
    })(),
    csvUploads: db.prepare('SELECT * FROM csv_uploads ORDER BY uploaded_at DESC').all(),
    timeEntries: db.prepare('SELECT * FROM time_entries ORDER BY date DESC, story_id').all(),
    epicEstimates: db.prepare('SELECT * FROM epic_estimates').all(),
    shortcutEpics: db.prepare('SELECT * FROM shortcut_epics ORDER BY name').all(),
    shortcutStories: db.prepare('SELECT * FROM shortcut_stories ORDER BY id').all(),
    shortcutGroups: db.prepare('SELECT * FROM shortcut_groups ORDER BY name').all(),
    shortcutMembers: db.prepare('SELECT * FROM shortcut_members ORDER BY name').all(),
  }

  const dateStr = new Date().toISOString().split('T')[0]
  res.setHeader('Content-Disposition', `attachment; filename="developer-time-tracker-export-${dateStr}.json"`)
  res.setHeader('Content-Type', 'application/json')
  res.json(data)
})

export default router
