export interface ShortcutGroup {
  id: string
  name: string
  member_ids: string[]
  hidden: boolean
  last_synced?: string
}

export interface ShortcutEpic {
  id: number
  name: string
  group_id: string | null
  group_ids: string[]
  state: string
  epic_state_id: number
  completed: boolean
  deadline: string | null
  app_url: string
  last_synced?: string
}

export interface ShortcutStory {
  id: number
  name: string
  epic_id: number | null
  group_id: string | null
  estimate: number | null
  story_type: 'feature' | 'bug' | 'chore'
  workflow_state_id: number
  workflow_state_name: string
  workflow_state_type: 'backlog' | 'unstarted' | 'started' | 'done'
  completed: boolean
  app_url: string
  owner_ids: string[]
  labels: ShortcutLabel[]
  last_synced?: string
}

export interface ShortcutLabel {
  id: number
  name: string
}

export interface ShortcutMember {
  id: string
  name: string
  email: string
  last_synced?: string
}

export interface ShortcutWorkflow {
  id: number
  name: string
  states: ShortcutWorkflowState[]
}

export interface ShortcutWorkflowState {
  id: number
  name: string
  type: 'backlog' | 'unstarted' | 'started' | 'done'
}

export interface SyncDetails {
  groupsSynced: number
  epicsSynced: number
  membersSynced: number
  storiesSynced: number
  orphanStoriesResolved: number
  staleEpicsRemoved: number
  staleStoriesRemoved: number
  warnings: string[]
}

export interface SyncStatus {
  status: 'idle' | 'syncing' | 'error'
  lastSynced: string | null
  error: string | null
  details: SyncDetails | null
}
