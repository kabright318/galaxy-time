import { useNavigate } from 'react-router-dom'
import StatusBadge from '../common/StatusBadge'
import ProgressBar from '../common/ProgressBar'
import { formatHours } from '../../utils/formatters'
import type { EpicSummary } from '../../types/reports'

interface EpicCardProps {
  epic: EpicSummary
}

export default function EpicCard({ epic }: EpicCardProps) {
  const navigate = useNavigate()

  return (
    <div
      className={`bg-white rounded-lg border border-gray-200 p-5 hover:border-indigo-300 hover:shadow-sm transition-all ${
        epic.completed ? 'opacity-60' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          onClick={() => navigate(`/epic/${epic.epicId}`)}
          className="text-left text-sm font-semibold text-gray-900 hover:text-indigo-600 transition-colors"
        >
          {epic.name}
        </button>
        <StatusBadge state={epic.state} type={epic.completed ? 'done' : 'started'} />
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <div>
          <p className="text-gray-500">Stories</p>
          <p className="font-medium text-gray-900">
            {epic.completedStoryCount}/{epic.storyCount}
          </p>
        </div>
        <div>
          <p className="text-gray-500">Points</p>
          <p className="font-medium text-gray-900">
            {epic.completedPoints}/{epic.totalPoints}
          </p>
        </div>
        <div>
          <p className="text-gray-500">Hours</p>
          <p className="font-medium text-gray-900">{formatHours(epic.totalHours)}</p>
        </div>
      </div>

      {epic.storyCount > 0 && (
        <div className="mt-3">
          <ProgressBar value={epic.completedStoryCount} max={epic.storyCount} size="sm" showPercent={false} />
        </div>
      )}

      {epic.estimatedHours != null && epic.estimatedHours > 0 && (
        <div className="mt-2">
          <ProgressBar value={epic.totalHours} max={epic.estimatedHours} size="sm" label={`${formatHours(epic.totalHours)} / ${formatHours(epic.estimatedHours)} est`} />
        </div>
      )}

      <a
        href={epic.appUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 inline-block text-xs text-indigo-500 hover:text-indigo-700"
        onClick={e => e.stopPropagation()}
      >
        View in Shortcut
      </a>
    </div>
  )
}
