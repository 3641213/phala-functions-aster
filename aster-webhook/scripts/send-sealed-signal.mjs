#!/usr/bin/env node
import sealedbox from "tweetnacl-sealedbox-js";
import process from "node:process";

const baseUrl = process.env.WEBHOOK_BASE_URL || "http://localhost:3002";
const secret = process.env.WEBHOOK_SECRET;
const symbol = process.env.SYMBOL || "ETHUSDT";
const side = (process.env.SIDE || "BUY").toUpperCase();
const quantity = process.env.QUANTITY || "0.1";

if (!secret) {
  console.error("WEBHOOK_SECRET env required");
  process.exit(1);
}

async function fetchJson(url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!res.ok) {
    throw new Error(`Request to ${url} failed (${res.status}): ${text}`);
  }
  return body;
}

async function main() {
  console.log(`[1/4] GET ${baseUrl}/pubkey`);
  const pubkeyResp = await fetchJson(`${baseUrl}/pubkey`);
  const pubkey = Buffer.from(pubkeyResp.data.pubkey, "base64");
  const expectedSha = pubkeyResp.data.pubkeySha256;
  console.log(`    pubkeySha256: ${expectedSha}`);

  console.log(`[2/4] GET ${baseUrl}/attestation`);
  const att = await fetchJson(`${baseUrl}/attestation`);
  const reportData = att.data.reportData;
  console.log(`    attestation mode: ${att.data.mode}`);
  console.log(`    reportData:    ${reportData}`);
  if ((reportData || "").toLowerCase() !== expectedSha.toLowerCase()) {
    throw new Error("Attestation reportData != sha256(pubkey)");
  }

  console.log(`[3/4] sealing signal { symbol=${symbol}, side=${side}, quantity=${quantity} }`);
  const payload = {
    secret,
    nonce: globalThis.crypto.randomUUID(),
    timestamp: Date.now(),
    symbol,
    side,
    quantity,
    source: "manual",
  };
  const ciphertext = sealedbox.seal(new TextEncoder().encode(JSON.stringify(payload)), pubkey);
  const body = { ciphertext: Buffer.from(ciphertext).toString("base64") };

  console.log(`[4/4] POST ${baseUrl}/webhook/aster-order`);
  const t0 = Date.now();
  const result = await fetchJson(`${baseUrl}/webhook/aster-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const wallClock = Date.now() - t0;
  console.log(`    wall-clock ${wallClock}ms`);
  console.log("\nresult:");
  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
