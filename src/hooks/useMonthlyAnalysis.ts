import { useQuery } from '@tanstack/react-query'
import { getMonthlyAnalysis } from '../api/client'

export function useMonthlyAnalysis(month?: string) {
  return useQuery({
    queryKey: ['monthly-analysis', month],
    queryFn: () => getMonthlyAnalysis(month),
  })
}
