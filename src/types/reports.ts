import type { CsvUpload } from './csv.js'

export interface DashboardSummary {
  totalHours: number
  hoursThisWeek: number
  activeEpics: number
  activeDevelopers: number
  monthlyHours: { month: string; hours: number }[]
  teams: TeamSummary[]
  recentUploads: CsvUpload[]
}

export interface TeamSummary {
  groupId: string
  name: string
  activeEpics: number
  estimatedEpicCount: number
  totalHours: number
  hoursThisWeek: number
  topEpic: { name: string; hours: number } | null
}

export interface UnplannedTypeSummary {
  storyType: string
  storyCount: number
  completedCount: number
  totalPoints: number
  totalHours: number
  thisMonthStoryCount: number
  thisMonthPoints: number
  thisMonthHours: number
}

export interface UnplannedMonthlyHours {
  storyType: string
  month: string
  hours: number
}

export interface UnplannedStory {
  id: number
  name: string
  storyType: string
  estimate: number | null
  state: string
  stateType: string
  completed: boolean
  appUrl: string
  totalHours: number
  completedAt: string | null
  storyMonth: string | null
}

export interface UnplannedWork {
  byType: UnplannedTypeSummary[]
  monthlyHours: UnplannedMonthlyHours[]
  stories: UnplannedStory[]
}

export interface WeeklyPointsStory {
  storyId: number
  name: string
  storyType: string
  points: number
  appUrl: string
  hours: number
  completedAt: string | null
}

export interface WeeklyPointsEntry {
  week: string
  points: number
  stories: WeeklyPointsStory[]
}

export interface TeamReport {
  groupId: string
  name: string
  totalHours: number
  developerCount: number
  epics: EpicSummary[]
  developers: DeveloperHours[]
  weeklyPoints: WeeklyPointsEntry[]
  unplanned: UnplannedWork
}

export interface EpicSummary {
  epicId: number
  name: string
  state: string
  completed: boolean
  appUrl: string
  totalHours: number
  estimatedHours: number | null
  totalPoints: number
  completedPoints: number
  storyCount: number
  completedStoryCount: number
  developerHours: DeveloperHours[]
  startDate: string | null
  endDate: string | null
}

export interface DeveloperHours {
  name: string
  hours: number
}

export interface EpicReport {
  epicId: number
  name: string
  state: string
  completed: boolean
  deadline: string | null
  appUrl: string
  totalHours: number
  estimatedHours: number | null
  totalPoints: number
  hoursPerPoint: number | null
  storyCount: number
  completedStoryCount: number
  stories: StoryReport[]
  developerBreakdown: DeveloperHours[]
  weeklyHours: WeeklyHours[]
}

export interface StoryReport {
  storyId: number
  name: string
  state: string
  stateType: string
  points: number | null
  totalHours: number
  storyType: string
  appUrl: string
  developerHours: DeveloperHours[]
}

export interface DeveloperReport {
  name: string
  totalHours: number
  hoursThisWeek: number
  hoursThisMonth: number
  hoursByTeam: { teamName: string; hours: number }[]
  epicBreakdown: {
    epicName: string
    teamName: string
    hours: number
    storiesTouched: number
    dateRange: { start: string; end: string }
  }[]
  weeklyHours: WeeklyHours[]
  storyDetails: {
    date: string
    storyId: number
    storyName: string
    epicName: string | null
    teamName: string | null
    hours: number
    description: string | null
  }[]
}

export interface WeeklyHours {
  week: string
  hours: number
}

export interface MonthlyAnalysisData {
  month: string
  totalHours: number
  totalPointsCompleted: number
  totalUnplannedHours: number
  unplannedPercent: number
  teamHours: { teamName: string; teamId: string; hours: number }[]
  developerWeekly: {
    week: string
    developers: { name: string; hours: number }[]
  }[]
  developerWeeklyPoints: {
    week: string
    developers: { name: string; points: number }[]
  }[]
  epicEstimates: MonthlyEpicEstimate[]
  unplannedByTeam: {
    teamName: string
    teamId: string
    hours: number
    storyCount: number
    bugHours: number
    featureHours: number
    choreHours: number
  }[]
}

export interface MonthlyEpicEstimate {
  epicId: number
  epicName: string
  teamName: string | null
  estimatedHours: number | null
  actualHours: number
  monthlyHours: number
  state: string
}

export interface TimelineTimeEntry {
  type: 'time_entry'
  date: string
  developerName: string
  hours: number
  description: string | null
}

export interface TimelineComment {
  type: 'comment'
  date: string
  timestamp: string
  author: string
  text: string
}

export interface TimelineActivity {
  type: 'activity'
  date: string
  timestamp: string
  author: string
  action: string
}

export interface TimelineStatusChange {
  type: 'status_change'
  date: string
  timestamp: string
  author: string
  fromState: string
  toState: string
}

export type TimelineItem = TimelineTimeEntry | TimelineComment | TimelineActivity | TimelineStatusChange

export interface EpicRejects {
  epicId: number
  totalRejects: number
  storyRejects: { storyId: number; name: string; rejects: number }[]
  error: string | null
}

export interface TeamRejects {
  groupId: string
  totalRejects: number
  thisMonthRejects: number
  unplannedRejects: number
  epicRejects: { epicId: number; name: string; rejects: number }[]
  thisMonthEpicRejects: { epicId: number; name: string; rejects: number }[]
  thisMonthUnplannedRejects: number
  error: string | null
  dataComplete?: boolean
  scannedPercent?: number
}

export interface TeamWeeklyRejects {
  groupId: string
  weeklyRejects: { week: string; rejects: number }[]
  thisMonthRejects: number
}

export interface StoryTimeline {
  storyId: number
  timeEntries: { date: string; hours: number; description: string | null; developerName: string }[]
  timeline: TimelineItem[]
  shortcutError: string | null
}
