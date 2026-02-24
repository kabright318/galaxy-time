import { rateLimiter } from '../utils/rateLimiter.js'

const BASE_URL = 'https://api.app.shortcut.com/api/v3'

// Raw Shortcut API response shapes (server-side only)
interface RawGroup {
  id: string
  name: string
  member_ids: string[]
}

interface RawEpic {
  id: number
  name: string
  group_id: string | null
  group_ids: string[]
  state: string
  epic_state_id: number
  completed: boolean
  deadline: string | null
  app_url: string
}

interface RawStory {
  id: number
  name: string
  epic_id: number | null
  group_id: string | null
  estimate: number | null
  story_type: string
  workflow_state_id: number
  completed: boolean
  completed_at: string | null
  completed_at_override: string | null
  app_url: string
  owner_ids: string[]
  labels: { id: number; name: string }[]
}

interface RawMember {
  id: string
  profile: {
    name: string
    email_address: string
  }
}

interface RawWorkflow {
  id: number
  name: string
  states: {
    id: number
    name: string
    type: string
  }[]
}

interface RawComment {
  id: number
  text: string
  author_id: string
  created_at: string
  updated_at: string
}

export interface RawHistoryEntry {
  id: string
  changed_at: string
  member_id: string
  actions: {
    id: number
    entity_type: string
    action: string
    name?: string
    changes?: Record<string, { old?: any; new?: any }>
  }[]
  references: { id: any; entity_type: string; name?: string }[]
}

export class ShortcutApi {
  private token: string

  constructor(token: string) {
    this.token = token
  }

  private async request<T>(endpoint: string, retries = 3, priority: 'high' | 'low' = 'high'): Promise<T> {
    let lastError: Error | null = null

    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt > 0) {
        // Exponential backoff: 1s, 2s, 4s
        const delayMs = Math.pow(2, attempt - 1) * 1000
        await new Promise(resolve => setTimeout(resolve, delayMs))
        console.log(`Retrying ${endpoint} (attempt ${attempt + 1}/${retries + 1})...`)
      }

      await rateLimiter.acquire(priority)

      try {
        const res = await fetch(`${BASE_URL}${endpoint}`, {
          headers: {
            'Shortcut-Token': this.token,
            'Content-Type': 'application/json',
          },
        })

        if (res.ok) {
          return res.json() as Promise<T>
        }

        if (res.status === 401) {
          throw new Error('Invalid Shortcut API token')
        }

        if (res.status === 429) {
          // Rate limited — always retry
          lastError = new Error('Shortcut API rate limit exceeded')
          continue
        }

        if (res.status >= 500) {
          // Server error — retry
          lastError = new Error(`Shortcut API server error: ${res.status} ${res.statusText}`)
          continue
        }

        // Client error (4xx, not 401/429) — don't retry
        throw new Error(`Shortcut API error: ${res.status} ${res.statusText}`)
      } catch (err: any) {
        // Don't retry auth errors or known client errors
        if (err.message === 'Invalid Shortcut API token') throw err
        if (err.message?.startsWith('Shortcut API error:')) throw err
        // Network error or retryable — continue
        lastError = err
      }
    }

    throw lastError || new Error(`Shortcut API request failed after ${retries + 1} attempts`)
  }

  async getGroups(): Promise<RawGroup[]> {
    return this.request<RawGroup[]>('/groups')
  }

  async getEpics(): Promise<RawEpic[]> {
    return this.request<RawEpic[]>('/epics')
  }

  async getEpicStories(epicId: number): Promise<RawStory[]> {
    const stories = await this.request<RawStory[]>(`/epics/${epicId}/stories`)
    if (stories.length >= 1000) {
      console.warn(`Epic ${epicId} returned 1000 stories — results may be truncated (Shortcut API limit)`)
    }
    return stories
  }

  async getStory(storyId: number): Promise<RawStory> {
    return this.request<RawStory>(`/stories/${storyId}`)
  }

  async getWorkflows(): Promise<RawWorkflow[]> {
    return this.request<RawWorkflow[]>('/workflows')
  }

  async getMembers(): Promise<RawMember[]> {
    const members = await this.request<RawMember[]>('/members')
    if (members.length >= 1000) {
      console.warn('Members endpoint returned 1000 items — results may be truncated')
    }
    return members
  }

  async getStoryComments(storyId: number): Promise<RawComment[]> {
    return this.request<RawComment[]>(`/stories/${storyId}/comments`)
  }

  async getStoryHistory(storyId: number): Promise<RawHistoryEntry[]> {
    return this.request<RawHistoryEntry[]>(`/stories/${storyId}/history`)
  }

  // Low-priority variants for bulk/background operations (e.g. rejects scanning)
  async getStoryHistoryLowPriority(storyId: number): Promise<RawHistoryEntry[]> {
    return this.request<RawHistoryEntry[]>(`/stories/${storyId}/history`, 3, 'low')
  }

  async searchStories(query: string): Promise<RawStory[]> {
    const API_HOST = 'https://api.app.shortcut.com'
    await rateLimiter.acquire('high')
    const res = await fetch(`${BASE_URL}/search/stories?query=${encodeURIComponent(query)}&page_size=25`, {
      headers: {
        'Shortcut-Token': this.token,
        'Content-Type': 'application/json',
      },
    })
    if (!res.ok) {
      throw new Error(`Shortcut search failed: ${res.status} ${res.statusText}`)
    }
    const body = await res.json() as { data: RawStory[]; next: string | null; total: number }
    let stories = body.data

    // Paginate — next is a full URL path like "/api/v3/search/stories?query=...&next=TOKEN"
    let next = body.next
    while (next) {
      await rateLimiter.acquire('high')
      const pageRes = await fetch(`${API_HOST}${next}`, {
        headers: {
          'Shortcut-Token': this.token,
          'Content-Type': 'application/json',
        },
      })
      if (!pageRes.ok) break
      const pageBody = await pageRes.json() as { data: RawStory[]; next: string | null; total: number }
      stories = stories.concat(pageBody.data)
      next = pageBody.next
    }

    return stories
  }
}
