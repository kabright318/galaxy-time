import { useState, useMemo } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import DataTable from '../common/DataTable'
import type { Column } from '../common/DataTable'
import StatusBadge from '../common/StatusBadge'
import ProgressBar from '../common/ProgressBar'
import { formatHours, formatDateShort, formatCost } from '../../utils/formatters'
import { differenceInDays, parseISO, format } from 'date-fns'
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend,
} from 'recharts'
import type { DeveloperHours, EpicSummary, UnplannedWork, UnplannedStory, WeeklyPointsStory, TeamRejects, TeamReport, TeamWeeklyRejects } from '../../types/reports'

interface Props {
  data: TeamReport
  rejectsData: TeamRejects | undefined
  groupId: string
  rejectsFetcher: (groupId: string) => Promise<TeamRejects>
  weeklyRejectsFetcher: (groupId: string) => Promise<TeamWeeklyRejects>
}

export default function TeamDashboardContent({ data, rejectsData, groupId, rejectsFetcher, weeklyRejectsFetcher }: Props) {
  const [showCompleted, setShowCompleted] = useState(false)
  const [selectedWeek, setSelectedWeek] = useState<string | null>(null)

  const velocityData = useMemo(() => {
    if (!data?.weeklyPoints?.length) return []
    return data.weeklyPoints.map((wp, i, arr) => {
      const windowStart = Math.max(0, i - 5)
      const window = arr.slice(windowStart, i + 1)
      const avg = window.reduce((sum, w) => sum + w.points, 0) / window.length
      return {
        week: wp.week,
        points: wp.points,
        movingAvg: Math.round(avg * 10) / 10,
      }
    })
  }, [data?.weeklyPoints])

  // Build a lookup for stories by week string
  const storiesByWeek = useMemo(() => {
    if (!data?.weeklyPoints?.length) return new Map<string, WeeklyPointsStory[]>()
    const map = new Map<string, WeeklyPointsStory[]>()
    data.weeklyPoints.forEach(wp => {
      if (wp.stories?.length) map.set(wp.week, wp.stories)
    })
    return map
  }, [data?.weeklyPoints])

  const selectedWeekStories = selectedWeek ? storiesByWeek.get(selectedWeek) || [] : []

  const epicRejectMap = useMemo(() => {
    const map = new Map<number, number>()
    if (rejectsData?.epicRejects) {
      rejectsData.epicRejects.forEach(er => map.set(er.epicId, er.rejects))
    }
    return map
  }, [rejectsData])

  // Sort helper: by state alphabetically, then startDate ascending (nulls last)
  const sortByStateAndDate = (a: EpicSummary, b: EpicSummary) => {
    const stateCompare = (a.state || '').localeCompare(b.state || '')
    if (stateCompare !== 0) return stateCompare
    if (a.startDate && b.startDate) return a.startDate.localeCompare(b.startDate)
    if (a.startDate && !b.startDate) return -1
    if (!a.startDate && b.startDate) return 1
    return 0
  }

  const nonCompletedEpics = data.epics.filter(e => !e.completed).sort(sortByStateAndDate)
  const activeEpics = nonCompletedEpics.filter(e => e.state?.toLowerCase() === 'in progress')
  const roadmapEpics = nonCompletedEpics.filter(e => e.state?.toLowerCase() !== 'in progress')
  const completedEpics = data.epics.filter(e => e.completed).sort(sortByStateAndDate)

  const devColumns: Column<DeveloperHours>[] = [
    {
      key: 'name',
      header: 'Developer',
      render: (row) => (
        <Link to={`/developer/${encodeURIComponent(row.name)}`} className="text-indigo-600 hover:text-indigo-800">
          {row.name}
        </Link>
      ),
    },
    {
      key: 'hours',
      header: 'Hours',
      render: (row) => formatHours(row.hours),
    },
    {
      key: 'bar',
      header: '',
      sortable: false,
      render: (row) => {
        const max = data.developers[0]?.hours || 1
        const pct = (row.hours / max) * 100
        return (
          <div className="w-full bg-gray-100 rounded-full h-2">
            <div className="bg-indigo-500 h-2 rounded-full" style={{ width: `${pct}%` }} />
          </div>
        )
      },
      className: 'w-48',
    },
  ]

  return (
    <div className="p-6">
      <div className="flex items-baseline gap-3">
        <h1 className="text-2xl font-bold text-gray-900">{data.name}</h1>
        <span className="text-sm text-gray-500">
          {formatHours(data.totalHours)} total · {data.developerCount} developer{data.developerCount !== 1 ? 's' : ''}
        </span>
        {rejectsData && rejectsData.totalRejects > 0 && (
          <span className="text-sm font-medium text-red-600">
            {rejectsData.totalRejects} QA reject{rejectsData.totalRejects !== 1 ? 's' : ''}
          </span>
        )}
      </div>

      {/* Velocity chart */}
      {velocityData.length > 0 && (
        <div className="mt-6">
          <div className="flex items-baseline gap-3 mb-4">
            <h2 className="text-lg font-semibold text-gray-900">Story Points per Week</h2>
            <span className="text-xs text-gray-400">Completed stories only · Click a point to see stories</span>
          </div>
          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <ResponsiveContainer width="100%" height={300}>
              <LineChart
                data={velocityData}
                margin={{ top: 0, right: 20, bottom: 0, left: 0 }}
                onClick={(e: any) => {
                  if (e?.activePayload?.[0]?.payload?.week) {
                    const week = e.activePayload[0].payload.week
                    setSelectedWeek(prev => prev === week ? null : week)
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="week" tick={{ fontSize: 11 }} tickFormatter={(v: string) => formatDateShort(v)} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip
                  contentStyle={{ fontSize: 12 }}
                  labelFormatter={(v) => `Week of ${formatDateShort(String(v))}`}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line
                  type="monotone"
                  dataKey="points"
                  name="Points"
                  stroke="#6366f1"
                  strokeWidth={2}
                  dot={(props: any) => {
                    const isSelected = props.payload?.week === selectedWeek
                    return (
                      <circle
                        key={props.key}
                        cx={props.cx}
                        cy={props.cy}
                        r={isSelected ? 6 : 3}
                        fill={isSelected ? '#4f46e5' : '#6366f1'}
                        stroke={isSelected ? '#fff' : 'none'}
                        strokeWidth={isSelected ? 2 : 0}
                        style={{ cursor: 'pointer' }}
                      />
                    )
                  }}
                  activeDot={{ r: 5, stroke: '#4f46e5', strokeWidth: 2 }}
                />
                <Line
                  type="monotone"
                  dataKey="movingAvg"
                  name="6-Week Avg"
                  stroke="#10b981"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

        </div>
      )}

      {/* QA Rejects */}
      <QARejectsSection groupId={groupId} rejectsData={rejectsData} weeklyRejectsFetcher={weeklyRejectsFetcher} />

      {/* Unplanned work */}
      {data.unplanned && data.unplanned.stories.length > 0 && (
        <UnplannedWorkSection unplanned={data.unplanned} />
      )}

      {/* Epics */}
      {data.epics.length > 0 ? (
        <div className="mt-8">
          {/* Active epics (In Progress) */}
          {activeEpics.length > 0 && (
            <>
              <h2 className="text-lg font-semibold text-gray-900 mb-4">
                Active ({activeEpics.length})
              </h2>
              <div className="bg-white rounded-lg border border-gray-200 divide-y divide-gray-100">
                {activeEpics.map(epic => (
                  <EpicRow key={epic.epicId} epic={epic} rejects={epicRejectMap.get(epic.epicId) || 0} />
                ))}
              </div>
            </>
          )}

          {/* Roadmap epics (To Do and other non-completed states) */}
          {roadmapEpics.length > 0 && (
            <div className={activeEpics.length > 0 ? 'mt-8' : ''}>
              <h2 className="text-lg font-semibold text-gray-900 mb-4">
                Roadmap ({roadmapEpics.length})
              </h2>
              <div className="bg-white rounded-lg border border-gray-200 divide-y divide-gray-100">
                {roadmapEpics.map(epic => (
                  <EpicRow key={epic.epicId} epic={epic} rejects={epicRejectMap.get(epic.epicId) || 0} />
                ))}
              </div>
            </div>
          )}

          {/* Completed epics */}
          {completedEpics.length > 0 && (
            <div className="mt-4">
              <button
                onClick={() => setShowCompleted(!showCompleted)}
                className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 transition-colors"
              >
                <svg
                  className={`w-3 h-3 transition-transform ${showCompleted ? 'rotate-90' : ''}`}
                  fill="currentColor"
                  viewBox="0 0 20 20"
                >
                  <path d="M6.293 4.293a1 1 0 011.414 0L14 10.586l-6.293 6.293a1 1 0 01-1.414-1.414L11.172 10.586 6.293 5.707a1 1 0 010-1.414z" />
                </svg>
                Completed epics ({completedEpics.length})
              </button>
              {showCompleted && (
                <div className="mt-2 bg-white rounded-lg border border-gray-200 divide-y divide-gray-100">
                  {completedEpics.map(epic => (
                    <EpicRow key={epic.epicId} epic={epic} rejects={epicRejectMap.get(epic.epicId) || 0} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-8 text-center text-sm text-gray-500">
          No epics found for this team. Try syncing with Shortcut.
        </div>
      )}

      {/* Developer summary table */}
      {data.developers.length > 0 && (
        <div className="mt-8">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Developers</h2>
          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <DataTable columns={devColumns} data={data.developers} compact />
          </div>
        </div>
      )}

      {/* Velocity week sidebar */}
      <VelocityWeekSidebar
        selectedWeek={selectedWeek}
        stories={selectedWeekStories}
        onClose={() => setSelectedWeek(null)}
      />
    </div>
  )
}

// --- Velocity Week Sidebar ---

function VelocityWeekSidebar({
  selectedWeek,
  stories,
  onClose,
}: {
  selectedWeek: string | null
  stories: WeeklyPointsStory[]
  onClose: () => void
}) {
  const isOpen = selectedWeek !== null
  const totalPoints = stories.reduce((s, st) => s + st.points, 0)
  const totalHours = stories.reduce((s, st) => s + st.hours, 0)

  return (
    <>
      {/* Backdrop */}
      <div
        className={`fixed inset-0 bg-black/20 z-40 transition-opacity duration-300 ${
          isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
      />

      {/* Sidebar panel */}
      <div
        className={`fixed top-0 right-0 h-full w-[420px] bg-white shadow-2xl z-50 flex flex-col transform transition-transform duration-300 ease-in-out ${
          isOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-gray-200 shrink-0">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-base font-semibold text-gray-900">
                Week of {selectedWeek ? formatDateShort(selectedWeek) : ''}
              </h2>
              <div className="flex gap-4 mt-1.5">
                <span className="text-sm text-gray-500">{totalPoints} points</span>
                <span className="text-sm text-gray-500">{formatHours(totalHours)}</span>
                <span className="text-sm text-gray-500">{stories.length} {stories.length === 1 ? 'story' : 'stories'}</span>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-1 -mr-1 text-gray-400 hover:text-gray-600 transition-colors rounded-md hover:bg-gray-100"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Story list */}
        <div className="flex-1 overflow-y-auto">
          {stories.length > 0 ? (
            <div className="divide-y divide-gray-100">
              {stories.map(story => (
                <WeeklyStoryRow key={story.storyId} story={story} />
              ))}
            </div>
          ) : (
            <div className="px-6 py-8 text-center text-sm text-gray-400">
              No completed stories this week.
            </div>
          )}
        </div>
      </div>
    </>
  )
}

// --- Weekly story row for velocity chart click-through ---

const STORY_TYPE_COLORS: Record<string, { dot: string; label: string }> = {
  feature: { dot: 'bg-indigo-400', label: 'Feature' },
  bug: { dot: 'bg-red-400', label: 'Bug' },
  chore: { dot: 'bg-gray-400', label: 'Chore' },
}

function WeeklyStoryRow({ story }: { story: WeeklyPointsStory }) {
  const typeConfig = STORY_TYPE_COLORS[story.storyType] || STORY_TYPE_COLORS.chore
  const completedDate = story.completedAt
    ? formatDateShort(story.completedAt.slice(0, 10))
    : null

  return (
    <div className="px-6 py-3 hover:bg-gray-50 transition-colors">
      <div className="flex items-start gap-3">
        <span className={`w-2 h-2 rounded-full ${typeConfig.dot} shrink-0 mt-1.5`} />
        <div className="flex-1 min-w-0">
          <a
            href={story.appUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-gray-900 hover:text-indigo-600 transition-colors line-clamp-2"
          >
            {story.name}
          </a>
          <div className="flex items-center gap-3 mt-1">
            <span className="text-[11px] text-gray-400">{typeConfig.label}</span>
            {story.points > 0 && (
              <span className="text-[11px] font-medium text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded">
                {story.points} pt{story.points !== 1 ? 's' : ''}
              </span>
            )}
            <span className="text-[11px] text-gray-400 tabular-nums">
              {formatHours(story.hours)}
            </span>
            {completedDate && (
              <span className="text-[11px] text-gray-400 ml-auto tabular-nums">
                {completedDate}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function getDurationDays(startDate: string, endDate: string): number {
  return differenceInDays(parseISO(endDate), parseISO(startDate)) + 1
}

function getDurationColor(days: number): { bg: string; text: string; bar: string } {
  if (days <= 30) return { bg: 'bg-emerald-50', text: 'text-emerald-700', bar: 'bg-emerald-400' }
  if (days <= 90) return { bg: 'bg-blue-50', text: 'text-blue-700', bar: 'bg-blue-400' }
  if (days <= 180) return { bg: 'bg-amber-50', text: 'text-amber-700', bar: 'bg-amber-400' }
  return { bg: 'bg-red-50', text: 'text-red-700', bar: 'bg-red-400' }
}

// --- Unplanned Work Section ---

const TYPE_CONFIG: Record<string, { label: string; color: string; bg: string; border: string; icon: string }> = {
  feature: { label: 'Features', color: 'text-indigo-700', bg: 'bg-indigo-50', border: 'border-indigo-200', icon: '\u2605' },
  bug:     { label: 'Bugs',     color: 'text-red-700',    bg: 'bg-red-50',    border: 'border-red-200',    icon: '\u25CF' },
  chore:   { label: 'Chores',   color: 'text-gray-700',   bg: 'bg-gray-50',   border: 'border-gray-200',   icon: '\u25C6' },
}

function UnplannedWorkSection({ unplanned }: { unplanned: UnplannedWork }) {
  const [expandedType, setExpandedType] = useState<string | null>(null)

  const totalHours = unplanned.byType.reduce((sum, t) => sum + t.totalHours, 0)
  const totalStories = unplanned.byType.reduce((sum, t) => sum + t.storyCount, 0)

  // Build monthly table data
  const months = [...new Set(unplanned.monthlyHours.map(m => m.month))].sort().reverse()
  const types = ['feature', 'bug', 'chore'].filter(t => unplanned.byType.some(b => b.storyType === t))

  const monthlyMap = new Map<string, number>()
  unplanned.monthlyHours.forEach(m => {
    monthlyMap.set(`${m.month}:${m.storyType}`, m.hours)
  })

  // Show all story types when any card is expanded, with type icons to distinguish
  const expandedStories = expandedType ? unplanned.stories : []

  // Group stories by month for display (most recent first, "In Progress" at top)
  const groupedStories = useMemo(() => {
    if (!expandedStories.length) return []
    const groups = new Map<string, UnplannedStory[]>()
    for (const story of expandedStories) {
      const key = story.storyMonth || '__in_progress__'
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(story)
    }
    return [...groups.entries()].sort(([a], [b]) => {
      if (a === '__in_progress__') return -1
      if (b === '__in_progress__') return 1
      return b.localeCompare(a)
    })
  }, [expandedStories])

  return (
    <div className="mt-8">
      <div className="flex items-baseline gap-3 mb-4">
        <h2 className="text-lg font-semibold text-gray-900">Unplanned Work</h2>
        <span className="text-xs text-gray-400">{totalStories} stories &middot; {formatHours(totalHours)}</span>
      </div>

      {/* Type summary cards */}
      <div className="grid grid-cols-3 gap-3">
        {['feature', 'bug', 'chore'].map(type => {
          const summary = unplanned.byType.find(b => b.storyType === type)
          const cfg = TYPE_CONFIG[type] || TYPE_CONFIG.chore
          const isExpanded = expandedType === type
          const count = summary?.storyCount || 0

          if (!summary) return (
            <div key={type} className="rounded-lg border border-gray-100 bg-gray-50/50 p-4 opacity-40">
              <div className="flex items-center gap-1.5 text-xs font-medium text-gray-400">
                <span>{cfg.icon}</span> {cfg.label}
              </div>
              <p className="mt-2 text-sm text-gray-300">No stories</p>
            </div>
          )

          return (
            <button
              key={type}
              onClick={() => setExpandedType(isExpanded ? null : type)}
              className={`rounded-lg border p-4 text-left transition-all ${
                isExpanded
                  ? `${cfg.border} ${cfg.bg} ring-1 ring-offset-0 ${cfg.border.replace('border-', 'ring-')}`
                  : 'border-gray-200 bg-white hover:border-gray-300 hover:shadow-sm'
              }`}
            >
              <div className={`flex items-center justify-between`}>
                <div className={`flex items-center gap-1.5 text-xs font-semibold ${isExpanded ? cfg.color : 'text-gray-600'}`}>
                  <span>{cfg.icon}</span> {cfg.label}
                </div>
                <svg
                  className={`w-3.5 h-3.5 text-gray-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                  fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </div>
              <div className="mt-3 space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-[11px] font-medium text-gray-400 w-14">This Mo.</span>
                  <span className="text-sm font-bold text-gray-900">{summary.thisMonthStoryCount}</span>
                  <span className="text-[11px] text-gray-400">stories</span>
                  <span className="text-[11px] text-gray-400">{summary.thisMonthPoints} pts</span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-[11px] font-medium text-gray-400 w-14">Overall</span>
                  <span className="text-sm font-bold text-gray-900">{count}</span>
                  <span className="text-[11px] text-gray-400">stories</span>
                  <span className="text-[11px] text-gray-400">{summary.totalPoints} pts</span>
                </div>
              </div>
              <div className="mt-1.5 flex gap-4 text-xs text-gray-500">
                <span>{formatHours(summary.totalHours)}</span>
                <span className="font-medium text-gray-700">{formatCost(summary.totalHours)}</span>
              </div>
            </button>
          )
        })}
      </div>

      {/* Expanded content */}
      {expandedType && (
        <div className="mt-3 bg-white rounded-lg border border-gray-200 overflow-hidden">
          {/* Monthly breakdown table */}
          {months.length > 0 && (
            <div className="px-5 pt-4 pb-3">
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Monthly Hours</h3>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="text-left pb-2 text-xs font-medium text-gray-400 w-32">Month</th>
                    {types.map(t => (
                      <th key={t} className={`text-right pb-2 text-xs font-medium ${
                        t === expandedType ? (TYPE_CONFIG[t]?.color || 'text-gray-500') : 'text-gray-400'
                      }`}>
                        {TYPE_CONFIG[t]?.label || t}
                      </th>
                    ))}
                    <th className="text-right pb-2 text-xs font-medium text-gray-500">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map(month => {
                    const monthTotal = types.reduce((sum, t) => sum + (monthlyMap.get(`${month}:${t}`) || 0), 0)
                    return (
                      <tr key={month} className="border-b border-gray-50 last:border-0">
                        <td className="py-1.5 text-xs text-gray-600">
                          {format(parseISO(`${month}-01`), 'MMM yyyy')}
                        </td>
                        {types.map(t => {
                          const hrs = monthlyMap.get(`${month}:${t}`) || 0
                          return (
                            <td key={t} className={`py-1.5 text-right text-xs tabular-nums ${
                              hrs > 0 && t === expandedType ? 'font-medium text-gray-900' : 'text-gray-400'
                            }`}>
                              {hrs > 0 ? formatHours(hrs) : '\u2014'}
                            </td>
                          )
                        })}
                        <td className="py-1.5 text-right text-xs font-medium text-gray-700 tabular-nums">
                          {formatHours(monthTotal)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Story list grouped by month */}
          {groupedStories.length > 0 && (
            <div className="border-t border-gray-100">
              <div className="px-5 pt-3 pb-1">
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  All Stories ({expandedStories.length})
                </h3>
              </div>
              {groupedStories.map(([monthKey, stories]) => (
                <div key={monthKey}>
                  <div className="px-5 py-1.5 bg-gray-50 border-t border-gray-100">
                    <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                      {monthKey === '__in_progress__'
                        ? 'In Progress'
                        : format(parseISO(`${monthKey}-01`), 'MMMM yyyy')}
                    </span>
                    <span className="text-[11px] text-gray-400 ml-2">{stories.length} stories</span>
                  </div>
                  <div className="divide-y divide-gray-50">
                    {stories.map(story => (
                      <UnplannedStoryRow key={story.id} story={story} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function UnplannedStoryRow({ story }: { story: UnplannedStory }) {
  const cfg = TYPE_CONFIG[story.storyType] || TYPE_CONFIG.chore
  return (
    <div className="flex items-center gap-3 px-5 py-2.5 hover:bg-gray-50 transition-colors">
      <span className={`text-xs shrink-0 ${cfg.color}`} title={cfg.label}>{cfg.icon}</span>
      <div className="flex-1 min-w-0">
        <a
          href={story.appUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-gray-900 hover:text-indigo-600 truncate block transition-colors"
        >
          {story.name}
        </a>
      </div>
      <StatusBadge state={story.state} type={story.stateType} />
      {story.estimate != null && (
        <span className="text-xs text-gray-400 w-12 text-right shrink-0">{story.estimate} pts</span>
      )}
      <span className="text-sm font-medium text-gray-900 w-16 text-right shrink-0 tabular-nums">
        {story.totalHours > 0 ? formatHours(story.totalHours) : '\u2014'}
      </span>
    </div>
  )
}

// --- QA Rejects Section ---

function QARejectsSection({ groupId, rejectsData, weeklyRejectsFetcher }: { groupId: string; rejectsData: TeamRejects | undefined; weeklyRejectsFetcher: (gid: string) => Promise<TeamWeeklyRejects> }) {
  const [expandedView, setExpandedView] = useState<'thisMonth' | 'total' | null>(null)
  const weeklyQuery = useQuery({
    queryKey: ['teamWeeklyRejects', groupId],
    queryFn: () => weeklyRejectsFetcher(groupId),
    enabled: !!groupId && !!rejectsData && rejectsData.totalRejects > 0,
    staleTime: 5 * 60 * 1000,
  })

  if (!rejectsData) return null
  if (rejectsData.totalRejects === 0 && rejectsData.dataComplete !== false) return null

  // Still scanning and no rejects found yet — show a scanning indicator
  if (rejectsData.totalRejects === 0 && rejectsData.dataComplete === false) {
    return (
      <div className="mt-8">
        <div className="flex items-baseline gap-3 mb-4">
          <h2 className="text-lg font-semibold text-gray-900">QA Rejects</h2>
          <span className="text-xs text-gray-400">
            Scanning stories... ({rejectsData.scannedPercent ?? 0}% complete)
          </span>
        </div>
      </div>
    )
  }

  const showBreakdown = expandedView !== null
  const breakdownLabel = expandedView === 'thisMonth' ? 'This Month' : 'Total'

  return (
    <div className="mt-8">
      <div className="flex items-baseline gap-3 mb-4">
        <h2 className="text-lg font-semibold text-gray-900">QA Rejects</h2>
        <span className="text-xs text-gray-400">Backward state transitions (QA &rarr; In Progress)</span>
        {rejectsData.dataComplete === false && (
          <span className="text-xs text-amber-500">({rejectsData.scannedPercent ?? 0}% scanned)</span>
        )}
      </div>

      {/* Clickable KPI tiles */}
      <div className="grid grid-cols-2 gap-3 max-w-sm">
        <button
          onClick={() => setExpandedView(expandedView === 'thisMonth' ? null : 'thisMonth')}
          className={`rounded-lg border p-4 text-left transition-all ${
            expandedView === 'thisMonth'
              ? 'border-red-300 bg-red-50 ring-1 ring-offset-0 ring-red-300'
              : 'border-red-200 bg-red-50 hover:border-red-300 hover:shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-red-600">This Month</span>
            <svg
              className={`w-3.5 h-3.5 text-red-400 transition-transform ${expandedView === 'thisMonth' ? 'rotate-180' : ''}`}
              fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </div>
          <div className="mt-1 text-xl font-bold text-red-700">
            {rejectsData.thisMonthRejects}
          </div>
        </button>
        <button
          onClick={() => setExpandedView(expandedView === 'total' ? null : 'total')}
          className={`rounded-lg border p-4 text-left transition-all ${
            expandedView === 'total'
              ? 'border-gray-300 bg-white ring-1 ring-offset-0 ring-gray-300'
              : 'border-gray-200 bg-white hover:border-gray-300 hover:shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-gray-500">Total</span>
            <svg
              className={`w-3.5 h-3.5 text-gray-400 transition-transform ${expandedView === 'total' ? 'rotate-180' : ''}`}
              fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </div>
          <div className="mt-1 text-xl font-bold text-gray-900">
            {rejectsData.totalRejects}
          </div>
        </button>
      </div>

      {/* Collapsible epic breakdown — shows different data based on which KPI is expanded */}
      {showBreakdown && (() => {
        const isThisMonth = expandedView === 'thisMonth'
        const epicList = isThisMonth ? rejectsData.thisMonthEpicRejects : rejectsData.epicRejects
        const unplannedCount = isThisMonth ? rejectsData.thisMonthUnplannedRejects : rejectsData.unplannedRejects
        const hasData = epicList.length > 0 || unplannedCount > 0

        if (!hasData) return (
          <div className="mt-3 bg-white rounded-lg border border-gray-200 p-4">
            <p className="text-sm text-gray-400 italic">No rejects {isThisMonth ? 'this month' : ''}</p>
          </div>
        )

        return (
          <div className="mt-3 bg-white rounded-lg border border-gray-200 overflow-hidden">
            <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-100">
              <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                {breakdownLabel} &mdash; Breakdown by Epic
              </h3>
            </div>
            <div className="divide-y divide-gray-100">
              {unplannedCount > 0 && (
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-sm text-gray-500 italic">Unplanned Work (no epic)</span>
                  <span className="text-sm font-medium text-red-600">
                    {unplannedCount} reject{unplannedCount !== 1 ? 's' : ''}
                  </span>
                </div>
              )}
              {epicList.map(er => (
                <div key={er.epicId} className="flex items-center justify-between px-4 py-2.5">
                  <Link
                    to={`/epic/${er.epicId}`}
                    className="text-sm text-gray-900 hover:text-indigo-600 transition-colors"
                  >
                    {er.name}
                  </Link>
                  <span className="text-sm font-medium text-red-600">
                    {er.rejects} reject{er.rejects !== 1 ? 's' : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )
      })()}

      {/* Weekly rejects bar chart */}
      {weeklyQuery.data && weeklyQuery.data.weeklyRejects.length > 0 && (
        <div className="mt-4 bg-white rounded-lg border border-gray-200 p-4">
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Week over Week</h3>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart
              data={weeklyQuery.data.weeklyRejects}
              margin={{ top: 0, right: 20, bottom: 0, left: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="week"
                tick={{ fontSize: 11 }}
                tickFormatter={(v: string) => formatDateShort(v)}
              />
              <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
              <Tooltip
                contentStyle={{ fontSize: 12 }}
                labelFormatter={(v) => `Week of ${formatDateShort(String(v))}`}
              />
              <Bar dataKey="rejects" fill="#ef4444" radius={[4, 4, 0, 0]} name="Rejects" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

// --- Date Range & Duration helpers ---

function DateRangeCell({ epic }: { epic: EpicSummary }) {
  if (!epic.startDate) {
    return (
      <div className="text-xs text-gray-300 italic">No hours logged</div>
    )
  }

  const start = formatDateShort(epic.startDate)
  const end = epic.endDate ? formatDateShort(epic.endDate) : 'Present'
  const duration = epic.endDate ? getDurationDays(epic.startDate, epic.endDate) : null
  const colors = duration ? getDurationColor(duration) : null

  return (
    <div className="flex items-center gap-1.5">
      {/* Calendar icon */}
      <svg className="w-3 h-3 text-gray-300 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
      </svg>
      {/* Date range text */}
      <span className="text-[11px] text-gray-400 tracking-wide">
        {start}
        <span className="mx-1 text-gray-300">&ndash;</span>
        {end}
      </span>
      {/* Duration pill */}
      {duration !== null && colors && (
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded ${colors.bg} ${colors.text} text-[10px] font-semibold leading-none`}>
          <span className={`w-1 h-1 rounded-full ${colors.bar}`} />
          {duration}d
        </span>
      )}
    </div>
  )
}

function EpicRow({ epic, rejects }: { epic: EpicSummary; rejects: number }) {
  const navigate = useNavigate()

  return (
    <div
      className={`flex items-center gap-4 px-4 py-3 hover:bg-gray-50 transition-colors ${
        epic.completed ? 'opacity-60' : ''
      }`}
    >
      {/* Name + Badge */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <button
            onClick={() => navigate(`/epic/${epic.epicId}`)}
            className="text-sm font-semibold text-gray-900 hover:text-indigo-600 truncate text-left transition-colors"
          >
            {epic.name}
          </button>
          <StatusBadge state={epic.state} type={epic.completed ? 'done' : 'started'} />
          {rejects > 0 && (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-100 text-red-700">
              {rejects} reject{rejects !== 1 ? 's' : ''}
            </span>
          )}
        </div>
        {/* Date range inline under the epic name */}
        <div className="mt-0.5">
          <DateRangeCell epic={epic} />
        </div>
      </div>

      {/* Stories */}
      <div className="text-center w-20 shrink-0">
        <p className="text-xs text-gray-500">Stories</p>
        <p className="text-sm font-medium text-gray-900">
          {epic.completedStoryCount}/{epic.storyCount}
        </p>
      </div>

      {/* Points */}
      <div className="text-center w-20 shrink-0">
        <p className="text-xs text-gray-500">Points</p>
        <p className="text-sm font-medium text-gray-900">
          {epic.completedPoints}/{epic.totalPoints}
        </p>
      </div>

      {/* Hours */}
      <div className="text-center w-20 shrink-0">
        <p className="text-xs text-gray-500">Hours</p>
        <p className="text-sm font-medium text-gray-900">{formatHours(epic.totalHours)}</p>
      </div>

      {/* Progress */}
      <div className="w-32 shrink-0">
        {epic.storyCount > 0 && (
          <ProgressBar value={epic.completedStoryCount} max={epic.storyCount} size="sm" showPercent={false} />
        )}
      </div>

      {/* Shortcut link */}
      <a
        href={epic.appUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs text-indigo-500 hover:text-indigo-700 whitespace-nowrap shrink-0"
      >
        Shortcut
      </a>

      {/* Cost: actual vs budget */}
      <div className="text-right w-28 shrink-0">
        <p className="text-xs text-gray-500">Cost</p>
        <div className="flex items-baseline justify-end gap-1">
          <span className={`text-sm font-semibold tabular-nums ${
            epic.estimatedHours != null && epic.totalHours > epic.estimatedHours
              ? 'text-red-600'
              : 'text-gray-900'
          }`}>
            {formatCost(epic.totalHours)}
          </span>
          {epic.estimatedHours != null && (
            <span className="text-[11px] text-gray-400 tabular-nums">
              / {formatCost(epic.estimatedHours)}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
