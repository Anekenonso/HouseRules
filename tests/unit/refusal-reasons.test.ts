import { describe, expect, it } from "vitest";
import { refusalCopy, refusalReasonFromCode } from "@/lib/stellar/refusal";
describe("refusal reasons", () => {
  it("maps 4/4 guard codes to plain reasons", () => {
    expect(refusalReasonFromCode("recipient_not_allowed")).toBe("unapproved_seller");
    expect(refusalReasonFromCode("spending_limit_exceeded")).toBe("over_cap");
    expect(refusalReasonFromCode("context_rule_expired")).toBe("expired");
    expect(refusalReasonFromCode("paused")).toBe("revoked_or_paused");
  });
  it("plain copy has title, reason and next step", () => {
    for (const code of ["recipient_not_allowed","over_cap","expired","revoked"]) {
      const c = refusalCopy(code); expect(c).not.toBeNull();
      expect(c!.title.length).toBeGreaterThan(3); expect(c!.nextStep.length).toBeGreaterThan(3);
    }
  });
  it("unknown code is null, never guessed", () => {
    expect(refusalReasonFromCode("something_else")).toBeNull();
    expect(refusalCopy("")).toBeNull();
  });
});
