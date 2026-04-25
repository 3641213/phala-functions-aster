export type SignalSource = "manual" | "tradingview";

export type SignalRecord = {
  id: string;
  createdAt: string;
  source: SignalSource;
  confidential: boolean;
  symbol: string;
  side: "BUY" | "SELL";
  quantity: string;
  orderId?: string;
  fillPrice?: string;
  latencyMs?: number;
  error?: string;
};

export class SignalStore {
  private readonly maxEntries: number;
  private readonly records: SignalRecord[] = [];

  constructor(maxEntries = 50) {
    this.maxEntries = maxEntries;
  }

  push(record: SignalRecord): void {
    this.records.unshift(record);
    if (this.records.length > this.maxEntries) {
      this.records.length = this.maxEntries;
    }
  }

  list(limit = 10): SignalRecord[] {
    return this.records.slice(0, Math.max(1, limit));
  }

  latencyMetrics(): { count: number; medianMs: number; p95Ms: number; lastMs: number } {
    const latencies = this.records
      .map((r) => r.latencyMs)
      .filter((v): v is number => typeof v === "number")
      .sort((a, b) => a - b);

    if (latencies.length === 0) {
      return { count: 0, medianMs: 0, p95Ms: 0, lastMs: 0 };
    }

    const percentile = (p: number) => {
      const idx = Math.min(latencies.length - 1, Math.ceil((p / 100) * latencies.length) - 1);
      return latencies[idx];
    };

    const last = this.records.find((r) => typeof r.latencyMs === "number")?.latencyMs ?? 0;
    return {
      count: latencies.length,
      medianMs: percentile(50),
      p95Ms: percentile(95),
      lastMs: last,
    };
  }
}

