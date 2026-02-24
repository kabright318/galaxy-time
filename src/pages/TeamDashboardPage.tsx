import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useTeamReport } from '../hooks/useTeamReport'
import { getTeamRejects, getTeamWeeklyRejects } from '../api/client'
import TeamDashboardContent from '../components/team/TeamDashboardContent'

export default function TeamDashboardPage() {
  const { groupId } = useParams()
  const { data, isLoading, error } = useTeamReport(groupId || '')
  const rejectsQuery = useQuery({
    queryKey: ['teamRejects', groupId],
    queryFn: () => getTeamRejects(groupId || ''),
    enabled: !!groupId,
    staleTime: 5 * 60 * 1000,
  })

  if (isLoading) return <TeamSkeleton />

  if (error) {
    return (
      <div className="p-6">
        <p className="text-sm text-red-600">Failed to load team: {error.message}</p>
      </div>
    )
  }

  if (!data) return null

  return (
    <TeamDashboardContent
      data={data}
      rejectsData={rejectsQuery.data}
      groupId={groupId!}
      rejectsFetcher={(gid) => getTeamRejects(gid)}
      weeklyRejectsFetcher={(gid) => getTeamWeeklyRejects(gid)}
    />
  )
}

export function TeamSkeleton() {
  return (
    <div className="p-6 animate-pulse">
      <div className="h-7 w-48 bg-gray-200 rounded" />
      <div className="h-4 w-32 bg-gray-100 rounded mt-2" />
      {/* Chart skeleton */}
      <div className="mt-6 bg-white rounded-lg border border-gray-200 p-4 h-[340px]" />
      {/* Epic row skeletons */}
      <div className="mt-8">
        <div className="h-5 w-24 bg-gray-200 rounded mb-4" />
        <div className="bg-white rounded-lg border border-gray-200 divide-y divide-gray-100">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="flex items-center gap-4 px-4 py-3">
              <div className="flex-1 h-4 bg-gray-100 rounded" />
              <div className="w-16 h-4 bg-gray-100 rounded" />
              <div className="w-16 h-4 bg-gray-100 rounded" />
              <div className="w-16 h-4 bg-gray-100 rounded" />
              <div className="w-32 h-2 bg-gray-100 rounded" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
