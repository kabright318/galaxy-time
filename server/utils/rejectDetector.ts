import type { RawHistoryEntry } from '../services/shortcutApi.js'

export interface RejectEvent {
  storyId: number
  rejectedAt: string
  fromState: string
  toState: string
}

export interface RejectResult {
  storyId: number
  rejects: number
  rejectEvents: RejectEvent[]
}

export function detectRejects(
  history: RawHistoryEntry[],
  workflowStateMap: Map<number, string>,
  storyId: number
): RejectResult {
  let rejects = 0
  const rejectEvents: RejectEvent[] = []
  for (const h of history) {
    if (Array.isArray(h.actions)) {
      for (const action of h.actions) {
        if (action.changes?.workflow_state_id) {
          const oldId = action.changes.workflow_state_id.old
          const newId = action.changes.workflow_state_id.new
          let fromState = ''
          let toState = ''
          if (Array.isArray(h.references)) {
            for (const ref of h.references) {
              if (ref.entity_type === 'workflow-state') {
                if (ref.id === oldId && ref.name) fromState = ref.name
                if (ref.id === newId && ref.name) toState = ref.name
              }
            }
          }
          if (!fromState) fromState = workflowStateMap.get(oldId) || ''
          if (!toState) toState = workflowStateMap.get(newId) || ''
          if (fromState.toLowerCase().includes('qa') && toState.toLowerCase().includes('in progress')) {
            rejects++
            rejectEvents.push({ storyId, rejectedAt: h.changed_at, fromState, toState })
          }
        }
      }
    }
  }
  return { storyId, rejects, rejectEvents }
}
