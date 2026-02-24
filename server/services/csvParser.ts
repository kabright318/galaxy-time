import Papa from 'papaparse'

const STORY_URL_REGEX = /\/story\/(\d+)\//

interface ParsedRow {
  date: string
  storyId: number | null
  storyUrl: string
  description: string
  developerHours: Record<string, number>
}

export interface CsvParseResult {
  rows: ParsedRow[]
  developerNames: string[]
  dateRange: { start: string; end: string } | null
  totalRows: number
  totalHours: number
  hoursByDeveloper: Record<string, number>
  warnings: string[]
  errors: string[]
}

const FIXED_COLUMNS = ['date', 'story id', 'story url', 'description']

// Normalize date strings to ISO YYYY-MM-DD format
function normalizeDate(dateStr: string): string {
  const trimmed = dateStr.trim()
  // Already ISO format
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  // M/D/YYYY or MM/DD/YYYY
  const slashMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (slashMatch) {
    const [, month, day, year] = slashMatch
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  }
  // D-Mon-YYYY or other formats — try Date constructor
  const parsed = new Date(trimmed)
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString().split('T')[0]
  }
  return trimmed // fallback: return as-is
}

// Case-insensitive column lookup helper — finds the actual header key for a given name
function findColumn(raw: Record<string, string>, ...variants: string[]): string {
  for (const v of variants) {
    if (v in raw) return raw[v]
  }
  // Fallback: case-insensitive search across all keys
  const lowerVariants = variants.map(v => v.toLowerCase())
  for (const key of Object.keys(raw)) {
    if (lowerVariants.includes(key.toLowerCase().trim())) return raw[key]
  }
  return ''
}

export function parseCSV(fileBuffer: Buffer): CsvParseResult {
  const content = fileBuffer.toString('utf-8')
  const warnings: string[] = []
  const errors: string[] = []

  const parsed = Papa.parse(content, {
    header: true,
    skipEmptyLines: 'greedy', // Skip lines that are empty or contain only whitespace/delimiters
    transformHeader: (header: string) => header.trim(),
  })

  if (parsed.errors.length > 0) {
    for (const err of parsed.errors) {
      // Only report non-trivial parsing errors (ignore delimiter/empty row warnings)
      if (err.type === 'FieldMismatch' || err.message?.includes('Too few fields')) {
        // Common in CSVs with trailing commas or blank spacer rows — skip silently
        continue
      }
      errors.push(`Row ${err.row}: ${err.message}`)
    }
  }

  const headers = parsed.meta.fields || []
  if (headers.length === 0) {
    errors.push('No columns detected in CSV')
    return { rows: [], developerNames: [], dateRange: null, totalRows: 0, totalHours: 0, hoursByDeveloper: {}, warnings, errors }
  }

  // Detect developer columns: everything after "Description" (case-insensitive match)
  const descIndex = headers.findIndex(h => h.toLowerCase() === 'description')
  if (descIndex === -1) {
    errors.push('Missing "Description" column — cannot detect developer columns')
    return { rows: [], developerNames: [], dateRange: null, totalRows: 0, totalHours: 0, hoursByDeveloper: {}, warnings, errors }
  }
  const developerNames = headers.slice(descIndex + 1).filter(name => name.trim().length > 0)

  if (developerNames.length === 0) {
    warnings.push('No developer columns detected after "Description"')
  }

  const rows: ParsedRow[] = []
  const dates: string[] = []
  let lastKnownDate = '' // Track last valid date for rows that inherit date from above
  let totalHours = 0
  const hoursByDeveloper: Record<string, number> = {}

  // Initialize hoursByDeveloper
  for (const dev of developerNames) {
    hoursByDeveloper[dev] = 0
  }

  for (let i = 0; i < parsed.data.length; i++) {
    const raw = parsed.data[i] as Record<string, string>
    const rowNum = i + 2 // 1-indexed + header row

    // First: check if this row has ANY developer hours at all
    // If no hours, skip early — no data to lose
    let rowHasHours = false
    for (const dev of developerNames) {
      const val = raw[dev]?.trim()
      if (val && val !== '' && val !== '0') {
        const num = parseFloat(val)
        if (!isNaN(num) && num > 0) {
          rowHasHours = true
          break
        }
      }
    }

    if (!rowHasHours) {
      // Still update lastKnownDate if this row has a date
      const dateVal = findColumn(raw, 'Date', 'date')
      if (dateVal.trim()) {
        const normalized = normalizeDate(dateVal)
        if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
          lastKnownDate = normalized
        }
      }
      continue
    }

    // This row has hours — extract all fields
    let dateVal = findColumn(raw, 'Date', 'date')

    // If date is empty, inherit the last known date (common in grouped/merged-cell CSVs)
    if (!dateVal.trim()) {
      if (lastKnownDate) {
        dateVal = lastKnownDate
        warnings.push(`Row ${rowNum}: missing date — inherited "${lastKnownDate}" from previous row`)
      } else {
        warnings.push(`Row ${rowNum}: missing date and no previous date to inherit — hours on this row will use "unknown" date`)
        dateVal = 'unknown'
      }
    }

    // Extract story ID from Story ID column or from URL
    // Support multiple column name variants
    const storyIdRaw = findColumn(raw, 'Story ID', 'story id', 'Story Id', 'StoryID')
    const storyUrl = findColumn(raw, 'Story URL', 'story url', 'Story Url',
      'Task URL', 'task url', 'Task Url', 'URL', 'url')
    let storyId: number | null = null

    if (storyIdRaw.trim()) {
      const parsedId = parseInt(storyIdRaw.trim(), 10)
      if (!isNaN(parsedId)) storyId = parsedId
    }

    if (storyId === null && storyUrl) {
      const match = storyUrl.match(STORY_URL_REGEX)
      if (match) storyId = parseInt(match[1], 10)
    }

    if (storyId === null) {
      // Don't treat this as a hard block — rows without story IDs still have valid hours
      warnings.push(`Row ${rowNum}: could not extract story ID — hours will still be captured`)
    }

    const description = findColumn(raw, 'Description', 'description')

    // Parse developer hours
    const developerHours: Record<string, number> = {}
    for (const dev of developerNames) {
      const val = raw[dev]?.trim()
      if (!val || val === '') continue
      const hours = parseFloat(val)
      if (isNaN(hours)) {
        warnings.push(`Row ${rowNum}: non-numeric hours "${val}" for ${dev}`)
        continue
      }
      if (hours > 0) {
        developerHours[dev] = hours
        totalHours += hours
        hoursByDeveloper[dev] = (hoursByDeveloper[dev] || 0) + hours
      }
    }

    const normalizedDate = normalizeDate(dateVal)
    if (/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)) {
      lastKnownDate = normalizedDate
    }

    rows.push({ date: normalizedDate, storyId, storyUrl, description, developerHours })
    dates.push(normalizedDate)
  }

  // Compute date range (only from valid dates)
  let dateRange: { start: string; end: string } | null = null
  const validDates = dates.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
  if (validDates.length > 0) {
    const sorted = [...validDates].sort()
    dateRange = { start: sorted[0], end: sorted[sorted.length - 1] }
  }

  return {
    rows,
    developerNames,
    dateRange,
    totalRows: rows.length,
    totalHours: Math.round(totalHours * 100) / 100, // Avoid floating point drift
    hoursByDeveloper,
    warnings,
    errors,
  }
}
