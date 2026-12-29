import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { RpcError } from "@protobuf-ts/runtime-rpc";
import { base64encode } from "@protobuf-ts/runtime";
import { Any } from "@structured-id/proto/google/protobuf/any";
import { Status } from "@structured-id/proto/google/rpc/status";
import { ErrorInfo } from "@structured-id/proto/google/rpc/error_details";
import {
  CredentialId,
  DeviceId,
  IdError,
  MissingIdError,
  PrincipalId,
  ProfileEmailId,
  ProfileId,
  SessionId,
} from "@structured-id/ids";
import {
  dismissPasskeyPrompt,
  fetchCredentials,
  fetchCurrentProfile,
  fetchPrincipals,
  fetchSessionListing,
  fetchSessions,
  removePrincipal,
  revokeCredential,
  revokeSession,
  updateCredentialLabel,
  updateProfile,
} from "./useIdentityApi";
import {
  ApplicationSessionState,
  ApplicationTermination,
} from "@structured-id/proto/sid/v1/authn/reported_session";

// Every IdentityService method the tests call, keyed by its client method name.
const rpc: Record<string, ReturnType<typeof vi.fn>> = {};

vi.mock("../../index", async () => ({
  getAccountTransport: vi.fn(),
  rpcRefusal: (await vi.importActual<object>("../../utils/rpcRefusal"))[
    "rpcRefusal" as never
  ],
}));

vi.mock("@structured-id/proto/sid/v1/identity/identity.client", () => ({
  // Called with `new`: a constructor mock must be a `function`, not an arrow.
  IdentityServiceClient: vi.fn().mockImplementation(function () {
    return new Proxy(
      {},
      { get: (_target, name: string) => (rpc[name] ??= vi.fn()) },
    );
  }),
}));

vi.mock("../auth", () => ({
  authMeta: () => ({}),
}));

const PROFILE = ProfileId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d20");
const SESSION = SessionId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d21");
const DEVICE = DeviceId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d22");
const CRED = CredentialId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d23");
const PRINCIPAL = PrincipalId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d24");
const EMAIL = ProfileEmailId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d25");
const ENDED = SessionId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d26");
const MALFORMED = { value: new Uint8Array(15) };

/** The RPC `name` answers `response` once. */
function answers(name: string, response: object) {
  rpc[name] ??= vi.fn();
  rpc[name].mockResolvedValueOnce({ response });
}

/** The request the RPC `name` was last called with. */
function sent(name: string): unknown {
  return rpc[name].mock.calls.at(-1)?.[0];
}

beforeEach(() => {
  for (const fn of Object.values(rpc)) fn.mockReset();
});

describe("own listings", () => {
  // Regression: the page sent the BFF subject as its ProfileId. A
  // self-service listing names no Profile; the server resolves the
  // caller's own from its session.
  it("names no Profile", async () => {
    answers("listSessions", { sessions: [], applicationSessions: [] });
    answers("listCredentials", { credentials: [] });
    answers("listPrincipals", { principals: [] });
    await fetchSessions();
    await fetchCredentials();
    await fetchPrincipals();
    expect(sent("listSessions")).toEqual({});
    expect(sent("listCredentials")).toEqual({});
    expect(sent("listPrincipals")).toEqual({});
  });

  it("reads each listed reference", async () => {
    answers("listSessions", {
      sessions: [
        { id: SESSION.toWire(), deviceId: DEVICE.toWire() },
        { id: SESSION.toWire() },
      ],
      applicationSessions: [],
    });
    // The published reading keeps answering the sessions alone.
    const [onDevice, without] = await fetchSessions();
    expect(onDevice.id.equals(SESSION)).toBe(true);
    expect(onDevice.deviceId?.equals(DEVICE)).toBe(true);
    expect(without.deviceId).toBeUndefined();

    answers("listPrincipals", {
      principals: [{ id: PRINCIPAL.toWire(), sourceEmailId: EMAIL.toWire() }],
    });
    const [principal] = await fetchPrincipals();
    expect(principal.id.equals(PRINCIPAL)).toBe(true);
    expect(principal.sourceEmailId?.equals(EMAIL)).toBe(true);
  });

  // Regression: the listing dropped what sites reported about their own
  // sessions, so the account page could never show it. Reports are kept,
  // including one under a session that is no longer listed (the issuer
  // ended it and the site's termination is still shown).
  it("keeps the sites' reports with the listing", async () => {
    answers("listSessions", {
      sessions: [{ id: SESSION.toWire() }],
      applicationSessions: [
        {
          sessionId: SESSION.toWire(),
          clientId: "notes",
          applicationSession: "local-1",
          state: ApplicationSessionState.SIGNED_IN,
          termination: ApplicationTermination.NONE,
        },
        {
          sessionId: ENDED.toWire(),
          clientId: "notes",
          applicationSession: "local-2",
          state: ApplicationSessionState.SIGNED_IN,
          termination: ApplicationTermination.UNCONFIRMED,
        },
      ],
    });
    const { sessions, applicationSessions } = await fetchSessionListing();
    expect(sessions).toHaveLength(1);
    expect(applicationSessions.map((r) => r.applicationSession)).toEqual([
      "local-1",
      "local-2",
    ]);
    expect(applicationSessions[0].sessionId.equals(SESSION)).toBe(true);
    expect(applicationSessions[1].sessionId.equals(ENDED)).toBe(true);
    expect(applicationSessions[1].termination).toBe(
      ApplicationTermination.UNCONFIRMED,
    );
  });

  // An answer that owes a reference and carries a missing or malformed one
  // fails here, not on a page that would act on it.
  it("refuses a missing or malformed reference", async () => {
    answers("listCredentials", { credentials: [{}] });
    await expect(fetchCredentials()).rejects.toBeInstanceOf(MissingIdError);
    answers("listSessions", {
      sessions: [{ id: MALFORMED }],
      applicationSessions: [],
    });
    await expect(fetchSessions()).rejects.toBeInstanceOf(IdError);
    answers("listSessions", {
      sessions: [],
      applicationSessions: [{ sessionId: MALFORMED, clientId: "notes" }],
    });
    await expect(fetchSessionListing()).rejects.toBeInstanceOf(IdError);
    answers("listPrincipals", {
      principals: [{ id: PRINCIPAL.toWire(), sourceEmailId: MALFORMED }],
    });
    await expect(fetchPrincipals()).rejects.toBeInstanceOf(IdError);
  });
});

