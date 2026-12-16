/** Plain next-step guidance for the real testnet household flow. */
import type { SessionRole } from "./session-jar";
import { dedupeSellers } from "./seller-readiness";

export interface NextStepInput {
  actorRole: SessionRole;
  smartAccount: string | null;
  members: Array<{ role: string; status: string }>;
  sellers: Array<{
    id?: string;
    displayName?: string;
    status: string;
    claimAddress?: string | null;
    trustlineReady?: boolean | null;
  }>;
}

export interface NextStep {
  title: string;
  detail: string;
  actionLabel?: string;
  action:
    | "invite-spender"
    | "invite-seller"
    | "accept-seller-invite"
    | "deploy"
    | "pay"
    | "trustline"
    | "switch-payer"
    | "switch-spender"
    | "switch-seller"
    | "none";
}

export function householdNextStep(input: NextStepInput): NextStep {
  const spender = input.members.find((member) => member.role === "spender");
  const sellers = dedupeSellers(
    input.sellers.map((seller, index) => ({
      ...seller,
      id: seller.id ?? String(index),
      displayName: seller.displayName ?? "",
    })),
  );
  const approvedSeller = sellers.find((seller) => seller.status === "approved");
  const pendingSeller = sellers.find((seller) => seller.status !== "approved");

  if (!spender) {
    return input.actorRole === "payer"
      ? {
          title: "Next: invite the spender",
          detail: "Create the spender invite, then accept it on the spender phone or this phone for rehearsal.",
          actionLabel: "Invite spender",
          action: "invite-spender",
        }
      : {
          title: "Next: switch to payer and invite the spender",
          detail: "Your current role session is saved; switching will not lose it.",
          actionLabel: "Switch to payer",
          action: "switch-payer",
        };
  }
  if (spender.status !== "active") {
    return {
      title: "Next: spender accepts the invite",
      detail: "Open the single-use spender link in Chrome and enrol that phone. Payer session stays saved here.",
      action: "none",
    };
  }
  if (!approvedSeller) {
    if (pendingSeller) {
      return {
        title: "Next: seller accepts the invite",
        detail: "Open the saved seller invite in Chrome, enrol the seller PIN key, then sign the USDC trustline.",
        actionLabel: input.actorRole === "payer" ? undefined : "Switch to payer",
        action: input.actorRole === "payer" ? "accept-seller-invite" : "switch-payer",
      };
    }
    return input.actorRole === "payer"
      ? {
          title: "Next: invite a seller",
          detail: "Spender is active. Create a seller invite next; accepting it on this phone will keep payer and spender sessions saved.",
          actionLabel: "Invite seller",
          action: "invite-seller",
        }
      : {
          title: "Next: switch to payer and invite a seller",
          detail: "Spender is active, but no approved seller exists yet. Your spender session stays saved while you switch.",
          actionLabel: "Switch to payer",
          action: "switch-payer",
        };
  }
  if (approvedSeller.trustlineReady === false) {
    return input.actorRole === "seller"
      ? {
          title: "Next: sign the USDC trustline",
          detail:
            "This seller claim address cannot receive testnet USDC yet. In the Seller claim card, enter the seller PIN last and tap “Sign USDC trustline with PIN”. Payment stays blocked until this is done.",
          actionLabel: "Go to trustline",
          action: "trustline",
        }
      : {
          title: "Next: switch to seller and sign the USDC trustline",
          detail:
            "The approved seller cannot receive testnet USDC yet, so payment would fail. Switch to seller and sign the trustline in the Seller claim card first.",
          actionLabel: "Switch to seller",
          action: "switch-seller",
        };
  }
  if (!input.smartAccount) {
    return input.actorRole === "payer"
      ? {
          title: "Next: deploy + fund the ruled account",
          detail: "Spender and approved seller are ready. Activation builds cap + approved sellers into the account.",
          actionLabel: "Deploy + fund",
          action: "deploy",
        }
      : {
          title: "Next: switch to payer and deploy the ruled account",
          detail: "Spender and seller are ready; payer activation is the remaining setup step.",
          actionLabel: "Switch to payer",
          action: "switch-payer",
        };
  }
  if (input.actorRole === "spender") {
    return {
      title: "Next: pay the approved seller",
      detail: "In the payment card: choose the seller, enter a testnet amount within cap, enter the spender PIN last if asked, then sign.",
      actionLabel: "Go to payment",
      action: "pay",
    };
  }
  if (input.actorRole === "seller") {
    return {
      title: "Next: switch to spender and make the first payment",
      detail: "Seller claim is ready to receive testnet USDC. It is not naira bank/OPay credit.",
      actionLabel: "Switch to spender",
      action: "switch-spender",
    };
  }
  return {
    title: "Next: switch to spender and make the first payment",
    detail: "Ruled account is active. Payer session stays saved while spender pays the approved seller.",
    actionLabel: "Switch to spender",
    action: "switch-spender",
  };
}
