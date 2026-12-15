/**
 * UNVERIFIED: passkey enrolment, smart-account deploy/sign, and policy
 * rejection have not been proven in this app scaffold. The kit is loaded
 * lazily so demo pages never imply a live ceremony happened.
 */
export async function loadSmartAccountKit() {
  return import("smart-account-kit");
}
export const PASSKEY_STATUS = "UNVERIFIED \u2014 spike gate must prove passkey auth + policy rejection on testnet" as const;
