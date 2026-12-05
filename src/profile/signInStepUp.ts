/**
 * A step-up the issuer offered the sign-in page for the browser's live
 * session: the methods able to meet the request's requirements and the CSRF
 * token the page sends with its session cookie to step up. The record is kept
 * until a completion answers: a completion whose answer was lost is repeated
 * with the same token and receives the same new session cookie.
 *
 * The page holds the record itself; the tab's session storage keeps a copy so
 * a reload can still complete it. Storage the browser denies only loses that
 * copy.
 */
import { StepUpMethod } from "@structured-id/proto/sid/v1/authn/auth";

/** What the issuer offered: the methods able to meet the request. */
export interface SignInStepUp {
  allowedMethods: StepUpMethod[];
}

/** The offer as the sign-in context answers it. */
export interface StepUpOfferAnswer {
  allowedMethods: StepUpMethod[];
  browserCsrf: string;
}

interface Kept extends SignInStepUp {
  csrf: string;
}

const KEY = "sid.sign-in-step-up";

/** The CSRF header the sign-in surface checks with the session cookie. */
const CSRF_HEADER = "x-csrf-token";

/** The record this page load holds; `undefined` until it read the tab's copy. */
let held: Kept | null | undefined;

function tabStorage(): Storage | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

/** The tab's copy, none when it is absent, unreadable or not this module's. */
function stored(): Kept | null {
  try {
    const raw = tabStorage()?.getItem(KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw) as Record<string, unknown>;
    const methods = kept.allowedMethods;
    if (
      typeof kept.csrf !== "string" ||
      !Array.isArray(methods) ||
      !methods.every((m) => typeof m === "number")
    ) {
      return null;
    }
    return { csrf: kept.csrf, allowedMethods: methods as StepUpMethod[] };
  } catch {
    return null;
  }
}

function keep(kept: Kept | null): void {
  held = kept;
  try {
    const storage = tabStorage();
    if (kept) storage?.setItem(KEY, JSON.stringify(kept));
    else storage?.removeItem(KEY);
  } catch {
    // Without the copy a reload no longer completes the step-up; this page
    // load still does.
  }
}

function current(): Kept | null {
  if (held === undefined) held = stored();
  return held;
}

/**
 * Keep the step-up `offer` the sign-in context answered, replacing any
 * earlier one; none clears it. An offer without methods or a CSRF token is no
 * offer.
 */
export function holdSignInStepUp(
  offer: StepUpOfferAnswer | undefined,
): SignInStepUp | null {
  if (!offer || offer.allowedMethods.length === 0 || !offer.browserCsrf) {
    keep(null);
    return null;
  }
  const kept: Kept = {
    csrf: offer.browserCsrf,
    allowedMethods: [...offer.allowedMethods],
  };
  keep(kept);
  return { allowedMethods: kept.allowedMethods };
}

/** The step-up this tab was offered, if any. */
export function signInStepUp(): SignInStepUp | null {
  const kept = current();
  return kept ? { allowedMethods: kept.allowedMethods } : null;
}

/** The metadata a sign-in step-up sends; empty without an offer. */
export function signInStepUpMeta(): Record<string, string> {
  const kept = current();
  return kept ? { [CSRF_HEADER]: kept.csrf } : {};
}

/** End the offer: its completion delivered the new session cookie. */
export function endSignInStepUp(): void {
  keep(null);
}
