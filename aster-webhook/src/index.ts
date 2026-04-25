import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import { z } from "zod";
import { env, validateRuntimeEnv } from "./secrets.js";
import { initKeypair, decryptSealedPayload, getPublicKeyBase64, getPublicKeySha256Hex } from "./crypto.js";
import { getAttestation } from "./attestation.js";
import { assertBearerAuth, assertPayloadSecret } from "./auth.js";
import { NonceReplayGuard } from "./replay.js";
import { createLatencyTracker } from "./latency.js";
import { SignalStore } from "./signalStore.js";
import { readRateLimit, webhookRateLimit } from "./rateLimit.js";
import { getAccount, getMarkPrice, placeOrder, setLeverage } from "./asterClient.js";

const sealedPayloadSchema = z.object({
  secret: z.string().min(1),
  nonce: z.string().min(8),
  timestamp: z.number(),
  symbol: z.string().min(3).default("BTCUSDT"),
  side: z.enum(["BUY", "SELL"]),
  quantity: z.string().regex(/^\d+(\.\d+)?$/),
  source: z.enum(["manual", "tradingview"]).optional().default("manual"),
});

const encryptedBodySchema = z.object({
  ciphertext: z.string().min(20),
});

const tradingViewSchema = z.object({
  secret: z.string().min(1),
  symbol: z.string().min(3).default("BTCUSDT"),
  action: z.string().min(3),
  quantity: z.union([z.number(), z.string()]),
});

const app = express();
const replayGuard = new NonceReplayGuard();
const signalStore = new SignalStore(50);
const startedAt = Date.now();
const corsOriginAllowlist = new Set(
  env.corsAllowedOrigins
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean)
);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (corsOriginAllowlist.has(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error("Origin not allowed by CORS policy"));
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600,
  })
);
app.use(express.json({ limit: "1mb" }));

function toNumber(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error("Invalid number format");
  }
  return parsed;
}

function assertFreshTimestamp(timestamp: number): void {
  const drift = Math.abs(Date.now() - timestamp);
  if (drift > env.clockSkewMs) {
    throw new Error("Signal timestamp out of allowed window");
  }
}

function assertQuantityWithinLimit(quantity: string): void {
  if (toNumber(quantity) > env.maxQuantity) {
    throw new Error(`Quantity exceeds MAX_QUANTITY (${env.maxQuantity})`);
  }
}

