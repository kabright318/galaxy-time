import { useQuery } from '@tanstack/react-query'
import { getTeamReport, getAllTeamsReport } from '../api/client'

export function useTeamReport(groupId: string) {
  return useQuery({
    queryKey: ['team', groupId],
    queryFn: () => getTeamReport(groupId),
    enabled: !!groupId,
  })
}

export function useAllTeamsReport() {
  return useQuery({
    queryKey: ['allTeamsReport'],
    queryFn: getAllTeamsReport,
  })
}
