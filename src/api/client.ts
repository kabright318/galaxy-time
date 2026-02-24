const BASE_URL = '/api'

async function request<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error((body as Record<string, string>).error || `Request failed: ${res.status}`)
  }
  return res.json() as Promise<T>
}

// Settings
export function getSettings(): Promise<Record<string, string>> {
  return request('/settings')
}

export function updateSettings(settings: {
  apiToken?: string
  workspaceSlug?: string
  mixpanelUsername?: string
  mixpanelSecret?: string
  mixpanelProjectId?: string
}): Promise<{ success: boolean }> {
  return request('/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  })
}

export function testConnection(): Promise<{ connected: boolean; user?: string; error?: string }> {
  return request('/settings/test-connection', { method: 'POST' })
}

// Sync
export function triggerSync(): Promise<{ status: string }> {
  return request('/shortcut/sync', { method: 'POST' })
}

export function getSyncStatus(): Promise<SyncStatus> {
  return request('/shortcut/sync/status')
}

// Shortcut cached data
import type { ShortcutGroup, ShortcutEpic, ShortcutStory, SyncStatus } from '../types/shortcut.js'

export function getGroups(): Promise<ShortcutGroup[]> {
  return request('/shortcut/groups')
}

export function getAllGroups(): Promise<ShortcutGroup[]> {
  return request('/shortcut/groups?includeHidden=true')
}

export function setTeamHidden(groupId: string, hidden: boolean): Promise<{ success: boolean }> {
  return request(`/shortcut/groups/${groupId}/hidden`, {
    method: 'PUT',
    body: JSON.stringify({ hidden }),
  })
}

export function getEpics(groupId?: string): Promise<ShortcutEpic[]> {
  const query = groupId ? `?groupId=${groupId}` : ''
  return request(`/shortcut/epics${query}`)
}

export function getEpicStories(epicId: number): Promise<ShortcutStory[]> {
  return request(`/shortcut/epics/${epicId}/stories`)
}

// CSV
import type { CsvUpload, CsvParseResult, CsvUploadResult } from '../types/csv.js'

export async function previewCsv(file: File): Promise<CsvParseResult> {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`${BASE_URL}/csv/preview`, { method: 'POST', body: form })
  if (!res.ok) throw new Error('Preview failed')
  return res.json()
}

export async function uploadCsv(file: File): Promise<CsvUploadResult> {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`${BASE_URL}/csv/upload`, { method: 'POST', body: form })
  if (!res.ok) throw new Error('Upload failed')
  return res.json()
}

export function getUploadHistory(): Promise<CsvUpload[]> {
  return request('/csv/uploads')
}

export function deleteUpload(id: number): Promise<{ success: boolean }> {
  return request(`/csv/uploads/${id}`, { method: 'DELETE' })
}

// Reports
import type { DashboardSummary, TeamReport, EpicReport, DeveloperReport, MonthlyAnalysisData, StoryTimeline, EpicRejects, TeamRejects, TeamWeeklyRejects } from '../types/reports.js'

export function getDashboard(): Promise<DashboardSummary> {
  return request('/reports/dashboard')
}

export function getTeamReport(groupId: string): Promise<TeamReport> {
  return request(`/reports/team/${groupId}`)
}

export function getAllTeamsReport(): Promise<TeamReport> {
  return request('/reports/all-teams')
}

export function getAllTeamsRejects(): Promise<TeamRejects> {
  return request('/reports/all-teams/rejects')
}

export function getAllTeamsWeeklyRejects(): Promise<TeamWeeklyRejects> {
  return request('/reports/all-teams/rejects/weekly')
}

export function getEpicReport(epicId: number): Promise<EpicReport> {
  return request(`/reports/epic/${epicId}`)
}

export function getDeveloperReport(name: string): Promise<DeveloperReport> {
  return request(`/reports/developer/${encodeURIComponent(name)}`)
}

