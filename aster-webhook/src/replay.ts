export class NonceReplayGuard {
  private readonly seen = new Map<string, number>();
  private readonly ttlMs: number;
  private interval: NodeJS.Timeout | null = null;

  constructor(ttlMs = 5 * 60 * 1000) {
    this.ttlMs = ttlMs;
  }

  start(): void {
    this.interval = setInterval(() => this.prune(), 30_000);
  }

  stop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  checkAndStore(nonce: string, nowMs = Date.now()): boolean {
    this.prune(nowMs);
    if (this.seen.has(nonce)) return false;
    this.seen.set(nonce, nowMs + this.ttlMs);
    return true;
  }

  private prune(nowMs = Date.now()): void {
    for (const [nonce, expiresAt] of this.seen.entries()) {
      if (expiresAt <= nowMs) {
        this.seen.delete(nonce);
      }
    }
  }
}

