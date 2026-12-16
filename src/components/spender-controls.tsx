"use client";
/**
 * Pause / resume / revoke / reinstate controls for the spender
 * delegation, shared by payer home and the rules screen.
 *
 * Semantics mirrored from the contract design: pause keeps the rule,
 * allowlist and cap history; revoke removes the delegation; a fresh
 * delegation after revoke resets cap history (and, in the product,
 * the seller list — the demo restores the sample list, labelled).
 */
import { DEMO } from "@/lib/demo-data";
import { useDemo } from "./demo-state";
import { Avatar, Badge, Button, Card, Eyebrow, nowLabel } from "./ui";

export function SpenderControls() {
  const { state, dispatch } = useDemo();
  const status = state.spenderStatus;
  return (
    <Card>
      <Eyebrow>Spender</Eyebrow>
      <div className="mt-1 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <Avatar name={DEMO.spender.name} />
          <div>
          <h2 className="text-[17px] font-extrabold leading-[1.2]">{DEMO.spender.name}</h2>
          <p className="text-sm text-muted">
            {status === "active" && "Active · can pay approved sellers only"}
            {status === "paused" && "Paused by you · payments refused until resumed"}
            {status === "revoked" && "Revoked · no spending permission"}
          </p>
          </div>
        </div>
        <Badge tone={status === "active" ? "mint" : status === "paused" ? "amber" : "clay"}>
          {status}
        </Badge>
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {status === "active" && (
          <>
            <Button variant="danger" className="w-full py-4 text-base" onClick={() => dispatch({ type: "pause", at: nowLabel() })}>
              Pause {DEMO.spender.name.split(",")[0]} now
            </Button>
            <Button variant="ghost" onClick={() => dispatch({ type: "revoke", at: nowLabel() })}>
              Revoke permission
            </Button>
          </>
        )}
        {status === "paused" && (
          <>
            <Button className="w-full py-4 text-base" onClick={() => dispatch({ type: "resume", at: nowLabel() })}>Turn {DEMO.spender.name.split(",")[0]} back on</Button>
            <Button variant="ghost" onClick={() => dispatch({ type: "revoke", at: nowLabel() })}>
              Revoke permission
            </Button>
          </>
        )}
        {status === "revoked" && (
          <Button onClick={() => dispatch({ type: "reinstate", at: nowLabel() })}>
            Create fresh permission
          </Button>
        )}
      </div>
      <p className="mt-2 text-xs text-muted">
        Example controls — nothing changes outside this page. In the product, pause removes the spender
        signer (rule, sellers and cap history survive); revoke removes the whole rule and bites next
        ledger. Re-delegating after revoke starts fresh, including re-approving sellers; this demo
        restores the sample seller list so the walkthrough can continue.
      </p>
    </Card>
  );
}
