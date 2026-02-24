interface CacheEntry<T> {
  value: T
  expiresAt: number
}

export class MemoryCache {
  private store: Map<string, CacheEntry<unknown>>
  private inflight: Map<string, Promise<unknown>>
  private defaultTtlMs: number
  private maxEntries: number

  constructor(options?: { defaultTtlMs?: number; maxEntries?: number }) {
    this.store = new Map()
    this.inflight = new Map()
    this.defaultTtlMs = options?.defaultTtlMs ?? 5 * 60 * 1000 // 5 minutes
    this.maxEntries = options?.maxEntries ?? 100
  }

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key)
    if (!entry) return undefined
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key)
      return undefined
    }
    return entry.value as T
  }

  set<T>(key: string, value: T, ttlMs?: number): void {
    // Evict expired entries if at capacity
    if (this.store.size >= this.maxEntries) {
      this.evictExpired()
    }
    // If still at capacity, drop oldest entry
    if (this.store.size >= this.maxEntries) {
      const firstKey = this.store.keys().next().value
      if (firstKey !== undefined) this.store.delete(firstKey)
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + (ttlMs ?? this.defaultTtlMs),
    })
  }

  /** Get from cache, or fetch with in-flight deduplication.
   *  If a fetch for the same key is already in progress, piggyback on it. */
  async getOrFetch<T>(key: string, fetcher: () => Promise<T>, ttlMs?: number): Promise<T> {
    const cached = this.get<T>(key)
    if (cached !== undefined) return cached

    const existing = this.inflight.get(key)
    if (existing) return existing as Promise<T>

    const promise = fetcher().then(result => {
      this.set(key, result, ttlMs)
      this.inflight.delete(key)
      return result
    }).catch(err => {
      this.inflight.delete(key)
      throw err
    })
    this.inflight.set(key, promise)
    return promise
  }

  /** Invalidate a single key, or all keys if no argument given */
  invalidate(key?: string): void {
    if (key) {
      this.store.delete(key)
    } else {
      this.store.clear()
    }
  }

  /** Invalidate all keys matching a prefix */
  invalidateByPrefix(prefix: string): void {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key)
      }
    }
  }

  private evictExpired(): void {
    const now = Date.now()
    for (const [key, entry] of this.store) {
      if (now > entry.expiresAt) {
        this.store.delete(key)
      }
    }
  }
}

// Singleton instance shared across all endpoints
export const apiCache = new MemoryCache({
  defaultTtlMs: 5 * 60 * 1000, // 5 minutes
  maxEntries: 500,
})
