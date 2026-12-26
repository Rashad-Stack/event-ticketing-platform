
import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_TIMESTAMP_AGE_MS = 5 * 60 * 1000;

export function verifyWebhookSignature(
  rawBody: Buffer,
  timestampHeader: string | undefined,
  signatureHeader: string | undefined,
  secret: string,
  nowMs: number = Date.now(),
): boolean {
  if (!timestampHeader || !signatureHeader || !secret) {
    return false;
  }

  // Accept Unix timestamps expressed as integer seconds.
  if (!/^\d{1,12}$/.test(timestampHeader)) {
    return false;
  }

  const timestampSeconds = Number(timestampHeader);

  if (!Number.isSafeInteger(timestampSeconds)) {
    return false;
  }

  const timestampMs = timestampSeconds * 1000;

  if (
    !Number.isSafeInteger(timestampMs) ||
    Math.abs(nowMs - timestampMs) > MAX_TIMESTAMP_AGE_MS
  ) {
    return false;
  }

  // Require a 64-character hexadecimal SHA-256 signature.
  if (!/^[a-fA-F0-9]{64}$/.test(signatureHeader)) {
    return false;
  }

  const expectedSignature = createHmac("sha256", secret)
    .update(`${timestampHeader}.`)
    .update(rawBody)
    .digest();

  const receivedSignature = Buffer.from(signatureHeader, "hex");

  if (receivedSignature.length !== expectedSignature.length) {
    return false;
  }

  return timingSafeEqual(expectedSignature, receivedSignature);
}
