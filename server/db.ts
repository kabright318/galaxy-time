import Database from 'better-sqlite3'
import path from 'path'
import { fileURLToPath } from 'url'
import fs from 'fs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data')
const DB_PATH = path.join(DATA_DIR, 'tracker.db')

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
}

const db = new Database(DB_PATH)

// Enable WAL mode for better concurrent read performance
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

export function initializeDatabase(): void {
  db.exec(`
    -- CSV upload tracking
    CREATE TABLE IF NOT EXISTS csv_uploads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      week_start_date DATE,
      week_end_date DATE,
      row_count INTEGER
    );

    -- Time entries from CSVs
    -- story_id is nullable: rows without Shortcut story URLs still have valid hours
    CREATE TABLE IF NOT EXISTS time_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      csv_upload_id INTEGER REFERENCES csv_uploads(id) ON DELETE CASCADE,
      date DATE NOT NULL,
      story_id INTEGER,
      story_url TEXT,
      description TEXT,
      developer_name TEXT NOT NULL,
      hours REAL NOT NULL
    );

    -- Cached Shortcut stories
    CREATE TABLE IF NOT EXISTS shortcut_stories (
      id INTEGER PRIMARY KEY,
      name TEXT,
      epic_id INTEGER,
      group_id TEXT,
      estimate INTEGER,
      story_type TEXT,
      workflow_state_id INTEGER,
      workflow_state_name TEXT,
      workflow_state_type TEXT,
      completed BOOLEAN,
      completed_at DATETIME,
      app_url TEXT,
      owner_ids TEXT,
      labels TEXT,
      last_synced DATETIME
    );

    -- Cached Shortcut epics
    CREATE TABLE IF NOT EXISTS shortcut_epics (
      id INTEGER PRIMARY KEY,
      name TEXT,
      group_id TEXT,
      group_ids TEXT,
      state TEXT,
      epic_state_id INTEGER,
      completed BOOLEAN,
      deadline DATETIME,
      app_url TEXT,
      last_synced DATETIME
    );

    -- Cached Shortcut groups (teams)
    CREATE TABLE IF NOT EXISTS shortcut_groups (
      id TEXT PRIMARY KEY,
      name TEXT,
      member_ids TEXT,
      last_synced DATETIME
    );

    -- Cached Shortcut members
    CREATE TABLE IF NOT EXISTS shortcut_members (
      id TEXT PRIMARY KEY,
      name TEXT,
      email TEXT,
      last_synced DATETIME
    );

    -- User-entered epic hour estimates
    CREATE TABLE IF NOT EXISTS epic_estimates (
      epic_id INTEGER PRIMARY KEY,
      estimated_hours REAL NOT NULL,
      notes TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Cached QA reject counts per story (QA Review → In Progress transitions)
    CREATE TABLE IF NOT EXISTS qa_rejects (
      story_id INTEGER PRIMARY KEY,
      reject_count INTEGER NOT NULL DEFAULT 0,
      last_fetched DATETIME NOT NULL
    );

    -- Epic usage analytics config (Mixpanel integration)
    CREATE TABLE IF NOT EXISTS epic_usage_config (
      epic_id INTEGER PRIMARY KEY,
      go_live_date DATE,
      mixpanel_event TEXT,
      module TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- App settings (key-value store)
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    -- Indexes for query performance
    CREATE INDEX IF NOT EXISTS idx_time_entries_story_id ON time_entries(story_id);
    CREATE INDEX IF NOT EXISTS idx_time_entries_developer_name ON time_entries(developer_name);
    CREATE INDEX IF NOT EXISTS idx_time_entries_date ON time_entries(date);
    CREATE INDEX IF NOT EXISTS idx_time_entries_csv_upload_id ON time_entries(csv_upload_id);
    CREATE INDEX IF NOT EXISTS idx_shortcut_stories_epic_id ON shortcut_stories(epic_id);
    CREATE INDEX IF NOT EXISTS idx_shortcut_stories_group_id ON shortcut_stories(group_id);
    CREATE INDEX IF NOT EXISTS idx_shortcut_epics_group_id ON shortcut_epics(group_id);
  `)

  // Migrations for existing databases
  const columns = db.prepare("PRAGMA table_info(shortcut_stories)").all() as { name: string }[]
  const columnNames = columns.map(c => c.name)
  if (!columnNames.includes('completed_at')) {
    db.exec('ALTER TABLE shortcut_stories ADD COLUMN completed_at DATETIME')
    console.log('Migration: added completed_at column to shortcut_stories')
  }

  // Migration: add module column to epic_usage_config
  const usageConfigCols = db.prepare("PRAGMA table_info(epic_usage_config)").all() as { name: string }[]
  const usageConfigColNames = usageConfigCols.map(c => c.name)
  if (!usageConfigColNames.includes('module')) {
    db.exec('ALTER TABLE epic_usage_config ADD COLUMN module TEXT')
    console.log('Migration: added module column to epic_usage_config')
  }

  // Migration: create qa_reject_events table for temporal reject data (week-over-week chart)
  const rejectEventsTable = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='qa_reject_events'").get()
  if (!rejectEventsTable) {
    db.exec(`
      CREATE TABLE qa_reject_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        story_id INTEGER NOT NULL,
        rejected_at DATETIME NOT NULL,
        from_state TEXT,
        to_state TEXT,
        UNIQUE(story_id, rejected_at)
      );
      CREATE INDEX idx_qa_reject_events_rejected_at ON qa_reject_events(rejected_at);
    `)
    console.log('Migration: created qa_reject_events table')
  }

  // Migration: add hidden column to shortcut_groups
  const groupCols = db.prepare("PRAGMA table_info(shortcut_groups)").all() as { name: string }[]
  const groupColNames = groupCols.map(c => c.name)
  if (!groupColNames.includes('hidden')) {
    db.exec('ALTER TABLE shortcut_groups ADD COLUMN hidden INTEGER DEFAULT 0')
    console.log('Migration: added hidden column to shortcut_groups')
  }

  // Migration: create mixpanel_metadata table for cached event/module names
  const mpMetaTable = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='mixpanel_metadata'").get()
  if (!mpMetaTable) {
    db.exec(`
      CREATE TABLE mixpanel_metadata (
        key TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `)
    console.log('Migration: created mixpanel_metadata table')
  }

  console.log('Database initialized at', DB_PATH)
}

export default db
