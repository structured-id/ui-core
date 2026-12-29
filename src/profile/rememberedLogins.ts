/**
 * The logins used successfully on a sign-in page of this browser, kept only
 * in its local storage so the page can suggest them. An entry is what the
 * user would type again and a hint of how they signed in; it proves nothing,
 * and nothing is asked of a server about it.
 *
 * Local storage already separates origins; one origin can serve the sign-in
 * of several installations, so each `authority` (where its ceremonies run)
 * keeps its own list. A browser that denies storage only loses the
 * suggestions.
 */

/** How a remembered login signed in. */
export type SignInMethod = "password" | "passkey";

/** A login as it is suggested. */
export interface RememberedLogin {
  login: string;
  /** How it signed in last. */
  method?: SignInMethod;
}

/** A login used at `authority`. */
export interface UsedLogin extends RememberedLogin {
  authority: string;
}

const KEY = "sid.remembered-logins:";

/** What `value` holds of a remembered login; null when it is not one. */
export function rememberedLogin(value: unknown): RememberedLogin | null {
  if (typeof value !== "object" || value === null) return null;
  const { login, method } = value as Record<string, unknown>;
  if (typeof login !== "string" || !login) return null;
  return method === "password" || method === "passkey"
    ? { login, method }
    : { login };
}

/** The logins remembered for `authority`, the last used first. */
export function rememberedLogins(authority: string): RememberedLogin[] {
  try {
    const raw = localStorage.getItem(KEY + authority);
    const kept: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(kept)
      ? kept.flatMap((entry) => rememberedLogin(entry) ?? [])
      : [];
  } catch {
    return [];
  }
}

function keep(authority: string, logins: RememberedLogin[]): void {
  try {
    if (logins.length) {
      localStorage.setItem(KEY + authority, JSON.stringify(logins));
    } else {
      localStorage.removeItem(KEY + authority);
    }
  } catch {
    // Without storage there is nothing to suggest next time.
  }
}

/** Remember a login that signed in, as the last used of its authority. */
export function rememberLogin({ authority, login, method }: UsedLogin): void {
  const others = rememberedLogins(authority).filter((e) => e.login !== login);
  keep(authority, [method ? { login, method } : { login }, ...others]);
}

/** Forget `login` in this browser; accounts and sessions are not touched. */
export function forgetLogin(authority: string, login: string): void {
  keep(
    authority,
    rememberedLogins(authority).filter((e) => e.login !== login),
  );
}
