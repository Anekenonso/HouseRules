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
          detail: "The spender cannot pay until you resume access in Payer controls.",
          actionLabel: "Go to payer controls",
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
        detail: "The seller invite has not been accepted yet. After acceptance, the seller signs the USDC trustline.",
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
          title: "Next: sign the USDC trustline",
          detail: "Enter the seller PIN in the Seller claim card and tap “Sign USDC trustline with PIN”. Payment stays blocked until this is done.",
          actionLabel: "Go to trustline",
          action: "trustline",
        }
      : {
          title: "Seller trustline needed",
          detail: "The approved seller cannot receive testnet USDC yet. Switch to seller and sign the trustline first.",
          actionLabel: "Switch to seller",
          action: "switch-seller",
        };
  }
  if (!input.smartAccount) {
    return input.actorRole === "payer"
      ? {
          title: "Next: deploy + fund the ruled account",
          detail: "Spender and approved seller are ready. Activation builds the cap and approved sellers into the account.",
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
      title: paymentCount > 0 ? "Pay an approved seller" : "Next: make the first payment",
      detail: "Choose the seller and amount, enter your PIN last, then sign.",
      actionLabel: "Go to payment",
      action: "pay",
    };
  }
  if (input.actorRole === "seller") {
    return paymentCount > 0
      ? {
          title: "Seller claim is receiving payments",
          detail: "Your claim balance below is testnet USDC, not naira bank/OPay credit. Switch to spender only to make another payment.",
          actionLabel: "Switch to spender",
          action: "switch-spender",
        }
      : {
          title: "Ready to receive the first payment",
          detail: "Switch to spender to pay this seller. The claim balance is testnet USDC, not naira bank/OPay credit.",
          actionLabel: "Switch to spender",
          action: "switch-spender",
        };
  }
  return paymentCount > 0
    ? {
        title: "Household is active",
        detail: "Payments are recorded on the proof board. Switch to spender for another payment, or use Payer controls to pause or revoke.",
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
