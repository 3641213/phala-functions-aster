type QuoteResponse = {
  mode: "tee" | "local";
  quote: string | null;
  reportData: string;
  fetchedAt: string;
};

let cache: QuoteResponse | null = null;
let cacheExpiresAt = 0;

async function fetchQuoteFromDstack(reportData: string): Promise<string> {
  const sdk = await import("@phala/dstack-sdk").catch(() => null);
  if (!sdk) throw new Error("@phala/dstack-sdk unavailable");

  const maybeGetQuote =
    (sdk as any).getQuote ||
    (sdk as any).default?.getQuote ||
    (sdk as any).tee?.getQuote;

  if (typeof maybeGetQuote !== "function") {
    throw new Error("getQuote not found in @phala/dstack-sdk");
  }

  const quoteResult = await maybeGetQuote(reportData);
  if (typeof quoteResult === "string") return quoteResult;
  if (quoteResult?.quote) return quoteResult.quote as string;
  return JSON.stringify(quoteResult);
}

export async function getAttestation(reportDataHex: string): Promise<QuoteResponse> {
  const now = Date.now();
  if (cache && now < cacheExpiresAt) {
    return cache;
  }

  let mode: "tee" | "local" = "local";
  let quote: string | null = null;
  try {
    quote = await fetchQuoteFromDstack(reportDataHex);
    mode = "tee";
  } catch {
    mode = "local";
  }

  cache = {
    mode,
    quote,
    reportData: reportDataHex,
    fetchedAt: new Date().toISOString(),
  };
  cacheExpiresAt = now + 60_000;
  return cache;
}

