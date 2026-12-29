/**
 * The logins a sign-in page suggests, and what it records of its own
 * sign-ins: a login is remembered once its sign-in is complete, so one that
 * still owes a second factor waits for it with the pending sign-in.
 */
import { ref } from "vue";
import { holdPendingLogin, type PendingSignIn } from "../pendingSignIn";
import {
  forgetLogin,
  rememberLogin,
  rememberedLogins,
  type SignInMethod,
} from "../rememberedLogins";

/** The remembered logins of the installation whose ceremonies run at `authority`. */
export function useRememberedLogins(authority: string) {
  const logins = ref(rememberedLogins(authority));

  /** Record `login`, which a sign-in with `method` just used. */
  function used(
    login: string,
    method: SignInMethod,
    result: { pending?: PendingSignIn | null },
  ): void {
    const entry = { authority, login, method };
    if (result.pending) holdPendingLogin(entry);
    else rememberLogin(entry);
  }

  /** Forget `login` in this browser. */
  function forget(login: string): void {
    forgetLogin(authority, login);
    logins.value = logins.value.filter((e) => e.login !== login);
  }

  return { logins, used, forget };
}
