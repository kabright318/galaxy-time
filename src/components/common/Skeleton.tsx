interface SkeletonProps {
  className?: string
}

export function SkeletonLine({ className = '' }: SkeletonProps) {
  return <div className={`h-4 bg-gray-200 rounded animate-pulse ${className}`} />
}

export function SkeletonCard({ className = '' }: SkeletonProps) {
  return (
    <div className={`bg-white rounded-lg border border-gray-200 p-5 animate-pulse ${className}`}>
      <div className="h-3 w-20 bg-gray-200 rounded" />
      <div className="h-7 w-16 bg-gray-200 rounded mt-2" />
    </div>
  )
}

export function SkeletonTable({ rows = 5, cols = 4, className = '' }: SkeletonProps & { rows?: number; cols?: number }) {
  return (
    <div className={`bg-white rounded-lg border border-gray-200 overflow-hidden animate-pulse ${className}`}>
      <div className="border-b border-gray-200 bg-gray-50 p-3 flex gap-4">
        {[...Array(cols)].map((_, i) => (
          <div key={i} className="h-3 bg-gray-200 rounded flex-1" />
        ))}
      </div>
      {[...Array(rows)].map((_, i) => (
        <div key={i} className="p-3 flex gap-4 border-b border-gray-100 last:border-0">
          {[...Array(cols)].map((_, j) => (
            <div key={j} className="h-3 bg-gray-100 rounded flex-1" />
          ))}
        </div>
      ))}
    </div>
  )
}

export function SkeletonPage({ title = true }: { title?: boolean }) {
  return (
    <div className="p-6 animate-pulse">
      {title && (
        <>
          <div className="h-7 w-40 bg-gray-200 rounded" />
          <div className="h-4 w-64 bg-gray-100 rounded mt-2" />
        </>
      )}
      <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[...Array(4)].map((_, i) => (
          <SkeletonCard key={i} />
        ))}
      </div>
      <div className="mt-8">
        <SkeletonTable />
      </div>
    </div>
  )
}
