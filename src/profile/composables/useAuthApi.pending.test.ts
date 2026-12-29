import { beforeEach, describe, expect, it, vi } from "vitest";
import { RpcError } from "@protobuf-ts/runtime-rpc";
import { base64encode } from "@protobuf-ts/runtime";
import { OpaqueLoginId, SessionId } from "@structured-id/ids";
import { Any } from "@structured-id/proto/google/protobuf/any";
import { Status } from "@structured-id/proto/google/rpc/status";
import { ErrorInfo } from "@structured-id/proto/google/rpc/error_details";
import {
  StepUpMethod,
  finishSignInPasskeyRegistration,
  opaqueLoginFinish,
  readSignInContext,
  startTotpEnrollment,
  verifyRecoveryCode,
  verifyTotp,
} from "./useAuthApi";
import {
  endPendingSignIn,
  pendingSignIn,
  pendingSignInMeta,
} from "../pendingSignIn";

/** A call refused with SID's `reason`, as the gRPC-Web transport raises it. */
function refused(reason: string): RpcError {
  const status = Status.create({
    code: 9,
    message: reason,
    details: [
      Any.pack(
        ErrorInfo.create({ domain: "structured.id", reason, metadata: {} }),
        ErrorInfo,
      ),
    ],
  });
  return new RpcError(reason, "FAILED_PRECONDITION", {
    "grpc-status-details-bin": base64encode(Status.toBinary(status)),
  });
}

// The AuthService methods by client method name, separately for the sign-in
// surface and the account API.
const rpc: Record<string, Record<string, ReturnType<typeof vi.fn>>> = {
  signIn: {},
  account: {},
};

vi.mock("../../index", () => ({
  getTransport: vi.fn(() => "signIn"),
  getAccountTransport: vi.fn(() => "account"),
}));

vi.mock("@structured-id/proto/sid/v1/authn/auth.client", () => ({
  // Called with `new`: a constructor mock must be a `function`, not an arrow.
  AuthServiceClient: vi.fn().mockImplementation(function (surface: string) {
    const methods = rpc[surface];
    return new Proxy(
      {},
      { get: (_target, name: string) => (methods[name] ??= vi.fn()) },
    );
  }),
}));

vi.mock("../auth", () => ({
  authMeta: () => ({}),
}));

const SESSION = SessionId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d10");
const LOGIN = OpaqueLoginId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d16");

function call(surface: "signIn" | "account", name: string) {
  return (rpc[surface][name] ??= vi.fn());
}

/** The options the RPC `name` was last called with. */
function metaOf(surface: "signIn" | "account", name: string): unknown {
  return call(surface, name).mock.calls.at(-1)?.[1]?.meta;
}

async function signInOwingTotp() {
  call("signIn", "opaqueLoginFinish").mockResolvedValueOnce({
    response: {
      sessionId: SESSION.toWire(),
      expiresIn: 300n,
      secondFactors: [StepUpMethod.TOTP],
      enrollableFactors: [],
      browserCsrf: "csrf-1",
    },
  });
  return opaqueLoginFinish("alice", new Uint8Array(), LOGIN);
}

beforeEach(() => {
  endPendingSignIn();
  sessionStorage.clear();
  for (const surface of Object.values(rpc)) {
    for (const fn of Object.values(surface)) fn.mockReset();
  }
});

describe("the context of the request a page completes", () => {
  // What is tested: a live session's step-up and a sign-in pending for the
  // request are answered apart, the pending one with the registration it owes.
  // Bug prevented: the pending sign-in taken for a step-up, which has no
  // place for a registration and leaves for the application after a factor.
  it("tells a pending sign-in from a step-up", async () => {
    const context = {
      issuer: "https://sid.example.com",
      clientName: "Notes",
      admittedBranches: [],
    };
    const offer = {
      allowedMethods: [StepUpMethod.WEBAUTHN, StepUpMethod.TOTP],
      enrollableFactors: [],
      browserCsrf: "csrf-1",
    };
    call("signIn", "getSignInContext")
      .mockResolvedValueOnce({ response: { ...context, stepUp: offer } })
      .mockResolvedValueOnce({
        response: {
          ...context,
          pendingSignIn: {
            allowedMethods: [],
            enrollableFactors: [StepUpMethod.WEBAUTHN],
            browserCsrf: "csrf-2",
          },
        },
      });

    const live = await readSignInContext("rd");
    expect(live.stepUp).toEqual({
      allowedMethods: offer.allowedMethods,
      browserCsrf: "csrf-1",
    });
    expect(live.pending).toBeUndefined();

    const returned = await readSignInContext("rd");
    expect(returned.stepUp).toBeUndefined();
    expect(returned.pending).toEqual({
      secondFactors: [],
      enrollableFactors: [StepUpMethod.WEBAUTHN],
      browserCsrf: "csrf-2",
    });
  });
});

