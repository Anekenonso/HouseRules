/** Plain next-step guidance for the real testnet household flow. */
import type { SessionRole } from "./session-jar";
import { dedupeSellers } from "./seller-readiness";

export interface NextStepInput {
  actorRole: SessionRole;
  smartAccount: string | null;
  chainStatus?: string | null;
  paymentCount?: number;
  refusalCount?: number;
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
    | "resume"
    | "proof"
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
  const paymentCount = input.paymentCount ?? 0;
  const paused = input.chainStatus === "paused" || spender?.status === "paused";
  const revoked = input.chainStatus === "revoked" || spender?.status === "revoked";

  if (revoked) {
    return input.actorRole === "payer"
      ? {
          title: "Spender access revoked",
          detail: "This spender can no longer pay. Invite a new spender only when you are ready to set up access again.",
          actionLabel: "Invite a spender",
          action: "invite-spender",
        }
      : {
          title: "Spender access revoked",
          detail: "Payments are stopped. Ask the payer if access should be set up again.",
          actionLabel: input.actorRole === "seller" ? "Switch to payer" : undefined,
          action: input.actorRole === "seller" ? "switch-payer" : "none",
        };
  }
  if (paused) {
    return input.actorRole === "payer"
      ? {
          title: "Payments paused",
          detail: "The spender cannot pay until you resume access in your controls.",
          actionLabel: "Go to controls",
          action: "resume",
        }
      : input.actorRole === "spender"
        ? {
            title: "Payments paused by the payer",
            detail: "You cannot pay right now. Ask the payer to resume access when ready.",
            action: "none",
          }
        : {
            title: "Payments paused",
            detail: "The payer has paused spender payments. No new payment can arrive until access resumes.",
            actionLabel: "Switch to payer",
            action: "switch-payer",
          };
  }
  if (!spender) {
    return input.actorRole === "payer"
      ? {
          title: "Next: invite the spender",
          detail: "Create the spender invite, then send the copy button link to the spender.",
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
  if (spender.status === "invited") {
    return {
      title: "Waiting for the spender to accept",
      detail: "The spender invite has not been accepted yet. Copy the pending invite again only if they still need it.",
      action: "none",
    };
  }
  if (!approvedSeller) {
    if (pendingSeller) {
      return {
        title: "Waiting for the seller to accept",
        detail: "The seller invite has not been accepted yet. After acceptance, the seller makes their account ready to receive.",
        action: "none",
      };
    }
    return input.actorRole === "payer"
      ? {
          title: "Next: invite a seller",
          detail: "Spender is ready. Create a seller invite next.",
          actionLabel: "Invite seller",
          action: "invite-seller",
        }
      : {
          title: "Next: switch to payer and invite a seller",
          detail: "Spender is ready, but no approved seller exists yet.",
          actionLabel: "Switch to payer",
          action: "switch-payer",
        };
  }
  if (approvedSeller.trustlineReady === false) {
    return input.actorRole === "seller"
      ? {
          title: "Next: make ready to receive",
          detail: "Enter your PIN in the money card and tap “Make ready to receive”. Payment stays blocked until this is done.",
          actionLabel: "Make ready",
          action: "trustline",
        }
      : {
          title: "Seller not ready to receive",
          detail: "The approved seller cannot receive test dollars yet. Switch to seller and make the account ready first.",
          actionLabel: "Switch to seller",
          action: "switch-seller",
        };
  }
  if (!input.smartAccount) {
    return input.actorRole === "payer"
      ? {
          title: "Next: switch on the rules",
          detail: "Spender and approved seller are ready. Switching on adds the cap and approved sellers.",
          actionLabel: "Switch on",
          action: "deploy",
        }
      : {
          title: "Next: switch to payer and switch on the rules",
          detail: "Spender and seller are ready; the payer switching on the rules is the last setup step.",
          actionLabel: "Switch to payer",
          action: "switch-payer",
        };
  }
  if (input.actorRole === "spender") {
    return {
      title: paymentCount > 0 ? "Pay an approved seller" : "Next: make the first payment",
      detail: "Choose the seller and amount, enter your PIN last, then confirm.",
      actionLabel: "Go to payment",
      action: "pay",
    };
  }
  if (input.actorRole === "seller") {
    return paymentCount > 0
      ? {
          title: "You are receiving payments",
          detail: "Your balance below is test dollars, not naira in a bank or OPay account. Switch to spender only to make another payment.",
          actionLabel: "Switch to spender",
          action: "switch-spender",
        }
      : {
          title: "Ready to receive the first payment",
          detail: "Switch to spender to pay this seller. The balance is test dollars, not naira in a bank or OPay account.",
          actionLabel: "Switch to spender",
          action: "switch-spender",
        };
  }
  return paymentCount > 0
    ? {
        title: "Household is active",
        detail: "Payments are saved as public receipts. Switch to spender for another payment, or use your controls to pause or revoke.",
        actionLabel: "Switch to spender",
        action: "switch-spender",
      }
    : {
        title: "Ready for the first payment",
        detail: "Switch to spender to pay the approved seller. Your payer session stays saved.",
        actionLabel: "Switch to spender",
        action: "switch-spender",
      };
}
