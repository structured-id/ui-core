/**
 * The invitation a user opened from a notice another installation delivered:
 * the page's address carries its reference, which is no secret and admits
 * nobody by itself. The sign-in that follows names it to the issuer the user
 * signs in through, which confirms it was delivered to them. The browser
 * leaves the pages between the two, so this tab keeps it.
 */
import { accountSitePrefix } from "./surfaces";

/** What the tab keeps: the reference and the request it was first used for. */
interface Arrived {
  reference: string;
  rd?: string;
}

/** Two installations on one host keep theirs apart. */
const key = () => `sid.invitation:${accountSitePrefix()}`;

/** The tab's storage; none where the browser denies it. */
function storage(): Storage | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

/** `value` when it is an invitation's reference: 16 bytes in base64url. */
export function invitationReference(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9_-]{22}$/.test(value)
    ? value
    : null;
}

/** Keep `reference` for the next sign-in of this tab. */
export function keepInvitation(reference: string): void {
  storage()?.setItem(key(), JSON.stringify({ reference } satisfies Arrived));
}

/** No later sign-in names the invitation. */
export function forgetInvitation(): void {
  storage()?.removeItem(key());
}

/**
 * The invitation the sign-in completing `rd` names: the kept one belongs to
 * the first request it is read for, and to no other.
 */
export function arrivedInvitation(rd: unknown): string | null {
  if (typeof rd !== "string") return null;
  const kept = storage()?.getItem(key());
  if (!kept) return null;
  let arrived: Partial<Arrived> | null = null;
  try {
    arrived = JSON.parse(kept);
  } catch {
    // Not written by this page: dropped below.
  }
  const reference = invitationReference(arrived?.reference);
  if (reference === null || (arrived?.rd ?? rd) !== rd) {
    forgetInvitation();
    return null;
  }
  storage()?.setItem(key(), JSON.stringify({ reference, rd }));
  return reference;
}
