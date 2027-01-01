import { describe, it, expect, vi, beforeEach } from "vitest";
import { setActivePinia, createPinia } from "pinia";
import { createApp, defineComponent } from "vue";
import { createRouter, createMemoryHistory } from "vue-router";
import { RpcError } from "@protobuf-ts/runtime-rpc";
import { base64encode } from "@protobuf-ts/runtime";
import { Any } from "@structured-id/proto/google/protobuf/any";
import { Status } from "@structured-id/proto/google/rpc/status";
import { ErrorInfo } from "@structured-id/proto/google/rpc/error_details";
import { StepUpMethod } from "@structured-id/proto/sid/v1/authn/auth";
import {
  SECOND_FACTOR_PATH,
  SIGN_IN_RETURN_PATH,
  authorizationContinuation,
  useLoginSuccess,
} from "./useLoginSuccess";
import { useAuthStore } from "../../stores/auth";

// Mock checkBffSession from BFF composable
vi.mock("../../composables/useBffAuth", () => ({
  checkBffSession: vi.fn(),
}));

import { checkBffSession } from "../../composables/useBffAuth";
const mockCheckBffSession = vi.mocked(checkBffSession);

// Helper: run composable inside a real Vue app with router + pinia, the
// current route at `at`.
async function withApp<T>(
  fn: () => T,
  at = "/",
): Promise<{ result: T; router: ReturnType<typeof createRouter> }> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/", component: { template: "<div />" } },
      { path: "/login", component: { template: "<div />" } },
      { path: "/account", component: { template: "<div />" } },
      { path: "/admin", component: { template: "<div />" } },
      { path: SECOND_FACTOR_PATH, component: { template: "<div />" } },
      { path: SIGN_IN_RETURN_PATH, component: { template: "<div />" } },
    ],
  });
  await router.push(at);
  await router.isReady();

  const pinia = createPinia();
  setActivePinia(pinia);

  let result: T;
  const App = defineComponent({
    setup() {
      result = fn();
      return () => null;
    },
  });

  const app = createApp(App);
  app.use(pinia);
  app.use(router);
  app.mount(document.createElement("div"));

  return { result: result!, router };
}

/** A refusal as SID states it: a status with its reason. */
function refusal(reason: string, code = "FAILED_PRECONDITION"): RpcError {
  const info = ErrorInfo.create({ domain: "structured.id", reason });
  const status = Status.create({ details: [Any.pack(info, ErrorInfo)] });
  return new RpcError("refused", code, {
    "grpc-status-details-bin": base64encode(Status.toBinary(status)),
  });
}

const ISSUER = "https://sid.example.com";
const HANDLE = "0123456789abcdef0123456789abcdef";
const CONTINUATION = `${ISSUER}/i/${HANDLE}/oauth2/authorize?client_id=app&request_uri=${encodeURIComponent("urn:ietf:params:oauth:request_uri:ref_1")}`;