describe("a browser sign-in owing its second factor", () => {
  // Regression: the answer's factors and CSRF token were dropped, so the
  // completion went without the token and the server refused it.
  it("is kept from the password sign-in's answer", async () => {
    const finished = await signInOwingTotp();
    expect(finished.pending).toEqual({
      secondFactors: [StepUpMethod.TOTP],
      enrollableFactors: [],
    });
    expect(pendingSignIn()).toEqual(finished.pending);
  });

  it("sends its CSRF token with the completion and ends with the session", async () => {
    await signInOwingTotp();
    call("signIn", "verifyTotp").mockResolvedValueOnce({
      response: { verified: true, sessionId: SESSION.toWire() },
    });

    await verifyTotp("123456");

    expect(metaOf("signIn", "verifyTotp")).toEqual({
      "x-csrf-token": "csrf-1",
    });
    expect(pendingSignIn()).toBeNull();
  });

  // An unknown outcome may have committed: the record stays, so the same
  // completion is repeated with the same token and receives the sign-in.
  it("keeps the record when the completion's outcome is unknown", async () => {
    await signInOwingTotp();
    call("signIn", "verifyRecoveryCode").mockRejectedValueOnce(
      new RpcError("lost", "UNAVAILABLE"),
    );

    await expect(verifyRecoveryCode("AAAA-BBBB-CCCC")).rejects.toThrow();

    expect(pendingSignIn()).not.toBeNull();
    expect(metaOf("signIn", "verifyRecoveryCode")).toEqual({
      "x-csrf-token": "csrf-1",
    });
  });

  // Regression: a verified code that left only the passkey registration was
  // remembered by the page alone, so a reload asked again for the factor
  // already spent. The record now names the step that remains.
  it("records the passkey registration a verified code leaves", async () => {
    await signInOwingTotp();
    call("signIn", "verifyTotp").mockResolvedValueOnce({
      response: { verified: true, enrollableFactors: [StepUpMethod.WEBAUTHN] },
    });

    await verifyTotp("123456");

    expect(pendingSignIn()).toEqual({
      secondFactors: [],
      enrollableFactors: [StepUpMethod.WEBAUTHN],
    });
    expect(pendingSignInMeta()).toEqual({ "x-csrf-token": "csrf-1" });
  });

  // Regression: a registered passkey whose assertion the issuer asked for
  // was remembered by the page alone, so a reload offered to register
  // another one. The record now names the assertion that remains.
  it("records the assertion a registered passkey leaves", async () => {
    await signInOwingTotp();
    call("signIn", "webAuthnRegistrationFinish").mockRejectedValueOnce(
      refused("STEP_UP_REQUIRED"),
    );

    await expect(
      finishSignInPasskeyRegistration(new Uint8Array([1])),
    ).rejects.toThrow();

    expect(pendingSignIn()).toEqual({
      secondFactors: [StepUpMethod.WEBAUTHN],
      enrollableFactors: [],
    });
    expect(pendingSignInMeta()).toEqual({ "x-csrf-token": "csrf-1" });
  });

  // A finish whose outcome is unknown changes nothing: the same finish is
  // repeated against the same step.
  it("keeps the owed registration when the finish's outcome is unknown", async () => {
    await signInOwingTotp();
    call("signIn", "verifyTotp").mockResolvedValueOnce({
      response: { verified: true, enrollableFactors: [StepUpMethod.WEBAUTHN] },
    });
    await verifyTotp("123456");
    call("signIn", "webAuthnRegistrationFinish").mockRejectedValueOnce(
      new RpcError("lost", "UNAVAILABLE"),
    );

    await expect(
      finishSignInPasskeyRegistration(new Uint8Array([1])),
    ).rejects.toThrow();

    expect(pendingSignIn()).toEqual({
      secondFactors: [],
      enrollableFactors: [StepUpMethod.WEBAUTHN],
    });
  });

  // The first TOTP enrollment of a sign-in goes to the sign-in surface with
  // the pending token; from the account pages it stays on the account API.
  it("enrolls its first factor on the sign-in surface", async () => {
    await signInOwingTotp();
    call("signIn", "startTotpEnrollment").mockResolvedValueOnce({
      response: {},
    });
    call("account", "startTotpEnrollment").mockResolvedValueOnce({
      response: {},
    });

    await startTotpEnrollment("sign-in");
    await startTotpEnrollment();

    expect(metaOf("signIn", "startTotpEnrollment")).toEqual({
      "x-csrf-token": "csrf-1",
    });
    expect(metaOf("account", "startTotpEnrollment")).toEqual({});
  });
});
