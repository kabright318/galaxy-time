import { Router } from 'express'
import multer from 'multer'
import db from '../db.js'
import { parseCSV } from '../services/csvParser.js'

const router = Router()
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })

// POST /api/csv/preview — parse and return preview without persisting
router.post('/preview', upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No file provided' })
    return
  }

  const result = parseCSV(req.file.buffer)
  // Return first 10 rows for preview
  res.json({
    ...result,
    rows: result.rows.slice(0, 10),
  })
})

// POST /api/csv/upload — parse, validate, and persist
router.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No file provided' })
    return
  }

  const result = parseCSV(req.file.buffer)

  if (result.errors.length > 0) {
    res.status(400).json({ error: 'CSV parsing errors', details: result.errors })
    return
  }

  if (result.rows.length === 0) {
    res.status(400).json({ error: 'No valid rows found in CSV' })
    return
  }

  // Include ALL rows that have at least one developer hour entry
  // Rows without story IDs are still valid — they represent general tasks, admin work, etc.
  const validRows = result.rows.filter(r => Object.keys(r.developerHours).length > 0)

  if (validRows.length === 0) {
    res.status(400).json({ error: 'No rows with hours found' })
    return
  }

  // Ensure schema supports nullable story_id
  ensureSchemaUpdated()

  const insertUpload = db.prepare(`
    INSERT INTO csv_uploads (filename, week_start_date, week_end_date, row_count)
    VALUES (?, ?, ?, ?)
  `)

  // Use a composite key that handles null story_id by using a synthetic key
  // For rows with the same date + story + developer, sum the hours instead of overwriting
  const findExisting = db.prepare(`
    SELECT id, hours FROM time_entries
    WHERE date = ? AND story_id IS ? AND developer_name = ? AND csv_upload_id = ?
  `)

  const insertEntry = db.prepare(`
    INSERT INTO time_entries (csv_upload_id, date, story_id, story_url, description, developer_name, hours)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `)

  const updateEntry = db.prepare(`
    UPDATE time_entries SET hours = ? WHERE id = ?
  `)

  let rowsInserted = 0
  let totalHoursInserted = 0

  const transaction = db.transaction(() => {
    const uploadResult = insertUpload.run(
      req.file!.originalname,
      result.dateRange?.start ?? null,
      result.dateRange?.end ?? null,
      validRows.length
    )
    const uploadId = uploadResult.lastInsertRowid as number

    for (const row of validRows) {
      for (const [devName, hours] of Object.entries(row.developerHours)) {
        // Check for duplicate (same date + story + developer) within this upload
        // and SUM hours rather than overwriting
        const existing = findExisting.get(row.date, row.storyId, devName, uploadId) as
          { id: number; hours: number } | undefined

        if (existing) {
          // Sum hours for duplicate entries
          const newHours = Math.round((existing.hours + hours) * 100) / 100
          updateEntry.run(newHours, existing.id)
        } else {
          insertEntry.run(uploadId, row.date, row.storyId, row.storyUrl, row.description, devName, hours)
          rowsInserted++
        }
        totalHoursInserted += hours
      }
    }

    return uploadId
  })

  const uploadId = transaction()

  res.json({
    uploadId,
    rowsInserted,
    totalHours: Math.round(totalHoursInserted * 100) / 100,
    dateRange: result.dateRange,
    developerNames: result.developerNames,
    hoursByDeveloper: result.hoursByDeveloper,
    warnings: result.warnings,
  })
})

// GET /api/csv/uploads — upload history
router.get('/uploads', (_req, res) => {
  const uploads = db.prepare('SELECT * FROM csv_uploads ORDER BY uploaded_at DESC').all()
  res.json(uploads)
})

// DELETE /api/csv/uploads/:id — delete upload and its time entries
router.delete('/uploads/:id', (req, res) => {
  const { id } = req.params
  const existing = db.prepare('SELECT id FROM csv_uploads WHERE id = ?').get(id)
  if (!existing) {
    res.status(404).json({ error: 'Upload not found' })
    return
  }

  const transaction = db.transaction(() => {
    db.prepare('DELETE FROM time_entries WHERE csv_upload_id = ?').run(id)
    db.prepare('DELETE FROM csv_uploads WHERE id = ?').run(id)
  })
  transaction()

  res.json({ success: true })
})

// Helper: ensure DB schema supports nullable story_id and updated unique constraint
function ensureSchemaUpdated() {
  try {
    // Check if story_id allows NULL by inspecting the column info
    const columns = db.prepare("PRAGMA table_info(time_entries)").all() as Array<{ name: string; notnull: number }>
    const storyIdCol = columns.find((c: { name: string }) => c.name === 'story_id')

    if (storyIdCol && storyIdCol.notnull === 1) {
      // Need to migrate: recreate table with nullable story_id and updated unique constraint
      db.exec(`
        -- Create new table with nullable story_id
        CREATE TABLE IF NOT EXISTS time_entries_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          csv_upload_id INTEGER REFERENCES csv_uploads(id) ON DELETE CASCADE,
          date DATE NOT NULL,
          story_id INTEGER,
          story_url TEXT,
          description TEXT,
          developer_name TEXT NOT NULL,
          hours REAL NOT NULL
        );

        -- Copy existing data
        INSERT INTO time_entries_new (id, csv_upload_id, date, story_id, story_url, description, developer_name, hours)
        SELECT id, csv_upload_id, date, story_id, story_url, description, developer_name, hours
        FROM time_entries;

        -- Swap tables
        DROP TABLE time_entries;
        ALTER TABLE time_entries_new RENAME TO time_entries;

        -- Recreate indexes
        CREATE INDEX IF NOT EXISTS idx_time_entries_story_id ON time_entries(story_id);
        CREATE INDEX IF NOT EXISTS idx_time_entries_developer_name ON time_entries(developer_name);
        CREATE INDEX IF NOT EXISTS idx_time_entries_date ON time_entries(date);
        CREATE INDEX IF NOT EXISTS idx_time_entries_csv_upload_id ON time_entries(csv_upload_id);
      `)
      console.log('Migrated time_entries: story_id is now nullable')
    }
  } catch (err) {
    // Table might not exist yet — that's fine, initializeDatabase will create it
    console.log('Schema check skipped:', (err as Error).message)
  }
}

export default router
