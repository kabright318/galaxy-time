import { useParams } from 'react-router-dom'
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import { useDeveloper } from '../hooks/useDeveloper'
import MetricCard from '../components/common/MetricCard'
import DataTable from '../components/common/DataTable'
import type { Column } from '../components/common/DataTable'
import { formatHours, formatDate } from '../utils/formatters'

const COLORS = ['#6366f1', '#818cf8', '#a5b4fc', '#c7d2fe', '#e0e7ff', '#4f46e5', '#4338ca']

export default function DeveloperViewPage() {
  const { name } = useParams()
  const decodedName = decodeURIComponent(name || '')
  const { data, isLoading, error } = useDeveloper(decodedName)

  if (isLoading) return <DevSkeleton />

  if (error) {
    return (
      <div className="p-6">
        <p className="text-sm text-red-600">Failed to load developer: {error.message}</p>
      </div>
    )
  }

  if (!data) return null

  const epicColumns: Column<(typeof data.epicBreakdown)[0]>[] = [
    {
      key: 'epicName',
      header: 'Epic',
      render: (row) => <span className="font-medium text-gray-900">{row.epicName}</span>,
    },
    { key: 'teamName', header: 'Team' },
    {
      key: 'hours',
      header: 'Hours',
      render: (row) => formatHours(row.hours),
    },
    { key: 'storiesTouched', header: 'Stories' },
    {
      key: 'dateRange',
      header: 'Date Range',
      render: (row) => (
        <span className="text-xs text-gray-500">
          {formatDate(row.dateRange.start)} — {formatDate(row.dateRange.end)}
        </span>
      ),
    },
  ]

  const storyColumns: Column<(typeof data.storyDetails)[0]>[] = [
    {
      key: 'date',
      header: 'Date',
      render: (row) => <span className="whitespace-nowrap">{formatDate(row.date)}</span>,
    },
    {
      key: 'storyId',
      header: 'Story',
      render: (row) => <span className="font-mono text-xs">#{row.storyId}</span>,
    },
    {
      key: 'storyName',
      header: 'Name',
      render: (row) => <span className="max-w-[200px] truncate block">{row.storyName || '—'}</span>,
    },
    { key: 'epicName', header: 'Epic', render: (row) => row.epicName || '—' },
    { key: 'teamName', header: 'Team', render: (row) => row.teamName || '—' },
    {
      key: 'hours',
      header: 'Hours',
      render: (row) => <span className="font-medium">{formatHours(row.hours)}</span>,
    },
  ]

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-gray-900">{data.name}</h1>

      {/* Metric cards */}
      <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Total Hours" value={formatHours(data.totalHours)} />
        <MetricCard title="This Week" value={formatHours(data.hoursThisWeek)} />
        <MetricCard title="This Month" value={formatHours(data.hoursThisMonth)} />
        <MetricCard title="Teams" value={data.hoursByTeam.length} />
      </div>

      {/* Hours by team pie chart + epic table */}
      <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-6">
        {data.hoursByTeam.length > 0 && (
          <div>
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Hours by Team</h2>
            <div className="bg-white rounded-lg border border-gray-200 p-4">
              <ResponsiveContainer width="100%" height={250}>
                <PieChart>
                  <Pie
                    data={data.hoursByTeam}
                    dataKey="hours"
                    nameKey="teamName"
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={90}
                    paddingAngle={2}
                  >
                    {data.hoursByTeam.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => formatHours(value as number)} />
                  <Legend
                    formatter={(value: string, entry: any) => (
                      <span className="text-xs text-gray-700">{value} ({formatHours(entry.payload.hours)})</span>
                    )}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {data.epicBreakdown.length > 0 && (
          <div>
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Epic Breakdown</h2>
            <div className="bg-white rounded-lg border border-gray-200 p-4">
              <DataTable columns={epicColumns} data={data.epicBreakdown} compact />
            </div>
          </div>
        )}
      </div>

      {/* Story details */}
      {data.storyDetails.length > 0 && (
        <div className="mt-8">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Story Details ({data.storyDetails.length})
          </h2>
          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <DataTable columns={storyColumns} data={data.storyDetails} compact />
          </div>
        </div>
      )}
    </div>
  )
}

function DevSkeleton() {
  return (
    <div className="p-6 animate-pulse">
      <div className="h-7 w-48 bg-gray-200 rounded" />
      <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="bg-white rounded-lg border border-gray-200 p-5">
            <div className="h-3 w-16 bg-gray-200 rounded" />
            <div className="h-7 w-12 bg-gray-200 rounded mt-2" />
          </div>
        ))}
      </div>
      <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-lg border border-gray-200 p-4 h-64" />
        <div className="bg-white rounded-lg border border-gray-200 p-4 h-64" />
      </div>
    </div>
  )
}
