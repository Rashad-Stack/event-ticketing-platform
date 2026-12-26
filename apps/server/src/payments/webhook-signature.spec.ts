
import { describe, expect, it } from "vitest";
import { verifyWebhookSignature } from "./webhook-signature";

const SECRET = "whsec_fullstack_test";

describe("verifyWebhookSignature", () => {
  it("accepts Appendix C vector 1", () => {
    const timestamp = "1798700000";
    const body = Buffer.from(
      '{"event_id":"evt_1001","type":"payment.succeeded","payment_ref":"PAY-1001","amount":7220}',
    );

    const signature =
      "80b3d49b457bfe360e0575fcdb493bc3e406db312494266eddb9018c71d6d7d4";

    const nowMs = Number(timestamp) * 1000;

    expect(
      verifyWebhookSignature(body, timestamp, signature, SECRET, nowMs),
    ).toBe(true);
  });

  it("accepts Appendix C vector 2", () => {
    const timestamp = "1798700300";
    const body = Buffer.from(
      '{"event_id":"evt_1002","type":"payment.failed","payment_ref":"PAY-1002","amount":4060}',
    );

    const signature =
      "122db64ebf4ce33508c07469890222bfa31bc97269f8592d17cc77e9f5589b88";

    const nowMs = Number(timestamp) * 1000;

    expect(
      verifyWebhookSignature(body, timestamp, signature, SECRET, nowMs),
    ).toBe(true);
  });

  it("rejects a modified request body", () => {
    const timestamp = "1798700000";
    const body = Buffer.from(
      '{"event_id":"evt_1001","type":"payment.succeeded","payment_ref":"PAY-1001","amount":7221}',
    );

    const signature =
      "80b3d49b457bfe360e0575fcdb493bc3e406db312494266eddb9018c71d6d7d4";

    expect(
      verifyWebhookSignature(
        body,
        timestamp,
        signature,
        SECRET,
        Number(timestamp) * 1000,
      ),
    ).toBe(false);
  });

  it("rejects an incorrect signature", () => {
    const timestamp = "1798700000";
    const body = Buffer.from('{"event_id":"evt_1001"}');

    expect(
      verifyWebhookSignature(
        body,
        timestamp,
        "0".repeat(64),
        SECRET,
        Number(timestamp) * 1000,
      ),
    ).toBe(false);
  });

  it("rejects timestamps older than five minutes", () => {
    const timestamp = "1798700000";
    const body = Buffer.from('{"event_id":"evt_1001"}');

    expect(
      verifyWebhookSignature(
        body,
        timestamp,
        "0".repeat(64),
        SECRET,
        Number(timestamp) * 1000 + 300_001,
      ),
    ).toBe(false);
  });

  it("rejects timestamps more than five minutes in the future", () => {
    const timestamp = "1798700000";
    const body = Buffer.from('{"event_id":"evt_1001"}');

    expect(
      verifyWebhookSignature(
        body,
        timestamp,
        "0".repeat(64),
        SECRET,
        Number(timestamp) * 1000 - 300_001,
      ),
    ).toBe(false);
  });

  it("rejects missing and malformed headers", () => {
    const body = Buffer.from("{}");

    expect(
      verifyWebhookSignature(body, undefined, "0".repeat(64), SECRET),
    ).toBe(false);

    expect(
      verifyWebhookSignature(body, "invalid", "0".repeat(64), SECRET),
    ).toBe(false);

    expect(
      verifyWebhookSignature(body, "1798700000", undefined, SECRET),
    ).toBe(false);
  });
});
