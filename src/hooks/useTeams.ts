import { useQuery } from '@tanstack/react-query'
import { getGroups, getAllGroups } from '../api/client'
import type { ShortcutGroup } from '../types/shortcut'

export function useTeams() {
  return useQuery<ShortcutGroup[]>({
    queryKey: ['teams'],
    queryFn: getGroups,
    staleTime: 5 * 60 * 1000,
  })
}

export function useAllTeams() {
  return useQuery<ShortcutGroup[]>({
    queryKey: ['allTeams'],
    queryFn: getAllGroups,
    staleTime: 5 * 60 * 1000,
  })
}
