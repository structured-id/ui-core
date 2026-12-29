/**
 * A browser sign-in that still owes its second factor. The first factor's
 * answer names the factors that complete it, the factors it may enroll
 * first, and the CSRF token the browser sends with its pending cookie to
 * complete it. The record is kept until the completion ends it: a completion
 * whose outcome is unknown is repeated with the same token and receives the
 * sign-in it delivered.
 *
 * The page holds the record itself; the tab's session storage keeps a copy
 * so a reload can still complete it. Storage the browser denies only loses
 * that copy: a complete sign-in never needs it.
 */
import { StepUpMethod } from "@structured-id/proto/sid/v1/authn/auth";
import {
  rememberLogin,
  rememberedLogin,
  type UsedLogin,
} from "./rememberedLogins";

/** What a first-factor answer states about the sign-in it delivered. */
export interface FirstFactorAnswer {
  secondFactors: StepUpMethod[];
  enrollableFactors: StepUpMethod[];
  browserCsrf?: string;
}

/** A sign-in owing its second factor. */
export interface PendingSignIn {
  /** The enrolled factors that complete it; empty when it must enroll one first. */
  secondFactors: StepUpMethod[];
  /** The factors it may enroll first, when the account has none. */
  enrollableFactors: StepUpMethod[];
}

interface Kept extends PendingSignIn {
  csrf: string;
  /** The login it was started with, remembered once it completes. */
  login?: UsedLogin;
}

const KEY = "sid.pending-sign-in";

/** The CSRF header the sign-in surface checks with the pending cookie. */
const CSRF_HEADER = "x-csrf-token";

/** The record this page load holds; `undefined` until it read the tab's copy. */
let held: Kept | null | undefined;

/** The tab's session storage, or null where the browser denies it. */
function tabStorage(): Storage | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

function methods(value: unknown): StepUpMethod[] | null {
  return Array.isArray(value) && value.every((m) => typeof m === "number")
    ? (value as StepUpMethod[])
    : null;
}

/** The used login `value` holds, if it is one. */
function usedLogin(value: unknown): UsedLogin | undefined {
  const login = rememberedLogin(value);
  const authority = (value as { authority?: unknown } | undefined)?.authority;
  return login && typeof authority === "string"
    ? { ...login, authority }
    : undefined;
}

/** The tab's copy, none when it is absent, unreadable or not this module's. */
function stored(): Kept | null {
  try {
    const raw = tabStorage()?.getItem(KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw) as Record<string, unknown>;
    const secondFactors = methods(kept.secondFactors);
    const enrollableFactors = methods(kept.enrollableFactors);
    if (typeof kept.csrf !== "string" || !secondFactors || !enrollableFactors) {
      return null;
    }
    const login = usedLogin(kept.login);
    return {
      csrf: kept.csrf,
      secondFactors,
      enrollableFactors,
      ...(login ? { login } : {}),
    };
  } catch {
    return null;
  }
}

/** Keep `kept` as the record, its copy in the tab when the tab allows. */
function keep(kept: Kept | null): void {
  held = kept;
  try {
    const storage = tabStorage();
    if (kept) storage?.setItem(KEY, JSON.stringify(kept));
    else storage?.removeItem(KEY);
  } catch {
    // Without the copy a reload no longer completes the sign-in; this page
    // load still does.
  }
}

function current(): Kept | null {
  if (held === undefined) held = stored();
  return held;
}

/**
 * Keep the sign-in `answer` delivered when it still owes a factor; null when
 * the sign-in is complete. A new first factor replaces any earlier record.
 */
export function holdPendingSignIn(
  answer: FirstFactorAnswer,
): PendingSignIn | null {
  keep(null);
  const owed =
    answer.secondFactors.length > 0 || answer.enrollableFactors.length > 0;
  if (!owed) return null;
  if (!answer.browserCsrf) {
    throw new Error(
      "The issuer answered a pending sign-in without its CSRF token",
    );
  }
  const kept: Kept = {
    csrf: answer.browserCsrf,
    secondFactors: [...answer.secondFactors],
    enrollableFactors: [...answer.enrollableFactors],
  };
  keep(kept);
  return {
    secondFactors: kept.secondFactors,
    enrollableFactors: kept.enrollableFactors,
  };
}

/**
 * Record the step the pending sign-in still owes after the issuer accepted
 * one of its steps without delivering the session: the same sign-in, with
 * the same token, now completes with `remaining`. Nothing to record when no
 * sign-in is pending.
 */
export function holdRemainingStep(remaining: PendingSignIn): void {
  const kept = current();
  if (!kept) return;
  keep({
    ...kept,
    secondFactors: [...remaining.secondFactors],
    enrollableFactors: [...remaining.enrollableFactors],
  });
}

/** The sign-in this tab is completing, if any. */
export function pendingSignIn(): PendingSignIn | null {
  const kept = current();
  return kept
    ? {
        secondFactors: kept.secondFactors,
        enrollableFactors: kept.enrollableFactors,
      }
    : null;
}

/** The metadata a completion of the pending sign-in sends; empty without one. */
export function pendingSignInMeta(): Record<string, string> {
  const kept = current();
  return kept ? { [CSRF_HEADER]: kept.csrf } : {};
}

/**
 * Keep the login the pending sign-in was started with, to remember it in
 * this browser once the sign-in completes. Nothing to keep it with when no
 * sign-in is pending.
 */
export function holdPendingLogin(login: UsedLogin): void {
  const kept = current();
  if (kept) keep({ ...kept, login });
}

/** The pending sign-in completed: its session was delivered. */
export function completePendingSignIn(): void {
  const login = current()?.login;
  keep(null);
  if (login) rememberLogin(login);
}

/** End the pending sign-in without completing it. */
export function endPendingSignIn(): void {
  keep(null);
}
