/** Resolve an enrolled actor in a household for session switch/recovery. */
import type { Db } from "@/lib/db/stores";
import type { SignerIdentity } from "./constants";
import type { SessionRole } from "./session-jar";
import { getBundle } from "./store";

export interface SessionTarget {
  householdId: string;
  actorId: string;
  role: SessionRole;
  name: string;
  status: string;
  signer: SignerIdentity | null;
}

export async function getSessionTarget(
  database: Db,
  target: { householdId: string; actorId: string; role: SessionRole },
): Promise<SessionTarget | null> {
  const bundle = await getBundle(database, target.householdId);
  if (!bundle) return null;
  if (target.role === "seller") {
    const seller = bundle.sellers.find((row) => row.id === target.actorId);
    if (!seller) return null;
    return {
      ...target,
      name: seller.displayName,
      status: seller.status,
      signer:
        seller.signerKind && seller.signerPublicKey
          ? {
              kind: seller.signerKind,
              publicKey: seller.signerPublicKey,
              ...(seller.credentialId ? { credentialId: seller.credentialId } : {}),
            }
          : null,
    };
  }
  const member = bundle.members.find(
    (row) => row.id === target.actorId && row.role === target.role,
  );
  if (!member) return null;
  return {
    ...target,
    name: member.firstName,
    status: member.status,
    signer:
      member.signerKind && member.signerPublicKey
        ? {
            kind: member.signerKind,
            publicKey: member.signerPublicKey,
            ...(member.credentialId ? { credentialId: member.credentialId } : {}),
          }
        : null,
  };
}
