interface StatusBadgeProps {
  state: string
  type?: 'backlog' | 'unstarted' | 'started' | 'done' | string
}

const colorMap: Record<string, string> = {
  backlog: 'bg-gray-100 text-gray-600',
  unstarted: 'bg-gray-100 text-gray-600',
  started: 'bg-blue-100 text-blue-700',
  'in progress': 'bg-blue-100 text-blue-700',
  done: 'bg-emerald-100 text-emerald-700',
  completed: 'bg-emerald-100 text-emerald-700',
  'to do': 'bg-gray-100 text-gray-600',
}

export default function StatusBadge({ state, type }: StatusBadgeProps) {
  const key = type || state.toLowerCase()
  const colors = colorMap[key] || 'bg-gray-100 text-gray-600'

  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${colors}`}>
      {state}
    </span>
  )
}
