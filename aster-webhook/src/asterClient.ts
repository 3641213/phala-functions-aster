import { Wallet } from "ethers";
import { env } from "./secrets.js";

export type AsterOrderSide = "BUY" | "SELL";

type PlaceOrderInput = {
  symbol: string;
  side: AsterOrderSide;
  quantity: string;
};

const SIGN_DOMAIN = {
  name: "AsterSignTransaction",
  version: "1",
  chainId: 1666,
  verifyingContract: "0x0000000000000000000000000000000000000000",
} as const;

const SIGN_TYPES = {
  Message: [{ name: "msg", type: "string" }],
};

let lastNonce = 0n;

function nextNonceMicros(): string {
  const now = BigInt(Date.now()) * 1000n;
  if (now <= lastNonce) {
    lastNonce += 1n;
  } else {
    lastNonce = now;
  }
  return lastNonce.toString();
}

async function createSignedParams(params: Record<string, string>): Promise<URLSearchParams> {
  const payload = new URLSearchParams({
    ...params,
    user: env.asterUserAddress,
    signer: env.asterSignerAddress,
    nonce: nextNonceMicros(),
  });
  const message = payload.toString();
  const wallet = new Wallet(env.asterSignerPrivateKey);
  const signature = await wallet.signTypedData(SIGN_DOMAIN, SIGN_TYPES, { msg: message });
  payload.set("signature", signature);
  return payload;
}

async function signedRequest<T>(
  method: "GET" | "POST",
  path: string,
  params: Record<string, string>
): Promise<T> {
  const signedParams = await createSignedParams(params);
  const query = signedParams.toString();
  const isGet = method === "GET";
  const res = await fetch(
    isGet ? `${env.asterApiUrl}${path}?${query}` : `${env.asterApiUrl}${path}`,
    {
      method,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: isGet ? undefined : query,
    }
  );
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  if (!res.ok) {
    throw new Error(`Aster API ${path} failed: ${JSON.stringify(data)}`);
  }
  return data as T;
}

export async function getExchangeInfo() {
  const res = await fetch(`${env.asterApiUrl}/fapi/v3/exchangeInfo`);
  if (!res.ok) {
    throw new Error(`Failed to fetch exchange info: ${res.status}`);
  }
  return res.json();
}

export async function setLeverage(symbol: string, leverage = 1) {
  if (!env.useRealAster) return { mocked: true, leverage };
  return signedRequest("POST", "/fapi/v3/leverage", {
    symbol,
    leverage: leverage.toString(),
  });
}

export async function getAccount() {
  if (!env.useRealAster) {
    return { mocked: true, availableBalance: "10.00", totalWalletBalance: "10.00" };
  }

  return signedRequest<Record<string, unknown>>("GET", "/fapi/v3/accountWithJoinMargin", {});
}

export async function placeOrder(input: PlaceOrderInput) {
  if (!env.useRealAster) {
    const ts = Date.now();
    return {
      mocked: true,
      orderId: `MOCK-${ts}`,
      symbol: input.symbol,
      side: input.side,
      executedQty: input.quantity,
      avgPrice: "70000.00",
      transactTime: ts,
    };
  }

  return signedRequest<Record<string, unknown>>("POST", "/fapi/v3/order", {
    symbol: input.symbol,
    side: input.side,
    type: "MARKET",
    quantity: input.quantity,
  });
}

export async function getMarkPrice(symbol: string) {
  const res = await fetch(
    `${env.asterApiUrl}/fapi/v3/premiumIndex?${new URLSearchParams({ symbol }).toString()}`
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch mark price: ${res.status}`);
  }
  return res.json();
}

