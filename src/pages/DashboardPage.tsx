import { useNavigate } from 'react-router-dom'
import { useDashboard } from '../hooks/useDashboard'
import MetricCard from '../components/common/MetricCard'
import { formatHours, formatDate } from '../utils/formatters'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts'
import type { TeamSummary } from '../types/reports'
import type { CsvUpload } from '../types/csv'

export default function DashboardPage() {
  const { data, isLoading, error } = useDashboard()
  const navigate = useNavigate()

  if (isLoading) return <DashboardSkeleton />

  if (error) {
    return (
      <div className="p-6">
        <p className="text-sm text-red-600">Failed to load dashboard: {error.message}</p>
      </div>
    )
  }

  if (!data) return null

  const hasData = data.totalHours > 0 || data.teams.length > 0

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
      <p className="mt-1 text-sm text-gray-500">Overview of all tracked time and projects.</p>

      {!hasData ? (
        <EmptyState />
      ) : (
        <>
          {/* Metric cards */}
          <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard title="Total Hours" value={formatHours(data.totalHours)} />
            <MetricCard title="Hours This Week" value={formatHours(data.hoursThisWeek)} />
            <MetricCard title="Active Epics" value={data.activeEpics} />
            <MetricCard title="Active Developers" value={data.activeDevelopers} />
          </div>

          {/* Monthly hours chart */}
          {data.monthlyHours.length > 0 && (
            <div className="mt-8">
              <h2 className="text-lg font-semibold text-gray-900 mb-4">Hours per Month</h2>
              <div className="bg-white rounded-lg border border-gray-200 p-5">
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={data.monthlyHours.map(m => ({
                    month: formatMonth(m.month),
                    hours: Math.round(m.hours * 100) / 100,
                  }))}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(value) => [formatHours(value as number), 'Hours']} />
                    <Bar dataKey="hours" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Team cards */}
          {data.teams.length > 0 && (
            <div className="mt-8">
              <h2 className="text-lg font-semibold text-gray-900 mb-4">Teams</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {data.teams.map(team => (
                  <TeamCard key={team.groupId} team={team} onClick={() => navigate(`/team/${team.groupId}`)} />
                ))}
              </div>
            </div>
          )}

          {/* Recent uploads */}
          {data.recentUploads.length > 0 && (
            <div className="mt-8">
              <h2 className="text-lg font-semibold text-gray-900 mb-4">Recent Uploads</h2>
              <RecentUploads uploads={data.recentUploads} />
            </div>
          )}
        </>
      )}
    </div>
  )
}

function TeamCard({ team, onClick }: { team: TeamSummary; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="text-left w-full bg-white rounded-lg border border-gray-200 p-5 hover:border-indigo-300 hover:shadow-sm transition-all"
    >
      <h3 className="text-sm font-semibold text-gray-900">{team.name}</h3>
      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <div>
          <p className="text-gray-500">Epics</p>
          <p className="font-medium text-gray-900">{team.activeEpics}</p>
        </div>
        <div>
          <p className="text-gray-500">Total</p>
          <p className="font-medium text-gray-900">{formatHours(team.totalHours)}</p>
        </div>
        <div>
          <p className="text-gray-500">This week</p>
          <p className="font-medium text-gray-900">{formatHours(team.hoursThisWeek)}</p>
        </div>
      </div>
      {team.topEpic && (
        <p className="mt-3 text-xs text-gray-500 truncate">
          Top epic: <span className="text-gray-700">{team.topEpic.name}</span>{' '}
          <span className="text-gray-400">({formatHours(team.topEpic.hours)})</span>
        </p>
      )}
      {team.activeEpics > 0 && (
        <p className="mt-1 text-xs text-gray-400">
          {team.estimatedEpicCount}/{team.activeEpics} epics estimated
        </p>
      )}
    </button>
  )
}

function RecentUploads({ uploads }: { uploads: CsvUpload[] }) {
  return (
    <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-gray-200 bg-gray-50">
            <th className="py-2 px-4 text-left text-xs font-medium text-gray-500">File</th>
            <th className="py-2 px-4 text-left text-xs font-medium text-gray-500">Date Range</th>
            <th className="py-2 px-4 text-left text-xs font-medium text-gray-500">Rows</th>
            <th className="py-2 px-4 text-left text-xs font-medium text-gray-500">Uploaded</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {uploads.map(u => (
            <tr key={u.id}>
              <td className="py-2 px-4 text-gray-700">{u.filename}</td>
              <td className="py-2 px-4 text-gray-500 text-xs">
                {u.week_start_date && u.week_end_date
                  ? `${u.week_start_date} — ${u.week_end_date}`
                  : '—'}
              </td>
              <td className="py-2 px-4 text-gray-700">{u.row_count}</td>
              <td className="py-2 px-4 text-gray-500 text-xs">{formatDate(u.uploaded_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function EmptyState() {
  return (
    <div className="mt-12 text-center">
      <svg className="w-12 h-12 mx-auto text-gray-300 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
      <h3 className="text-sm font-medium text-gray-900">No data yet</h3>
      <p className="mt-1 text-sm text-gray-500">Upload a CSV file and sync with Shortcut to get started.</p>
    </div>
  )
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatMonth(ym: string): string {
  const [year, month] = ym.split('-')
  return `${MONTH_NAMES[parseInt(month, 10) - 1]} ${year}`
}

function DashboardSkeleton() {
  return (
    <div className="p-6 animate-pulse">
      <div className="h-7 w-40 bg-gray-200 rounded" />
      <div className="h-4 w-64 bg-gray-100 rounded mt-2" />
      <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="bg-white rounded-lg border border-gray-200 p-5">
            <div className="h-3 w-20 bg-gray-200 rounded" />
            <div className="h-7 w-16 bg-gray-200 rounded mt-2" />
          </div>
        ))}
      </div>
      <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="bg-white rounded-lg border border-gray-200 p-5 h-32" />
        ))}
      </div>
    </div>
  )
}
