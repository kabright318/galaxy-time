export interface CsvUpload {
  id: number
  filename: string
  uploaded_at: string
  week_start_date: string | null
  week_end_date: string | null
  row_count: number
}

export interface TimeEntry {
  id: number
  csv_upload_id: number
  date: string
  story_id: number | null
  story_url: string | null
  description: string | null
  developer_name: string
  hours: number
}

export interface CsvPreviewRow {
  date: string
  storyId: number | null
  storyUrl: string
  description: string
  developerHours: Record<string, number>
}

export interface CsvParseResult {
  rows: CsvPreviewRow[]
  developerNames: string[]
  dateRange: { start: string; end: string } | null
  totalRows: number
  totalHours: number
  hoursByDeveloper: Record<string, number>
  warnings: string[]
  errors: string[]
}

export interface CsvUploadResult {
  uploadId: number
  rowsInserted: number
  totalHours: number
  dateRange: { start: string; end: string }
  developerNames: string[]
  hoursByDeveloper: Record<string, number>
  warnings: string[]
}