describe("authorizationContinuation", () => {
  it("accepts the continuation of a request at the issuer", () => {
    expect(authorizationContinuation(CONTINUATION, ISSUER)).toBe(CONTINUATION);
    // The origin may be given as any URL of the installation.
    expect(authorizationContinuation(CONTINUATION, `${ISSUER}/account`)).toBe(
      CONTINUATION,
    );
  });

  // Bug prevented (dev): a base issuer (the platform's, or a standalone
  // installation's) has its authorization endpoint at the origin's root, and
  // a sign-in for it never returned to the request it was made for.
  it("accepts the continuation at a root-addressed issuer", () => {
    const root = `${ISSUER}/oauth2/authorize?client_id=app&request_uri=${encodeURIComponent("urn:ietf:params:oauth:request_uri:ref_1")}`;
    expect(authorizationContinuation(root, ISSUER)).toBe(root);
  });

  // Each substitution an attacker could make in `rd` is refused: another
  // origin, scheme or port, credentials, a fragment, another path, a full
  // request instead of a reference, extra or missing parameters.
  it("refuses everything else", () => {
    const ref = encodeURIComponent("urn:ietf:params:oauth:request_uri:ref_1");
    const at = (base: string) =>
      `${base}/i/${HANDLE}/oauth2/authorize?client_id=app&request_uri=${ref}`;
    for (const rd of [
      undefined,
      ["x"],
      "",
      "not a url",
      "javascript:alert(1)",
      at("https://evil.example.com"),
      at("http://sid.example.com"),
      at("https://sid.example.com:8443"),
      at("https://user:pw@sid.example.com"),
      `${CONTINUATION}#x`,
      `${ISSUER}/i/${HANDLE}/oauth2/token?client_id=app&request_uri=${ref}`,
      `${ISSUER}/oauth2/token?client_id=app&request_uri=${ref}`,
      `${ISSUER}/x/oauth2/authorize?client_id=app&request_uri=${ref}`,
      `${ISSUER}/oauth2/authorize?client_id=app&redirect_uri=https%3A%2F%2Fevil.example.com`,
      `https://evil.example.com/oauth2/authorize?client_id=app&request_uri=${ref}`,
      `${ISSUER}/i/NOTAHANDLE/oauth2/authorize?client_id=app&request_uri=${ref}`,
      `${ISSUER}/i/${HANDLE}/oauth2/authorize?client_id=app&redirect_uri=https%3A%2F%2Fevil.example.com`,
      `${CONTINUATION}&redirect_uri=https%3A%2F%2Fevil.example.com`,
      `${ISSUER}/i/${HANDLE}/oauth2/authorize?client_id=app&request_uri=https%3A%2F%2Fevil`,
      `${ISSUER}/i/${HANDLE}/oauth2/authorize?client_id=&request_uri=${ref}`,
    ]) {
      expect(authorizationContinuation(rd, ISSUER), String(rd)).toBeNull();
    }
    expect(authorizationContinuation(CONTINUATION, "not a url")).toBeNull();
  });
});

