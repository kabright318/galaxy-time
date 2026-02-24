interface MetricCardProps {
  title: string
  value: string | number
  subtitle?: string
  valueColor?: string
}

export default function MetricCard({ title, value, subtitle, valueColor }: MetricCardProps) {
  return (
    <div className="bg-white rounded-lg border border-gray-200 p-5">
      <p className="text-sm font-medium text-gray-500">{title}</p>
      <p className={`mt-1 text-2xl font-bold ${valueColor || 'text-gray-900'}`}>{value}</p>
      {subtitle && <p className="mt-1 text-xs text-gray-400">{subtitle}</p>}
    </div>
  )
}
