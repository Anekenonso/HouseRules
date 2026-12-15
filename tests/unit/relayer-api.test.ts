import { beforeEach, describe, expect, it } from "vitest";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { GET, POST } from "@/app/api/relayer/route";

function post(body: unknown): Request {
  return new Request("http://localhost/api/relayer", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  delete process.env.RELAYER_SECRET_KEY;
  delete process.env.RELAYER_PUBLIC_KEY;
  delete process.env.NEXT_PUBLIC_STELLAR_NETWORK;
  delete process.env.STELLAR_RPC_URL;
  delete process.env.STELLAR_HORIZON_URL;
  delete process.env.NEXT_PUBLIC_STELLAR_RPC_URL;
});

describe("POST /api/relayer", () => {
  it("invalid intent is a 400 with issues", async () => {
    const response = await POST(post({ network: "public" }));
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.code).toBe("invalid_intent");
    expect(body.issues.length).toBeGreaterThan(0);
  });
  it("valid intent with no relayer configured is a labelled 503", async () => {
    const response = await POST(
      post({
        idempotencyKey: "api-key-0000000001",
        network: "testnet",
        purpose: "payment",
        smartAccount: StrKey.encodeContract(Buffer.alloc(32, 1)),
        seller: Keypair.random().publicKey(),
        token: StrKey.encodeContract(Buffer.alloc(32, 2)),
        amountStroops: "1000000",
        signedEnvelopeXdr: Buffer.alloc(64, 1).toString("base64"),
      }),
    );
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.code).toBe("relayer_not_configured");
    expect(body.message).toContain("nothing was submitted");
  });
  it("GET health reports unconfigured without leaking secrets", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ network: "testnet", configured: false });
    expect(JSON.stringify(body)).not.toMatch(/S[A-Z2-7]{55}/);
  });
});
