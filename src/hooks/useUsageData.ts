import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getUsageConfig, getUsageData, getMixpanelEvents, getMixpanelModules, getMixpanelScanStatus, triggerMixpanelScan } from '../api/client'

export function useUsageConfig(epicId: number) {
  return useQuery({
    queryKey: ['usageConfig', epicId],
    queryFn: () => getUsageConfig(epicId),
    enabled: epicId > 0,
  })
}

export function useUsageData(epicId: number, goLiveDate: string | null, event: string | null) {
  return useQuery({
    queryKey: ['usageData', epicId, goLiveDate, event],
    queryFn: () => getUsageData(epicId, goLiveDate!, event!),
    enabled: epicId > 0 && !!goLiveDate && !!event,
    staleTime: 5 * 60 * 1000,
  })
}

export function useMixpanelModules() {
  return useQuery({
    queryKey: ['mixpanelModules'],
    queryFn: getMixpanelModules,
    staleTime: 60 * 1000, // 1 min stale — data is from SQLite so reads are instant
  })
}

export function useMixpanelEvents(module?: string) {
  return useQuery({
    queryKey: ['mixpanelEvents', module || ''],
    queryFn: () => getMixpanelEvents(module),
    staleTime: 60 * 1000,
  })
}

export function useMixpanelScanStatus() {
  return useQuery({
    queryKey: ['mixpanelScanStatus'],
    queryFn: getMixpanelScanStatus,
    staleTime: 10 * 1000,
  })
}

export function useMixpanelScan() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: triggerMixpanelScan,
    onSuccess: () => {
      // Refresh all mixpanel dropdown data after scan completes
      queryClient.invalidateQueries({ queryKey: ['mixpanelModules'] })
      queryClient.invalidateQueries({ queryKey: ['mixpanelEvents'] })
      queryClient.invalidateQueries({ queryKey: ['mixpanelScanStatus'] })
    },
  })
}
