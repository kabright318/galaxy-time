import { useQuery } from '@tanstack/react-query'
import { useAllTeamsReport } from '../hooks/useTeamReport'
import { getAllTeamsRejects, getAllTeamsWeeklyRejects } from '../api/client'
import TeamDashboardContent from '../components/team/TeamDashboardContent'
import { TeamSkeleton } from './TeamDashboardPage'

export default function AllTeamsPage() {
  const { data, isLoading, error } = useAllTeamsReport()
  const rejectsQuery = useQuery({
    queryKey: ['allTeamsRejects'],
    queryFn: getAllTeamsRejects,
    staleTime: 5 * 60 * 1000,
  })

  if (isLoading) return <TeamSkeleton />

  if (error) {
    return (
      <div className="p-6">
        <p className="text-sm text-red-600">Failed to load all teams: {error.message}</p>
      </div>
    )
  }

  if (!data) return null

  return (
    <TeamDashboardContent
      data={data}
      rejectsData={rejectsQuery.data}
      groupId="all"
      rejectsFetcher={() => getAllTeamsRejects()}
      weeklyRejectsFetcher={() => getAllTeamsWeeklyRejects()}
    />
  )
}
