import crypto from "node:crypto";
import { Request } from "express";
import { env } from "./secrets.js";

function secureEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export function assertPayloadSecret(secret: string): void {
  if (!secret || !secureEqual(secret, env.webhookSecret)) {
    throw new Error("Unauthorized");
  }
}

export function assertBearerAuth(req: Request): void {
  const authHeader = req.header("authorization") || "";
  const [scheme, token] = authHeader.split(" ");
  if (scheme !== "Bearer" || !token || !secureEqual(token, env.webhookSecret)) {
    throw new Error("Unauthorized");
  }
}

