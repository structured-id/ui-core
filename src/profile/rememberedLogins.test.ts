import { beforeEach, describe, expect, it } from "vitest";
import { StepUpMethod } from "@structured-id/proto/sid/v1/authn/auth";
import { useRememberedLogins } from "./composables/useRememberedLogins";
import {
  completePendingSignIn,
  endPendingSignIn,
  holdPendingSignIn,
  holdRemainingStep,
} from "./pendingSignIn";
import {
  forgetLogin,
  rememberLogin,
  rememberedLogins,
} from "./rememberedLogins";

const HERE = "/i/aaaa";
const THERE = "/i/bbbb";

beforeEach(() => {
  endPendingSignIn();
  localStorage.clear();
  sessionStorage.clear();
});

describe("remembered logins", () => {
  // What is tested: the last used login comes first with its last method,
  // and using one again moves it instead of repeating it.
  // Bug prevented: one login listed twice, or a stale method hint.
  it("lists each login once, the last used first", () => {
    rememberLogin({ authority: HERE, login: "alice", method: "password" });
    rememberLogin({ authority: HERE, login: "bob", method: "password" });
    rememberLogin({ authority: HERE, login: "alice", method: "passkey" });
    expect(rememberedLogins(HERE)).toEqual([
      { login: "alice", method: "passkey" },
      { login: "bob", method: "password" },
    ]);
  });

  // What is tested: two installations on one origin keep separate lists.
  // Bug prevented: a login of one installation shown on another's page.
  it("keeps each authority's logins apart", () => {
    rememberLogin({ authority: HERE, login: "alice" });
    expect(rememberedLogins(THERE)).toEqual([]);
    forgetLogin(THERE, "alice");
    expect(rememberedLogins(HERE)).toEqual([{ login: "alice" }]);
  });

  // What is tested: only the login and the method are stored.
  // Bug prevented: a session or account identifier written beside the hint.
  it("stores nothing but the login and its method", () => {
    rememberLogin({
      authority: HERE,
      login: "alice",
      method: "password",
      sessionId: "s-1",
    } as never);
    expect(localStorage.length).toBe(1);
    expect(JSON.parse(localStorage.getItem(localStorage.key(0)!)!)).toEqual([
      { login: "alice", method: "password" },
    ]);
  });

  // What is tested: what the storage holds is untrusted input.
  // Bug prevented: a page broken by an edited or older entry.
  it("reads only entries that are logins", () => {
    rememberLogin({ authority: HERE, login: "alice" });
    const key = localStorage.key(0)!;
    localStorage.setItem(
      key,
      JSON.stringify([
        null,
        "x",
        { login: 1 },
        { login: "" },
        { login: "bob", method: "sms" },
      ]),
    );
    expect(rememberedLogins(HERE)).toEqual([{ login: "bob" }]);
    for (const raw of ["{not json", '{"login":"bob"}']) {
      localStorage.setItem(key, raw);
      expect(rememberedLogins(HERE)).toEqual([]);
    }
  });

  // What is tested: a browser that denies storage only has no suggestions.
  // Bug prevented: a completed sign-in failing because its hint could not
  // be written.
  it("works without local storage", () => {
    const given = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("denied", "SecurityError");
      },
    });
    try {
      rememberLogin({ authority: HERE, login: "alice" });
      forgetLogin(HERE, "alice");
      expect(rememberedLogins(HERE)).toEqual([]);
    } finally {
      Object.defineProperty(window, "localStorage", given!);
    }
  });
});

describe("the logins a sign-in page records", () => {
  const owing = {
    secondFactors: [StepUpMethod.TOTP],
    enrollableFactors: [],
    browserCsrf: "csrf-1",
  };

  // What is tested: a complete sign-in is remembered at once, and forgetting
  // a login removes it from the page and from the storage, the others kept.
  // Bug prevented: a forgotten login back after a reload.
  it("remembers a complete sign-in and forgets on request", () => {
    const page = useRememberedLogins(HERE);
    page.used("alice", "password", { pending: null });
    page.used("bob", "passkey", {});
    const reloaded = useRememberedLogins(HERE);
    reloaded.forget("alice");
    expect(reloaded.logins.value.map((e) => e.login)).toEqual(["bob"]);
    expect(rememberedLogins(HERE).map((e) => e.login)).toEqual(["bob"]);
  });

  // What is tested: a sign-in owing its second factor is remembered only
  // when it completes, through every step it still owed.
  // Bug prevented: a login suggested although its sign-in never finished.
  it("waits for the second factor", () => {
    const pending = holdPendingSignIn(owing);
    useRememberedLogins(HERE).used("alice", "password", { pending });
    expect(rememberedLogins(HERE)).toEqual([]);
    holdRemainingStep({
      secondFactors: [],
      enrollableFactors: [StepUpMethod.WEBAUTHN],
    });
    completePendingSignIn();
    expect(rememberedLogins(HERE)).toEqual([
      { login: "alice", method: "password" },
    ]);
  });

  // What is tested: a pending sign-in that ends without completing, or is
  // replaced by another first factor, leaves nothing.
  // Bug prevented: the abandoned login remembered with the next sign-in.
  it("keeps nothing of an abandoned sign-in", () => {
    const pending = holdPendingSignIn(owing);
    useRememberedLogins(HERE).used("alice", "password", { pending });
    holdPendingSignIn(owing);
    completePendingSignIn();
    expect(rememberedLogins(HERE)).toEqual([]);
  });
});
