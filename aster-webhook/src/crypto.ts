import crypto from "node:crypto";
import nacl from "tweetnacl";
import sealedbox from "tweetnacl-sealedbox-js";

let publicKey: Uint8Array;
let privateKey: Uint8Array;

export async function initKeypair(): Promise<void> {
  if (!publicKey || !privateKey) {
    const kp = nacl.box.keyPair();
    publicKey = kp.publicKey;
    privateKey = kp.secretKey;
  }
}

export async function getPublicKeyBase64(): Promise<string> {
  await initKeypair();
  return Buffer.from(publicKey).toString("base64");
}

export async function getPublicKeySha256Hex(): Promise<string> {
  await initKeypair();
  return crypto.createHash("sha256").update(Buffer.from(publicKey)).digest("hex");
}

export async function decryptSealedPayload(ciphertextBase64: string): Promise<string> {
  await initKeypair();
  const ciphertext = Buffer.from(ciphertextBase64, "base64");
  const plainBytes = sealedbox.open(ciphertext, publicKey, privateKey);
  if (!plainBytes) {
    throw new Error("Invalid ciphertext");
  }
  return Buffer.from(plainBytes).toString("utf8");
}