describe("useLoginSuccess (BFF cookie mode)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls checkBffSession and populates auth store on success", async () => {
    mockCheckBffSession.mockResolvedValue({
      sub: "subject-1",
      name: "Alice Smith",
      email: "alice@example.com",
      preferred_username: "alice",
    });

    const { result } = await withApp(() => useLoginSuccess("/account"));
    const auth = useAuthStore();

    await result.onLoginSuccess();

    expect(mockCheckBffSession).toHaveBeenCalled();
    expect(auth.isAuthenticated).toBe(true);
    expect(auth.displayName).toBe("Alice Smith");
    expect(auth.email).toBe("alice@example.com");
  });

  it("navigates to redirectTo after BFF session check", async () => {
    mockCheckBffSession.mockResolvedValue({ sub: "p1" });

    const { result, router } = await withApp(() => useLoginSuccess("/admin"));

    await result.onLoginSuccess();

    await router.isReady();
    expect(router.currentRoute.value.path).toBe("/admin");
  });

  it("navigates even if BFF session check fails", async () => {
    mockCheckBffSession.mockRejectedValue(new Error("Network error"));

    const { result, router } = await withApp(() => useLoginSuccess("/account"));
    const auth = useAuthStore();

    await result.onLoginSuccess();

    await router.isReady();
    expect(router.currentRoute.value.path).toBe("/account");
    // Auth state not set (session check failed)
    expect(auth.isAuthenticated).toBe(false);
  });

  // A sign-in an authorization request sent the user to returns the browser
  // to that request's continuation, and does not touch the app's session.
  it("returns to the authorization request it was sent from", async () => {
    const leaveTo = vi.fn();
    const { result, router } = await withApp(
      () => useLoginSuccess("/account", { issuerOrigin: ISSUER, leaveTo }),
      `/login?rd=${encodeURIComponent(CONTINUATION)}`,
    );

    await result.onLoginSuccess();

    expect(leaveTo).toHaveBeenCalledWith(CONTINUATION);
    expect(mockCheckBffSession).not.toHaveBeenCalled();
    expect(router.currentRoute.value.path).toBe("/login");
  });

  // An `rd` that is not exactly a continuation at this installation's issuer
  // is ignored: the user lands in the app, never at the given address.
  it("ignores an rd it did not validate", async () => {
    mockCheckBffSession.mockResolvedValue(null);
    const leaveTo = vi.fn();
    const readContext = vi.fn().mockRejectedValue(refusal("INVALID_STATE"));
    const { result, router } = await withApp(
      () =>
        useLoginSuccess("/account", {
          issuerOrigin: ISSUER,
          leaveTo,
          readContext,
        }),
      `/login?rd=${encodeURIComponent("https://evil.example.com/")}`,
    );

    await result.onLoginSuccess();

    expect(leaveTo).not.toHaveBeenCalled();
    expect(router.currentRoute.value.path).toBe("/account");
  });

  // A direct sign-in sent from the installation's console returns to the page
  // the user opened, on its own or a relocated host, once the installation
  // confirms that page with the sign-in complete. Bug prevented: an
  // administrator signing in for the console left in their account.
  it("returns to the console page the installation confirms", async () => {
    for (const page of [
      `${ISSUER}/admin/users?tab=roles`,
      "https://admin.example.com/users",
    ]) {
      const leaveTo = vi.fn();
      const readContext = vi.fn().mockResolvedValue({ issuer: ISSUER });
      const { result, router } = await withApp(
        () =>
          useLoginSuccess("/account", {
            issuerOrigin: ISSUER,
            leaveTo,
            readContext,
          }),
        `/login?rd=${encodeURIComponent(page)}`,
      );

      await result.onLoginSuccess();

      expect(readContext).toHaveBeenCalledExactlyOnceWith(page);
      expect(leaveTo).toHaveBeenCalledExactlyOnceWith(page);
      expect(router.currentRoute.value.path).toBe("/login");
    }
    expect(mockCheckBffSession).not.toHaveBeenCalled();
  });

  // The standard pages served by an application's own frontend stand at
  // another origin than the issuer: the request returns there once the
  // installation confirms it. Bug prevented: a user who registered or signed
  // in on the application's page was left in the account pages, the
  // application's request lost.
  it("returns to a request at another origin the installation confirms", async () => {
    const leaveTo = vi.fn();
    const readContext = vi.fn().mockResolvedValue({ issuer: ISSUER });
    const { result, router } = await withApp(
      () =>
        useLoginSuccess("/account", {
          issuerOrigin: "https://app.example.com",
          leaveTo,
          readContext,
        }),
      `/login?rd=${encodeURIComponent(CONTINUATION)}`,
    );

    await result.onLoginSuccess();

    expect(readContext).toHaveBeenCalledExactlyOnceWith(CONTINUATION);
    expect(leaveTo).toHaveBeenCalledExactlyOnceWith(CONTINUATION);
    expect(router.currentRoute.value.path).toBe("/login");
  });

  // What is tested: an installation that gives no answer refused nothing. The
  // completed sign-in waits on the return page with its request and the
  // issuer's route, and the read repeated there alone returns to it.
  // Bug prevented: a short outage right after the sign-in left the user in
  // the account pages with the application's request lost.
  it("keeps the request while the installation gives no answer", async () => {
    for (const unanswered of [
      new RpcError("fetch failed", "UNAVAILABLE"),
      refusal("DEPENDENCY_UNAVAILABLE", "UNAVAILABLE"),
    ]) {
      const leaveTo = vi.fn();
      const readContext = vi
        .fn()
        .mockRejectedValueOnce(unanswered)
        .mockRejectedValueOnce(unanswered)
        .mockResolvedValueOnce({ issuer: ISSUER });
      const { result, router } = await withApp(
        () =>
          useLoginSuccess("/account", {
            issuerOrigin: "https://app.example.com",
            leaveTo,
            readContext,
          }),
        `/login?route=%2Fi%2F0123abcd&rd=${encodeURIComponent(CONTINUATION)}`,
      );

      await result.onLoginSuccess();
      expect(router.currentRoute.value.path).toBe(SIGN_IN_RETURN_PATH);
      expect(router.currentRoute.value.query).toEqual({
        rd: CONTINUATION,
        route: "/i/0123abcd",
      });
      expect(readContext).toHaveBeenCalledOnce();

      expect(await result.returnToRequest()).toBe(false);
      expect(leaveTo).not.toHaveBeenCalled();
      expect(router.currentRoute.value.path).toBe(SIGN_IN_RETURN_PATH);

      expect(await result.returnToRequest()).toBe(true);
      expect(leaveTo).toHaveBeenCalledExactlyOnceWith(CONTINUATION);
    }
    expect(mockCheckBffSession).not.toHaveBeenCalled();
  });

  // The same request refused by the installation is another server's: it is
  // not followed, and not asked about again.
  it("follows no request at another origin the installation refuses", async () => {
    mockCheckBffSession.mockResolvedValue(null);
    const leaveTo = vi.fn();
    const readContext = vi.fn().mockRejectedValue(refusal("INVALID_STATE"));
    const { result, router } = await withApp(
      () =>
        useLoginSuccess("/account", {
          issuerOrigin: "https://app.example.com",
          leaveTo,
          readContext,
        }),
      `/login?rd=${encodeURIComponent(CONTINUATION)}`,
    );

    await result.onLoginSuccess();

    expect(readContext).toHaveBeenCalledExactlyOnceWith(CONTINUATION);
    expect(leaveTo).not.toHaveBeenCalled();
    expect(router.currentRoute.value.path).toBe("/account");
  });

  // A page the installation does not confirm, or an authorization endpoint's
  // address that is no valid continuation, is never followed; the latter is
  // not even asked about. Bug prevented: an open redirect through the
  // console's return.
  it("follows no page the installation refuses", async () => {
    mockCheckBffSession.mockResolvedValue(null);
    for (const [rd, asked] of [
      ["https://evil.example.com/", 1],
      [`${ISSUER}/oauth2/authorize?client_id=app`, 0],
      ["javascript:alert(1)", 0],
    ] as const) {
      const leaveTo = vi.fn();
      const readContext = vi.fn().mockRejectedValue(refusal("INVALID_STATE"));
      const { result, router } = await withApp(
        () =>
          useLoginSuccess("/account", {
            issuerOrigin: ISSUER,
            leaveTo,
            readContext,
          }),
        `/login?rd=${encodeURIComponent(rd)}`,
      );

      await result.onLoginSuccess();

      expect(readContext, rd).toHaveBeenCalledTimes(asked);
      expect(leaveTo, rd).not.toHaveBeenCalled();
      expect(router.currentRoute.value.path).toBe("/account");
    }
  });

  // Without an issuer origin no rd is followed at all.
  it("follows no rd without an issuer origin", async () => {
    mockCheckBffSession.mockResolvedValue(null);
    const leaveTo = vi.fn();
    const { result, router } = await withApp(
      () => useLoginSuccess("/account", { leaveTo }),
      `/login?rd=${encodeURIComponent(CONTINUATION)}`,
    );

    await result.onLoginSuccess();

    expect(leaveTo).not.toHaveBeenCalled();
    expect(router.currentRoute.value.path).toBe("/account");
  });

  // Regression: a sign-in that still owes its second factor went into the
  // app (or back to the authorization request) as if signed in. It goes to
  // the second-factor page instead, carrying the request it waits for, and
  // reads no app session.
  it("continues a sign-in owing its second factor to the factor's page", async () => {
    const leaveTo = vi.fn();
    const { result, router } = await withApp(
      () => useLoginSuccess("/account", { issuerOrigin: ISSUER, leaveTo }),
      `/login?rd=${encodeURIComponent(CONTINUATION)}`,
    );

    await result.onLoginSuccess({
      pending: { secondFactors: [StepUpMethod.TOTP], enrollableFactors: [] },
    });

    expect(router.currentRoute.value.path).toBe(SECOND_FACTOR_PATH);
    expect(router.currentRoute.value.query.rd).toBe(CONTINUATION);
    expect(leaveTo).not.toHaveBeenCalled();
    expect(mockCheckBffSession).not.toHaveBeenCalled();
  });

  // Regression: the factor page got the request (`rd`) alone. A
  // root-addressed issuer on a shared host names its route; without it the
  // factor page, opened afresh, read the request at the host root, another
  // issuer's address, and the issuer's federated entry was lost.
  it("keeps the issuer's route and federated entry on the way to the factor", async () => {
    const { result, router } = await withApp(
      () => useLoginSuccess("/account", { issuerOrigin: ISSUER }),
      `/login?route=%2Fi%2F0123abcd&federated=1&lang=en&rd=${encodeURIComponent(CONTINUATION)}`,
    );

    await result.onLoginSuccess({
      pending: { secondFactors: [StepUpMethod.TOTP], enrollableFactors: [] },
    });

    expect(router.currentRoute.value.path).toBe(SECOND_FACTOR_PATH);
    expect(router.currentRoute.value.query).toEqual({
      rd: CONTINUATION,
      route: "/i/0123abcd",
      federated: "1",
    });
  });

  it("navigates when BFF session returns null (cookie not yet set)", async () => {
    mockCheckBffSession.mockResolvedValue(null);

    const { result, router } = await withApp(() => useLoginSuccess("/account"));
    const auth = useAuthStore();

    await result.onLoginSuccess();

    await router.isReady();
    expect(router.currentRoute.value.path).toBe("/account");
    expect(auth.isAuthenticated).toBe(false);
  });
});
