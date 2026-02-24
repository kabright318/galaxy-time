interface ProgressBarProps {
  value: number
  max: number
  label?: string
  showPercent?: boolean
  size?: 'sm' | 'md'
}

export default function ProgressBar({
  value,
  max,
  label,
  showPercent = true,
  size = 'md',
}: ProgressBarProps) {
  const percent = max > 0 ? Math.min((value / max) * 100, 100) : 0
  const overBudget = max > 0 && value > max

  let barColor = 'bg-emerald-500'
  if (percent >= 90 || overBudget) barColor = 'bg-red-500'
  else if (percent >= 70) barColor = 'bg-amber-500'

  const h = size === 'sm' ? 'h-1.5' : 'h-2.5'

  return (
    <div>
      {(label || showPercent) && (
        <div className="flex justify-between items-center mb-1">
          {label && <span className="text-xs text-gray-500">{label}</span>}
          {showPercent && (
            <span className={`text-xs font-medium ${overBudget ? 'text-red-600' : 'text-gray-600'}`}>
              {Math.round(percent)}%
            </span>
          )}
        </div>
      )}
      <div className={`w-full ${h} bg-gray-200 rounded-full overflow-hidden`}>
        <div
          className={`${h} ${barColor} rounded-full transition-all duration-300`}
          style={{ width: `${Math.min(percent, 100)}%` }}
        />
      </div>
    </div>
  )
}