export function getMonthlyAnalysis(month?: string): Promise<MonthlyAnalysisData> {
  const query = month ? `?month=${month}` : ''
  return request(`/reports/monthly${query}`)
}

export function getStoryTimeline(storyId: number): Promise<StoryTimeline> {
  return request(`/reports/story/${storyId}/timeline`)
}

export function getEpicRejects(epicId: number): Promise<EpicRejects> {
  return request(`/reports/epic/${epicId}/rejects`)
}

export function getTeamRejects(groupId: string): Promise<TeamRejects> {
  return request(`/reports/team/${groupId}/rejects`)
}

export function getTeamWeeklyRejects(groupId: string): Promise<TeamWeeklyRejects> {
  return request(`/reports/team/${groupId}/rejects/weekly`)
}

// Epic Estimates
export function getEpicEstimate(epicId: number): Promise<{ estimated_hours: number; notes: string } | null> {
  return request(`/epics/${epicId}/estimate`)
}

export function updateEpicEstimate(epicId: number, data: { estimatedHours: number; notes?: string }): Promise<{ success: boolean }> {
  return request(`/epics/${epicId}/estimate`, { method: 'PUT', body: JSON.stringify(data) })
}

// Search
export function search(query: string): Promise<{
  epics: { id: number; name: string; state: string }[]
  stories: { id: number; name: string; epicId: number | null }[]
  developers: { name: string }[]
}> {
  return request(`/search?q=${encodeURIComponent(query)}`)
}

// Mixpanel
export function testMixpanelConnection(): Promise<{ connected: boolean; error?: string }> {
  return request('/settings/test-mixpanel', { method: 'POST' })
}

export function getMixpanelModules(): Promise<string[]> {
  return request('/mixpanel/modules')
}

export function getMixpanelEvents(module?: string): Promise<string[]> {
  const query = module ? `?module=${encodeURIComponent(module)}` : ''
  return request(`/mixpanel/events${query}`)
}

export interface MixpanelScanStatus {
  configured: boolean
  hasData: boolean
  lastScanned: string | null
  scanning: boolean
}

export function getMixpanelScanStatus(): Promise<MixpanelScanStatus> {
  return request('/mixpanel/scan/status')
}

export function triggerMixpanelScan(): Promise<{ status: string; modules?: number; events?: number; rawRows?: number }> {
  return request('/mixpanel/scan', { method: 'POST' })
}

export interface UsageConfig {
  go_live_date: string | null
  mixpanel_event: string | null
  module: string | null
}

export function getUsageConfig(epicId: number): Promise<UsageConfig | null> {
  return request(`/mixpanel/epic/${epicId}/config`)
}

export function updateUsageConfig(epicId: number, data: { goLiveDate: string | null; mixpanelEvent: string | null; module: string | null }): Promise<{ success: boolean }> {
  return request(`/mixpanel/epic/${epicId}/config`, { method: 'PUT', body: JSON.stringify(data) })
}

export interface UsageCompanyRow {
  company: string
  weeks: number[]
  totalBefore: number
  totalAfter: number
  delta: number
}

export interface UsageData {
  weeks: string[]
  goLiveDate: string
  goLiveWeek: string
  goLiveWeekIdx: number
  chart: { week: string; count: number; movingAvg: number }[]
  companies: UsageCompanyRow[]
  totalRow: UsageCompanyRow
}

export function getUsageData(epicId: number, goLiveDate: string, event: string): Promise<UsageData> {
  return request(`/mixpanel/epic/${epicId}/data?goLiveDate=${goLiveDate}&event=${encodeURIComponent(event)}`)
}

// Export
export async function exportData(): Promise<void> {
  const res = await fetch(`${BASE_URL}/settings/export`)
  if (!res.ok) throw new Error('Export failed')
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = res.headers.get('Content-Disposition')?.match(/filename="(.+)"/)?.[1] || 'export.json'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
