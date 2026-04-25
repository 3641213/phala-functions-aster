# Phala Aster Webhook

TEE-backed webhook that receives trading signals and places Aster Pro orders.

## 1) Aster account setup

1. Create an Aster account and complete any required KYC for futures trading.
2. Deposit at least 10 USDT.
3. Open Aster API wallet and switch to **Pro API**.
4. Record:
   - `ASTER_USER_ADDRESS` (main/login wallet)
   - `ASTER_SIGNER_ADDRESS` (API wallet)
   - `ASTER_SIGNER_PRIVATE_KEY` (API wallet private key)
5. Keep scope minimal and disable withdrawals if available.

## 2) Local development

```bash
cd phala-functions/aster-webhook
cp .env.example .env
# fill ASTER_USER_ADDRESS, ASTER_SIGNER_ADDRESS, ASTER_SIGNER_PRIVATE_KEY, WEBHOOK_SECRET
npm install
npm run dev
```

Health:

```bash
curl http://localhost:3002/health
```

Attestation and pubkey:

```bash
curl http://localhost:3002/pubkey
curl http://localhost:3002/attestation
```

## 3) Deploy to Phala Cloud

Prereqs:
- Docker
- `phala` CLI authenticated (`phala auth login`)
- `jq`
- GHCR push permission

Deploy:

```bash
cd phala-functions/aster-webhook
cp .env.example .env
# fill GH_USER + secrets
./deploy.sh
```

The script:
- builds and pushes image to GHCR
- creates a Phala CVM
- sets sealed env vars
- prints a public URL

## 4) TradingView webhook format

Endpoint:

```text
POST {PHALA_URL}/webhook/tradingview
```

JSON body template:

```json
{
  "secret": "YOUR_WEBHOOK_SECRET",
  "symbol": "BTCUSDT",
  "action": "{{strategy.order.action}}",
  "quantity": "0.0001"
}
```

Important: TradingView path is TLS-only, not envelope-encrypted.

## 4.1) End-to-end smoke test (sealed manual path)

Once the webhook is running (locally or on Phala) you can fire a real signed signal in one command:

```bash
# local mock (no real Aster):
WEBHOOK_SECRET=local-test-secret pnpm smoke:sealed

# real Aster (after editing .env with USE_REAL_ASTER=true + Pro API user/signer/private key):
WEBHOOK_SECRET=$(grep ^WEBHOOK_SECRET .env | cut -d= -f2) pnpm smoke:sealed

# remote Phala CVM:
WEBHOOK_BASE_URL=https://<APP_ID>-3002.dstack-prod5.phala.network \
WEBHOOK_SECRET=<your-secret> \
pnpm smoke:sealed
```

The script:
1. Fetches `/pubkey` and `/attestation`
2. Verifies `attestation.reportData === sha256(pubkey)` (aborts if not)
3. Builds a sealed `crypto_box_seal` payload
4. POSTs `{ ciphertext }` to `/webhook/aster-order`
5. Prints the order id, fill, and full latency breakdown

To prove the gateway only sees ciphertext, run on the CVM host (or via Phala's request inspector):

```bash
sudo tcpdump -i any -A 'port 3002' | grep -E '"ciphertext"|symbol|side|quantity'
```

You should see only `"ciphertext":"..."` and never `"symbol"`, `"side"`, or `"quantity"`.

## 5) Latency interpretation

Returned per request:
- `decryptMs`
- `verifyMs`
- `signMs`
- `asterRttMs`
- `totalMs`

Aggregate metrics:

```bash
curl -H "Authorization: Bearer $WEBHOOK_SECRET" \
  http://localhost:3002/metrics/latency
```

## 6) Threat model and upgrade paths

- Manual path (`/webhook/aster-order`) is envelope-encrypted from browser to CVM.
- TradingView path is plaintext at gateway level and should be treated as lower confidentiality.
- Level-3 hardening (TLS pass-through into CVM) is intentionally not included in v1.

Upgrade options:
- Option B: Add a Cloudflare Worker relay that encrypts payloads before forwarding to CVM.
- Option C: Deploy a second TEE relay service that re-encrypts TradingView signals.

