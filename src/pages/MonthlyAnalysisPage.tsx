import { useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  BarChart, Bar,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts'
import { useMonthlyAnalysis } from '../hooks/useMonthlyAnalysis'
import MetricCard from '../components/common/MetricCard'
import DataTable from '../components/common/DataTable'
import type { Column } from '../components/common/DataTable'
import StatusBadge from '../components/common/StatusBadge'
import { formatHours, formatPercent, formatDateShort } from '../utils/formatters'
import type { MonthlyEpicEstimate } from '../types/reports'

function currentMonth(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function getHoursColor(hrs: number): { bg: string; text: string } {
  if (hrs === 45) return { bg: 'rgba(34, 197, 94, 0.7)', text: 'white' }
  if (hrs > 45) return { bg: 'rgba(239, 68, 68, 0.7)', text: 'white' }
  const ratio = hrs / 45
  return {
    bg: `rgba(234, 179, 8, ${0.15 + ratio * 0.55})`,
    text: ratio > 0.5 ? 'white' : '#92400e',
  }
}

function getPointsColor(pts: number): { bg: string; text: string } {
  if (pts === 0) return { bg: 'transparent', text: '#d1d5db' }
  if (pts >= 15) return { bg: 'rgba(99, 102, 241, 0.8)', text: 'white' }
  if (pts >= 10) return { bg: 'rgba(99, 102, 241, 0.6)', text: 'white' }
  if (pts >= 5) return { bg: 'rgba(99, 102, 241, 0.4)', text: 'white' }
  return { bg: 'rgba(99, 102, 241, 0.2)', text: '#4338ca' }
}

function formatWeekTick(v: string) {
  try { return formatDateShort(v) } catch { return v }
}

// formatWeekLabel removed (unused)

const COLORS = ['#6366f1', '#818cf8', '#a5b4fc', '#c7d2fe', '#4f46e5', '#4338ca', '#e0e7ff']

export default function MonthlyAnalysisPage() {
  const [month, setMonth] = useState(currentMonth)
  const [utilizationMode, setUtilizationMode] = useState<'hours' | 'points'>('hours')
  const { data, isLoading, error } = useMonthlyAnalysis(month)

  const utilization = useMemo(() => {
    if (!data) return { weeks: [] as string[], developers: [] as string[], grid: {} as Record<string, Record<string, number>> }
    const devSet = new Set<string>()
    const weeks: string[] = []
    const grid: Record<string, Record<string, number>> = {}

    for (const w of data.developerWeekly) {
      weeks.push(w.week)
      for (const d of w.developers) {
        devSet.add(d.name)
        if (!grid[d.name]) grid[d.name] = {}
        grid[d.name][w.week] = d.hours
      }
    }
    return { weeks, developers: Array.from(devSet).sort(), grid }
  }, [data])

  const pointsUtilization = useMemo(() => {
    if (!data?.developerWeeklyPoints) return { weeks: [] as string[], developers: [] as string[], grid: {} as Record<string, Record<string, number>> }
    const devSet = new Set<string>()
    const weeks: string[] = []
    const grid: Record<string, Record<string, number>> = {}

    for (const w of data.developerWeeklyPoints) {
      weeks.push(w.week)
      for (const d of w.developers) {
        devSet.add(d.name)
        if (!grid[d.name]) grid[d.name] = {}
        grid[d.name][w.week] = d.points
      }
    }
    return { weeks, developers: Array.from(devSet).sort(), grid }
  }, [data])

  const epicColumns: Column<MonthlyEpicEstimate>[] = [
    {
      key: 'epicName',
      header: 'Epic',
      render: (row) => (
        <Link to={`/epic/${row.epicId}`} className="text-indigo-600 hover:text-indigo-800 font-medium">
          {row.epicName}
        </Link>
      ),
    },
    { key: 'teamName', header: 'Team', render: (row) => row.teamName || '—' },
    { key: 'estimatedHours', header: 'Estimate', render: (row) => row.estimatedHours != null ? formatHours(row.estimatedHours) : '—' },
    { key: 'actualHours', header: 'Actual Hours', render: (row) => <span className="font-medium">{formatHours(row.actualHours)}</span> },
    { key: 'monthlyHours', header: 'Monthly Hours', render: (row) => formatHours(row.monthlyHours) },
    { key: 'state', header: 'Status', render: (row) => <StatusBadge state={row.state} /> },
  ]

  type UnplannedTeam = NonNullable<typeof data>['unplannedByTeam'][number]

  const unplannedColumns: Column<UnplannedTeam>[] = [
    {
      key: 'teamName',
      header: 'Team',
      render: (row) => (
        <Link to={`/team/${row.teamId}`} className="text-indigo-600 hover:text-indigo-800 font-medium">
          {row.teamName}
        </Link>
      ),
    },
    { key: 'hours', header: 'Total Hours', render: (row) => <span className="font-medium">{formatHours(row.hours)}</span> },
    { key: 'storyCount', header: 'Stories', render: (row) => row.storyCount },
    { key: 'bugHours', header: 'Bug Hours', render: (row) => formatHours(row.bugHours) },
    { key: 'featureHours', header: 'Feature Hours', render: (row) => formatHours(row.featureHours) },
    { key: 'choreHours', header: 'Chore Hours', render: (row) => formatHours(row.choreHours) },
  ]

  return (
    <div className="p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Monthly Analysis</h1>
          <p className="mt-1 text-sm text-gray-500">Review hours, estimates, and utilization for a given month.</p>
        </div>
        <input
          type="month"
          value={month}
          onChange={e => setMonth(e.target.value)}
          className="px-3 py-1.5 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      {error && (
        <p className="mt-4 text-sm text-red-600">Failed to load monthly data: {error.message}</p>
      )}

      {isLoading && (
        <div className="mt-6 grid grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="animate-pulse bg-white rounded-lg border border-gray-200 p-5 h-20" />
          ))}
        </div>
      )}

      {data && (
        <>
          {/* KPI Row */}
          <div className="mt-6 grid grid-cols-4 gap-4">
            <MetricCard title="Total Hours" value={formatHours(data.totalHours)} />
            <MetricCard title="Points Completed" value={data.totalPointsCompleted} />
            <MetricCard title="Unplanned Hours" value={formatHours(data.totalUnplannedHours)} />
            <MetricCard
              title="Unplanned %"
              value={formatPercent(data.unplannedPercent)}
              valueColor={data.unplannedPercent > 30 ? 'text-red-600' : undefined}
            />
          </div>

          {/* Team Hours Column Chart */}
          <div className="mt-8">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Hours by Team</h2>
            {data.teamHours.length > 0 ? (
              <div className="bg-white rounded-lg border border-gray-200 p-4">
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={data.teamHours} margin={{ top: 0, right: 20, bottom: 0, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="teamName" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(v) => formatHours(v as number)} contentStyle={{ fontSize: 12 }} />
                    <Bar dataKey="hours" fill={COLORS[0]} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-sm text-gray-400">No team data for this month.</p>
            )}
          </div>

          {/* Developer Utilization Heatmap */}
          {utilization.developers.length > 0 && (() => {
            const isPoints = utilizationMode === 'points'
            const activeData = isPoints ? pointsUtilization : utilization
            return (
            <div className="mt-8">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold text-gray-900">Developer Utilization</h2>
                <div className="inline-flex rounded-md border border-gray-300 text-xs">
                  <button
                    onClick={() => setUtilizationMode('hours')}
                    className={`px-3 py-1.5 rounded-l-md font-medium transition-colors ${
                      !isPoints ? 'bg-indigo-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    Hours
                  </button>
                  <button
                    onClick={() => setUtilizationMode('points')}
                    className={`px-3 py-1.5 rounded-r-md font-medium transition-colors ${
                      isPoints ? 'bg-indigo-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    Points
                  </button>
                </div>
              </div>
              <div className="bg-white rounded-lg border border-gray-200 p-4 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr>
                      <th className="py-2 px-3 text-left font-medium text-gray-500 sticky left-0 bg-white">Developer</th>
                      {activeData.weeks.map(w => (
                        <th key={w} className="py-2 px-2 text-center font-medium text-gray-500 whitespace-nowrap">
                          {formatWeekTick(w)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeData.developers.map(dev => (
                      <tr key={dev} className="border-t border-gray-100">
                        <td className="py-2 px-3 sticky left-0 bg-white">
                          <Link to={`/developer/${encodeURIComponent(dev)}`} className="text-indigo-600 hover:text-indigo-800">
                            {dev}
                          </Link>
                        </td>
                        {activeData.weeks.map(w => {
                          const val = activeData.grid[dev]?.[w] || 0
                          const color = isPoints ? getPointsColor(val) : getHoursColor(val)
                          return (
                            <td key={w} className="py-2 px-2 text-center">
                              {val > 0 ? (
                                <span
                                  className="inline-block w-full rounded px-1 py-0.5 text-xs font-medium"
                                  style={{ backgroundColor: color.bg, color: color.text }}
                                >
                                  {isPoints ? val : formatHours(val)}
                                </span>
                              ) : (
                                <span className="text-gray-200">&mdash;</span>
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            )
          })()}

          {/* Estimate vs Actual Table */}
          <div className="mt-8">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Estimate vs Actual</h2>
            {data.epicEstimates.length > 0 ? (
              <div className="bg-white rounded-lg border border-gray-200 p-4">
                <DataTable columns={epicColumns} data={data.epicEstimates} compact />
              </div>
            ) : (
              <p className="text-sm text-gray-400">No epics with hours this month.</p>
            )}
          </div>

          {/* Unplanned Work by Team */}
          <div className="mt-8">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Unplanned Work by Team</h2>
            {data.unplannedByTeam.length > 0 ? (
              <div className="bg-white rounded-lg border border-gray-200 p-4">
                <DataTable columns={unplannedColumns} data={data.unplannedByTeam} compact />
              </div>
            ) : (
              <p className="text-sm text-gray-400">No unplanned work this month.</p>
            )}
          </div>
        </>
      )}
    </div>
  )
}
