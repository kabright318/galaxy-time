import { Link } from 'react-router-dom'
import DataTable from '../common/DataTable'
import type { Column } from '../common/DataTable'
import StatusBadge from '../common/StatusBadge'
import { formatHours } from '../../utils/formatters'
import type { StoryReport } from '../../types/reports'

interface StoryTableProps {
  stories: StoryReport[]
  onRowClick?: (story: StoryReport) => void
}

const storyTypeLabel: Record<string, string> = {
  feature: 'Feature',
  bug: 'Bug',
  chore: 'Chore',
}

export default function StoryTable({ stories, onRowClick }: StoryTableProps) {
  const columns: Column<StoryReport>[] = [
    {
      key: 'storyId',
      header: 'ID',
      render: (row) => (
        <a
          href={row.appUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-indigo-600 hover:text-indigo-800 font-mono text-xs"
        >
          #{row.storyId}
        </a>
      ),
      className: 'w-20',
    },
    {
      key: 'name',
      header: 'Story',
      render: (row) => (
        <span className={row.totalHours === 0 ? 'text-gray-400' : ''}>
          {row.name}
        </span>
      ),
    },
    {
      key: 'state',
      header: 'Status',
      render: (row) => <StatusBadge state={row.state} type={row.stateType} />,
      className: 'w-28',
    },
    {
      key: 'storyType',
      header: 'Type',
      render: (row) => (
        <span className="text-xs text-gray-500">{storyTypeLabel[row.storyType] || row.storyType}</span>
      ),
      className: 'w-20',
    },
    {
      key: 'points',
      header: 'Points',
      render: (row) => (
        <span className={row.points == null ? 'text-gray-300' : 'text-gray-700'}>
          {row.points ?? '—'}
        </span>
      ),
      className: 'w-16',
    },
    {
      key: 'totalHours',
      header: 'Hours',
      render: (row) => {
        const isOverHours = row.points != null && row.points > 0 && row.totalHours > row.points * 2
        return (
          <span className={row.totalHours === 0 ? 'text-gray-300' : isOverHours ? 'font-semibold text-red-600' : 'font-medium text-gray-900'}>
            {row.totalHours === 0 ? '—' : formatHours(row.totalHours)}
          </span>
        )
      },
      className: 'w-20',
    },
    {
      key: 'developers',
      header: 'Developers',
      sortable: false,
      render: (row) =>
        row.developerHours.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {row.developerHours.map(d => (
              <Link
                key={d.name}
                to={`/developer/${encodeURIComponent(d.name)}`}
                className="text-xs text-indigo-600 hover:text-indigo-800"
              >
                {d.name}
              </Link>
            ))}
          </div>
        ) : (
          <span className="text-gray-300">—</span>
        ),
    },
  ]

  const getRowClassName = (row: StoryReport) => {
    if (row.points != null && row.points > 0 && row.totalHours > row.points * 2) {
      return 'bg-red-50/60'
    }
    return ''
  }

  return <DataTable columns={columns} data={stories} onRowClick={onRowClick} rowClassName={getRowClassName} emptyMessage="No stories found for this epic." compact />
}
