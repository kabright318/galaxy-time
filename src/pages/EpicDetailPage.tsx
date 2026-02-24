import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { useEpicReport } from '../hooks/useEpicReport'
import { getEpicRejects } from '../api/client'
import StatusBadge from '../components/common/StatusBadge'
import MetricCard from '../components/common/MetricCard'
import ProgressBar from '../components/common/ProgressBar'
import StoryTable from '../components/epic/StoryTable'
import StoryTimelineSidebar from '../components/epic/StoryTimelineSidebar'
import EpicEstimate from '../components/epic/EpicEstimate'
import UsageTab from '../components/epic/UsageTab'
import { formatHours, formatDate, formatCost } from '../utils/formatters'
import type { StoryReport } from '../types/reports'

export default function EpicDetailPage() {
  const { epicId } = useParams()
  const { data, isLoading, error } = useEpicReport(Number(epicId) || 0)
  const [selectedStory, setSelectedStory] = useState<StoryReport | null>(null)
  const [tab, setTab] = useState<'overview' | 'usage'>('overview')
  const rejectsQuery = useQuery({
    queryKey: ['epicRejects', epicId],
    queryFn: () => getEpicRejects(Number(epicId)),
    enabled: !!epicId,
    staleTime: 5 * 60 * 1000,
  })

  if (isLoading) return <EpicSkeleton />

  if (error) {
    return (
      <div className="p-6">
        <p className="text-sm text-red-600">Failed to load epic: {error.message}</p>
      </div>
    )
  }

  if (!data) return null

  return (
    <div className="p-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-gray-900">{data.name}</h1>
            <StatusBadge state={data.state} type={data.completed ? 'done' : 'started'} />
          </div>
          <div className="mt-1 flex items-center gap-4 text-sm text-gray-500">
            {data.deadline && <span>Deadline: {formatDate(data.deadline)}</span>}
            <EpicEstimate epicId={data.epicId} currentEstimate={data.estimatedHours} />
            <a
              href={data.appUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-indigo-500 hover:text-indigo-700"
            >
              View in Shortcut
            </a>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-4 flex gap-1 border-b border-gray-200">
        <button
          onClick={() => setTab('overview')}
          className={`px-4 py-2 text-sm font-medium transition-colors ${
            tab === 'overview'
              ? 'text-indigo-600 border-b-2 border-indigo-600'
              : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Overview
        </button>
        <button
          onClick={() => setTab('usage')}
          className={`px-4 py-2 text-sm font-medium transition-colors ${
            tab === 'usage'
              ? 'text-indigo-600 border-b-2 border-indigo-600'
              : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          Usage
        </button>
      </div>

      {tab === 'usage' && <UsageTab epicId={data.epicId} />}

      {tab === 'overview' && <>
      {/* Budget vs Actual */}
      {(() => {
        const actualCost = data.totalHours * 24
        const budgetCost = data.estimatedHours != null ? data.estimatedHours * 24 : null
        const isOverBudget = budgetCost != null && actualCost > budgetCost
        const variance = budgetCost != null ? actualCost - budgetCost : null

        return (
          <div className={`mt-4 rounded-lg border px-5 py-4 ${
            isOverBudget ? 'border-red-200 bg-red-50' : 'border-gray-200 bg-white'
          }`}>
            <div className="flex items-center gap-8">
              {/* Actual */}
              <div>
                <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">Actual</p>
                <p className={`text-2xl font-bold tabular-nums ${isOverBudget ? 'text-red-600' : 'text-gray-900'}`}>
                  {formatCost(data.totalHours)}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">{formatHours(data.totalHours)}</p>
              </div>
              {/* Budget */}
              {budgetCost != null && (
                <>
                  <div className="h-10 w-px bg-gray-200" />
                  <div>
                    <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">Budget</p>
                    <p className="text-2xl font-bold text-gray-900 tabular-nums">
                      {formatCost(data.estimatedHours!)}
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5">{formatHours(data.estimatedHours!)} estimated</p>
                  </div>
                  <div className="h-10 w-px bg-gray-200" />
                  {/* Variance */}
                  <div>
                    <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">Variance</p>
                    <p className={`text-2xl font-bold tabular-nums ${
                      isOverBudget ? 'text-red-600' : 'text-emerald-600'
                    }`}>
                      {variance! > 0 ? '+' : '-'}${Math.abs(Math.round(variance!)).toLocaleString('en-US')}
                    </p>
                    <p className={`text-xs mt-0.5 ${isOverBudget ? 'text-red-500' : 'text-emerald-500'}`}>
                      {isOverBudget ? 'Over budget' : 'Under budget'}
                    </p>
                  </div>
                </>
              )}
            </div>
            {/* Progress bar */}
            {data.estimatedHours != null && data.estimatedHours > 0 && (
              <div className="mt-3">
                <ProgressBar
                  value={data.totalHours}
                  max={data.estimatedHours}
                  label={`${formatHours(data.totalHours)} of ${formatHours(data.estimatedHours)} estimated`}
                />
              </div>
            )}
          </div>
        )
      })()}

      {/* Summary metrics */}
      <div className="mt-6 grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
        <MetricCard title="Total Hours" value={formatHours(data.totalHours)} />
        <MetricCard title="Actual Cost" value={formatCost(data.totalHours)} />
        <MetricCard title="Stories" value={`${data.completedStoryCount}/${data.storyCount}`} />
        <MetricCard title="Points" value={data.totalPoints} />
        {data.hoursPerPoint && (
          <MetricCard title="Hours/Point" value={data.hoursPerPoint.toFixed(1)} />
        )}
        <MetricCard title="Developers" value={data.developerBreakdown.length} />
        {rejectsQuery.data && (
          <MetricCard
            title="QA Rejects"
            value={rejectsQuery.data.totalRejects}
            valueColor={rejectsQuery.data.totalRejects > 0 ? 'text-red-600' : undefined}
          />
        )}
        {rejectsQuery.isLoading && (
          <div className="bg-white rounded-lg border border-gray-200 p-5 animate-pulse">
            <div className="h-3 w-16 bg-gray-200 rounded" />
            <div className="h-7 w-12 bg-gray-200 rounded mt-2" />
          </div>
        )}
        {rejectsQuery.isError && (
          <MetricCard title="QA Rejects" value="--" />
        )}
      </div>

      {/* Story table */}
      <div className="mt-8">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Stories ({data.storyCount})</h2>
        <div className="bg-white rounded-lg border border-gray-200 p-4">
          <StoryTable stories={data.stories} onRowClick={(story) => setSelectedStory(story)} />
        </div>
      </div>

      {/* QA Rejects breakdown */}
      {rejectsQuery.data && rejectsQuery.data.storyRejects.length > 0 && (
        <div className="mt-8">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            QA Rejects ({rejectsQuery.data.totalRejects})
          </h2>
          <div className="bg-white rounded-lg border border-red-200 divide-y divide-red-50">
            {rejectsQuery.data.storyRejects.map(s => (
              <div key={s.storyId} className="flex items-center justify-between px-4 py-2.5 hover:bg-red-50/50 transition-colors">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs text-gray-400 font-mono shrink-0">#{s.storyId}</span>
                  <span className="text-sm text-gray-900 truncate">{s.name}</span>
                </div>
                <span className="text-sm font-semibold text-red-600 shrink-0 ml-4 tabular-nums">
                  {s.rejects} {s.rejects === 1 ? 'reject' : 'rejects'}
                </span>
              </div>
            ))}
          </div>
          {rejectsQuery.data.error && (
            <p className="mt-2 text-xs text-amber-600">{rejectsQuery.data.error}</p>
          )}
        </div>
      )}

      {/* Weekly trend */}
      {data.weeklyHours.length > 0 && (
        <div className="mt-8">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Weekly Hours</h2>
          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={data.weeklyHours} margin={{ top: 0, right: 20, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="week"
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v: string) => {
                    try {
                      const d = new Date(v)
                      return `${d.getMonth() + 1}/${d.getDate()}`
                    } catch {
                      return v
                    }
                  }}
                />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip
                  formatter={(value) => [formatHours(value as number), 'Hours']}
                  labelFormatter={(label) => {
                    try { return `Week of ${formatDate(String(label))}` } catch { return String(label) }
                  }}
                  contentStyle={{ fontSize: 12 }}
                />
                <Bar dataKey="hours" fill="#818cf8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      </>}

      {/* Story timeline sidebar */}
      <StoryTimelineSidebar
        story={selectedStory}
        onClose={() => setSelectedStory(null)}
      />
    </div>
  )
}

function EpicSkeleton() {
  return (
    <div className="p-6 animate-pulse">
      <div className="h-7 w-64 bg-gray-200 rounded" />
      <div className="h-4 w-40 bg-gray-100 rounded mt-2" />
      <div className="mt-6 grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="bg-white rounded-lg border border-gray-200 p-5">
            <div className="h-3 w-16 bg-gray-200 rounded" />
            <div className="h-7 w-12 bg-gray-200 rounded mt-2" />
          </div>
        ))}
      </div>
      <div className="mt-8 bg-white rounded-lg border border-gray-200 p-4 h-64" />
    </div>
  )
}
