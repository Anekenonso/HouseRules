import { describe, expect, it } from "vitest";
import { hashToken, newToken } from "@/lib/testnet/store";

describe("testnet tokens", () => {
  it("are 256-bit and only hashes are stored", () => {
    const token = newToken();
    expect(Buffer.from(token, "base64url").length).toBe(32);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).not.toContain(token);
    expect(newToken()).not.toBe(token);
  });
});
