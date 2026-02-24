import { useQuery } from '@tanstack/react-query'
import { getDeveloperReport } from '../api/client'

export function useDeveloper(name: string) {
  return useQuery({
    queryKey: ['developer', name],
    queryFn: () => getDeveloperReport(name),
    enabled: !!name,
  })
}