describe("profile", () => {
  it("updates the profile it fetched, by its typed id", async () => {
    answers("getCurrentProfile", { profile: { id: PROFILE.toWire() } });
    const own = await fetchCurrentProfile();
    expect(own.id.equals(PROFILE)).toBe(true);

    answers("updateProfile", { profile: { id: PROFILE.toWire() } });
    await updateProfile(own.id, { givenName: "Alicia" });
    expect(sent("updateProfile")).toMatchObject({
      id: { value: PROFILE.toBytes() },
      givenName: "Alicia",
    });
  });

  it("refuses an answer without its profile", async () => {
    answers("getCurrentProfile", {});
    await expect(fetchCurrentProfile()).rejects.toBeInstanceOf(TypeError);
  });
});

describe("putting the passkey prompt off", () => {
  /** A sent call that carried `headers` and ends with `answer`. */
  function call(headers: Record<string, string>, answer: Promise<object>) {
    return Object.assign(answer, { requestHeaders: headers });
  }

  /** A refusal with SID's `reason`. */
  function refused(reason: string): RpcError {
    const status = Status.create({
      code: 9,
      message: "refused",
      details: [
        Any.pack(
          ErrorInfo.create({ domain: "structured.id", reason, metadata: {} }),
          ErrorInfo,
        ),
      ],
    });
    return new RpcError("refused", "FAILED_PRECONDITION", {
      "grpc-status-details-bin": base64encode(Status.toBinary(status)),
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    rpc.recordPasskeyPromptDismissal ??= vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // What is tested: a dismissal whose answer was lost is sent again with the
  // key and period of its first send.
  // Bug prevented: one "Not now" counted as two skips, the prompt growing
  // into a dialog earlier than the policy says.
  it("repeats an unanswered dismissal as the same command", async () => {
    const first = {
      "idempotency-key": '"k1"',
      "sid-operation-period": "7",
    };
    rpc.recordPasskeyPromptDismissal
      .mockImplementationOnce(() =>
        call(first, Promise.reject(new RpcError("lost", "UNAVAILABLE"))),
      )
      .mockImplementationOnce(() => call(first, Promise.resolve({})));
    const done = dismissPasskeyPrompt();
    await vi.runAllTimersAsync();
    await done;
    expect(
      rpc.recordPasskeyPromptDismissal.mock.calls.map((c) => c[1].meta),
    ).toEqual([{}, first]);
  });

  // What is tested: a definite refusal ends the command, and an installation
  // that never answers is not asked forever.
  // Bug prevented: a page calling a refusing installation in a loop.
  it("stops at a definite refusal and after its last try", async () => {
    rpc.recordPasskeyPromptDismissal.mockImplementation(() =>
      call({}, Promise.reject(refused("OPERATION_EXPIRED"))),
    );
    await expect(dismissPasskeyPrompt()).rejects.toThrow("refused");
    expect(rpc.recordPasskeyPromptDismissal).toHaveBeenCalledTimes(1);

    rpc.recordPasskeyPromptDismissal.mockReset();
    rpc.recordPasskeyPromptDismissal.mockImplementation(() =>
      call({}, Promise.reject(new RpcError("lost", "UNAVAILABLE"))),
    );
    const done = expect(dismissPasskeyPrompt()).rejects.toThrow("lost");
    await vi.runAllTimersAsync();
    await done;
    expect(rpc.recordPasskeyPromptDismissal).toHaveBeenCalledTimes(3);
  });
});

describe("record actions", () => {
  it("name each record by its binary identifier", async () => {
    answers("revokeSession", {});
    await revokeSession(SESSION);
    expect(sent("revokeSession")).toEqual({
      sessionId: { value: SESSION.toBytes() },
    });

    answers("revokeCredential", {});
    await revokeCredential(CRED);
    expect(sent("revokeCredential")).toEqual({
      credentialId: { value: CRED.toBytes() },
    });

    answers("updateCredential", { credential: { id: CRED.toWire() } });
    const renamed = await updateCredentialLabel(CRED, "laptop");
    expect(sent("updateCredential")).toEqual({
      credentialId: { value: CRED.toBytes() },
      label: "laptop",
    });
    expect(renamed.id.equals(CRED)).toBe(true);

    answers("removePrincipal", {});
    await removePrincipal(PRINCIPAL);
    expect(sent("removePrincipal")).toEqual({
      principalId: { value: PRINCIPAL.toBytes() },
    });
  });
});
