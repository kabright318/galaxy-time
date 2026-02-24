import { useQuery } from '@tanstack/react-query'
import { getEpicReport } from '../api/client'

export function useEpicReport(epicId: number) {
  return useQuery({
    queryKey: ['epic', epicId],
    queryFn: () => getEpicReport(epicId),
    enabled: epicId > 0,
  })
}
