const MAX_TOKENS = 200
const REFILL_INTERVAL_MS = 60_000 // 1 minute

export class RateLimiter {
  private tokens: number
  private lastRefill: number
  private highQueue: (() => void)[]
  private lowQueue: (() => void)[]
  private draining: boolean

  constructor() {
    this.tokens = MAX_TOKENS
    this.lastRefill = Date.now()
    this.highQueue = []
    this.lowQueue = []
    this.draining = false
  }

  private refill(): void {
    const now = Date.now()
    const elapsed = now - this.lastRefill
    const tokensToAdd = Math.floor((elapsed / REFILL_INTERVAL_MS) * MAX_TOKENS)
    if (tokensToAdd > 0) {
      this.tokens = Math.min(MAX_TOKENS, this.tokens + tokensToAdd)
      this.lastRefill = now
    }
  }

  private processQueue(): void {
    this.refill()
    // Drain high-priority first, then low-priority
    while ((this.highQueue.length > 0 || this.lowQueue.length > 0) && this.tokens > 0) {
      this.tokens--
      if (this.highQueue.length > 0) {
        const resolve = this.highQueue.shift()!
        resolve()
      } else {
        const resolve = this.lowQueue.shift()!
        resolve()
      }
    }
  }

  private scheduleDrain(): void {
    if (this.draining || (this.highQueue.length === 0 && this.lowQueue.length === 0)) return
    this.draining = true
    const waitMs = Math.ceil(REFILL_INTERVAL_MS / MAX_TOKENS) // ~300ms per token
    setTimeout(() => {
      this.draining = false
      this.processQueue()
      if (this.highQueue.length > 0 || this.lowQueue.length > 0) {
        this.scheduleDrain()
      }
    }, waitMs)
  }

  acquire(priority: 'high' | 'low' = 'high'): Promise<void> {
    this.refill()

    if (this.tokens > 0) {
      this.tokens--
      return Promise.resolve()
    }

    return new Promise<void>((resolve) => {
      if (priority === 'high') {
        this.highQueue.push(resolve)
      } else {
        this.lowQueue.push(resolve)
      }
      this.scheduleDrain()
    })
  }
}

export const rateLimiter = new RateLimiter()