function shortHash(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function formatAsterExecutionTimestamp(order: Record<string, unknown>): string | null {
  const raw =
    (order as any).transactTime ??
    (order as any).updateTime ??
    (order as any).time ??
    (order as any).timestamp;
  if (raw === undefined || raw === null) {
    return null;
  }
  const ms = Number(raw);
  if (!Number.isFinite(ms) || ms <= 0) {
    return null;
  }
  return new Date(ms).toISOString();
}

app.post("/webhook/aster-order", webhookRateLimit, async (req, res) => {
  const tracker = createLatencyTracker();
  const triggerReceivedAt = new Date().toISOString();
  let sentToAsterAt: string | null = null;
  let asterResponseAt: string | null = null;
  tracker.mark("received");

  try {
    const parsedBody = encryptedBodySchema.parse(req.body);
    const plaintext = await decryptSealedPayload(parsedBody.ciphertext);
    tracker.mark("decrypted");

    const payload = sealedPayloadSchema.parse(JSON.parse(plaintext));
    assertPayloadSecret(payload.secret);
    assertFreshTimestamp(payload.timestamp);
    assertQuantityWithinLimit(payload.quantity);
    if (!replayGuard.checkAndStore(payload.nonce)) {
      throw new Error("Replay detected");
    }
    tracker.mark("verified");

    tracker.mark("signed");
    sentToAsterAt = new Date().toISOString();
    tracker.mark("sent_to_aster");
    const order = await placeOrder({
      symbol: payload.symbol,
      side: payload.side,
      quantity: payload.quantity,
    });
    asterResponseAt = new Date().toISOString();
    tracker.mark("aster_response");

    const latency = tracker.summarize();
    const asterExecutionTimestamp = formatAsterExecutionTimestamp(order as Record<string, unknown>);
    const id = crypto.randomUUID();
    signalStore.push({
      id,
      createdAt: new Date().toISOString(),
      source: "manual",
      confidential: true,
      symbol: payload.symbol,
      side: payload.side,
      quantity: payload.quantity,
      orderId: String((order as any).orderId ?? "unknown"),
      fillPrice: String((order as any).avgPrice ?? (order as any).price ?? "n/a"),
      latencyMs: latency.totalMs,
    });

    const pubkeySha = await getPublicKeySha256Hex();
    const att = await getAttestation(pubkeySha);
    return res.json({
      success: true,
      id,
      mocked: !env.useRealAster,
      orderId: (order as any).orderId ?? "unknown",
      order,
      asterExecutionTimestamp,
      triggerReceivedAt,
      sentToAsterAt,
      asterResponseAt,
      attestationHash: shortHash(att.quote ?? att.reportData),
      latency,
    });
  } catch (error: any) {
    return res.status(400).json({
      success: false,
      error: error?.message || "Failed to execute sealed signal",
    });
  }
});

app.post("/webhook/tradingview", webhookRateLimit, async (req, res) => {
  const tracker = createLatencyTracker();
  const triggerReceivedAt = new Date().toISOString();
  let sentToAsterAt: string | null = null;
  let asterResponseAt: string | null = null;
  tracker.mark("received");

  try {
    const payload = tradingViewSchema.parse(req.body);
    const side = payload.action.toUpperCase() === "BUY" ? "BUY" : "SELL";
    const quantity = String(payload.quantity);
    assertPayloadSecret(payload.secret);
    assertQuantityWithinLimit(quantity);
    tracker.mark("decrypted");
    tracker.mark("verified");
    tracker.mark("signed");
    sentToAsterAt = new Date().toISOString();
    tracker.mark("sent_to_aster");
    const order = await placeOrder({
      symbol: payload.symbol,
      side,
      quantity,
    });
    asterResponseAt = new Date().toISOString();
    tracker.mark("aster_response");

    const latency = tracker.summarize();
    const asterExecutionTimestamp = formatAsterExecutionTimestamp(order as Record<string, unknown>);
    const id = crypto.randomUUID();
    signalStore.push({
      id,
      createdAt: new Date().toISOString(),
      source: "tradingview",
      confidential: false,
      symbol: payload.symbol,
      side,
      quantity,
      orderId: String((order as any).orderId ?? "unknown"),
      fillPrice: String((order as any).avgPrice ?? (order as any).price ?? "n/a"),
      latencyMs: latency.totalMs,
    });

    return res.json({
      success: true,
      id,
      mocked: !env.useRealAster,
      orderId: (order as any).orderId ?? "unknown",
      asterExecutionTimestamp,
      triggerReceivedAt,
      sentToAsterAt,
      asterResponseAt,
      latency,
      warning: "TradingView path is TLS-only and not envelope-encrypted",
    });
  } catch (error: any) {
    return res.status(400).json({ success: false, error: error?.message || "TradingView signal failed" });
  }
});

app.get("/signals", readRateLimit, (req, res) => {
  try {
    assertBearerAuth(req);
    const limit = Number(req.query.limit ?? 10);
    return res.json({ success: true, data: signalStore.list(limit) });
  } catch {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }
});

app.get("/metrics/latency", readRateLimit, (req, res) => {
  try {
    assertBearerAuth(req);
    return res.json({ success: true, data: signalStore.latencyMetrics() });
  } catch {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }
});

app.get("/pubkey", readRateLimit, async (_req, res) => {
  const pubkey = await getPublicKeyBase64();
  const pubkeySha256 = await getPublicKeySha256Hex();
  const att = await getAttestation(pubkeySha256);
  res.json({
    success: true,
    data: {
      pubkey,
      pubkeySha256,
      attestationMode: att.mode,
      attestationReportData: att.reportData,
      attestationQuoteHash: shortHash(att.quote ?? att.reportData),
      mode: env.nodeEnv === "production" ? "tee" : "local",
    },
  });
});

app.get("/attestation", readRateLimit, async (_req, res) => {
  const reportData = await getPublicKeySha256Hex();
  const att = await getAttestation(reportData);
  res.json({ success: true, data: att });
});

app.get("/health", readRateLimit, async (_req, res) => {
  let asterReachable = false;
  try {
    await getMarkPrice("BTCUSDT");
    asterReachable = true;
  } catch {
    asterReachable = false;
  }
  res.json({
    success: true,
    data: {
      ok: true,
      mode: env.nodeEnv === "production" ? "tee" : "local",
      asterReachable,
      version: env.appVersion,
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
    },
  });
});

app.get("/account", readRateLimit, async (req, res) => {
  try {
    assertBearerAuth(req);
    const account = await getAccount();
    return res.json({ success: true, data: account });
  } catch (error: any) {
    return res.status(400).json({ success: false, error: error?.message || "Account fetch failed" });
  }
});

async function boot() {
  validateRuntimeEnv();
  await initKeypair();
  replayGuard.start();
  await setLeverage("BTCUSDT", env.asterDefaultLeverage).catch(() => null);

  app.listen(env.port, () => {
    console.log(`aster-webhook listening on :${env.port}`);
  });
}

boot().catch((error) => {
  console.error("Failed to boot aster-webhook:", error?.message || error);
  process.exit(1);
});

