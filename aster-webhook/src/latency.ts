export type LatencyMark =
  | "received"
  | "decrypted"
  | "verified"
  | "signed"
  | "sent_to_aster"
  | "aster_response";

export type LatencyBreakdown = {
  decryptMs: number;
  verifyMs: number;
  signMs: number;
  asterRttMs: number;
  totalMs: number;
};

export function createLatencyTracker() {
  const marks = new Map<LatencyMark, number>();
  const now = () => Number(process.hrtime.bigint() / 1000000n);

  return {
    mark(label: LatencyMark) {
      marks.set(label, now());
    },
    summarize(): LatencyBreakdown {
      const r = marks.get("received") ?? 0;
      const d = marks.get("decrypted") ?? r;
      const v = marks.get("verified") ?? d;
      const s = marks.get("signed") ?? v;
      const send = marks.get("sent_to_aster") ?? s;
      const ack = marks.get("aster_response") ?? send;

      return {
        decryptMs: Math.max(0, d - r),
        verifyMs: Math.max(0, v - d),
        signMs: Math.max(0, s - v),
        asterRttMs: Math.max(0, ack - send),
        totalMs: Math.max(0, ack - r),
      };
    },
  };
}

