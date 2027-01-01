import { beforeEach, describe, expect, it, vi } from "vitest";
import { RpcError } from "@protobuf-ts/runtime-rpc";
import { Any } from "@structured-id/proto/google/protobuf/any";
import { Status } from "@structured-id/proto/google/rpc/status";
import { ErrorInfo } from "@structured-id/proto/google/rpc/error_details";
import { StepUpMethod } from "@structured-id/proto/sid/v1/authn/auth";
import { base64encode } from "@protobuf-ts/runtime";
import { useSignInContext } from "./useSignInContext";
import type { SignInContextAnswer } from "./useAuthApi";
import { endSignInStepUp, signInStepUp } from "../signInStepUp";
import {
  endPendingSignIn,
  pendingSignIn,
  pendingSignInMeta,
} from "../pendingSignIn";

const RD =
  "https://sid.example.com/oauth2/authorize?client_id=c&request_uri=urn%3Aietf%3Aparams%3Aoauth%3Arequest_uri%3Ar";

const CONFIRMED: SignInContextAnswer = {
  issuer: "https://sid.example.com",
  clientName: "Notes",
  local: true,
  federation: false,
};

/** A refusal as SID states it: a status with its reason. */
function refusal(reason: string, code = "FAILED_PRECONDITION"): RpcError {
  const status = Status.toBinary(
    Status.create({
      code: 9,
      message: "refused",
      details: [
        Any.pack(
          ErrorInfo.create({ domain: "structured.id", reason }),
          ErrorInfo,
        ),
      ],
    }),
  );
  return new RpcError("refused", code, {
    "grpc-status-details-bin": base64encode(status),
  });
}

beforeEach(() => {
  endSignInStepUp();
  endPendingSignIn();
  sessionStorage.clear();
});

describe("reading the request a sign-in page completes", () => {
  // What is tested: the page sends its continuation as it arrived and is
  // confirmed with the client's name and the branches admitted.
  // Bug prevented: a page that starts a ceremony for a request its issuer
  // never confirmed, or that reads a different request than its own.
  it("confirms the page's own continuation", async () => {
    const read = vi.fn().mockResolvedValue(CONFIRMED);
    const { state, context, load } = useSignInContext(() => RD, read);
    await load();
    expect(read).toHaveBeenCalledExactlyOnceWith(RD);
    expect(state.value).toBe("confirmed");
    expect(context.value).toEqual(CONFIRMED);
  });

  // What is tested: without a continuation nothing is read and the page is
  // a direct sign-in to the account.
  // Bug prevented: a direct sign-in refused because it carries no request.
  it("reads nothing for a direct sign-in", async () => {
    const read = vi.fn();
    const { state, load } = useSignInContext(() => undefined, read);
    await load();
    expect(read).not.toHaveBeenCalled();
    expect(state.value).toBe("direct");
  });

  // What is tested: an issuer that says it cannot answer now refused
  // nothing, though it names a reason.
  // Bug prevented: a short outage of the installation's store shown as a
  // request that is no longer valid.
  it("offers a retry when the issuer cannot answer now", async () => {
    const read = vi
      .fn()
      .mockRejectedValue(refusal("DEPENDENCY_UNAVAILABLE", "UNAVAILABLE"));
    const { state, load } = useSignInContext(() => RD, read);
    await load();
    expect(state.value).toBe("failed");
  });

  // What is tested: the issuer's refusal is final, a transport failure is
  // retried.
  // Bug prevented: an expired request offered a retry that can never
  // succeed, or a network blip shown as an expired request.
  it("tells the issuer's refusal from an unreachable issuer", async () => {
    const read = vi
      .fn()
      .mockRejectedValueOnce(refusal("INVALID_CONTINUATION"))
      .mockRejectedValueOnce(new RpcError("fetch failed", "UNAVAILABLE"))
      .mockResolvedValueOnce(CONFIRMED);
    const { state, load } = useSignInContext(() => RD, read);
    await load();
    expect(state.value).toBe("refused");
    await load();
    expect(state.value).toBe("failed");
    await load();
    expect(state.value).toBe("confirmed");
  });

  // What is tested: a step-up the issuer offers is held with its CSRF token
  // for the step-up page, and a later answer without one keeps it.
  // Bug prevented: the step-up page with no methods to offer, or a step-up
  // whose answer was lost that cannot be repeated with its token.
  it("holds the step-up the issuer offers", async () => {
    const stepUp = {
      allowedMethods: [StepUpMethod.TOTP],
      browserCsrf: "csrf-1",
    };
    const read = vi
      .fn()
      .mockResolvedValueOnce({ ...CONFIRMED, stepUp })
      .mockResolvedValueOnce(CONFIRMED);
    const { load } = useSignInContext(() => RD, read);
    await load();
    expect(signInStepUp()).toEqual({ allowedMethods: [StepUpMethod.TOTP] });
    await load();
    expect(signInStepUp()).toEqual({ allowedMethods: [StepUpMethod.TOTP] });
  });

  // What is tested: a sign-in pending at the issuer for the request is held
  // as this tab's pending sign-in with its CSRF token, also when all it owes
  // is a registration, and a later answer without one keeps it.
  // Bug prevented: the required registration dropped because it is no method
  // to step up with, or a pending sign-in taken for a live session's step-up.
  it("holds the sign-in pending for the request", async () => {
    const pending = {
      secondFactors: [],
      enrollableFactors: [StepUpMethod.WEBAUTHN],
      browserCsrf: "csrf-2",
    };
    const read = vi
      .fn()
      .mockResolvedValueOnce({ ...CONFIRMED, pending })
      .mockResolvedValueOnce(CONFIRMED);
    const { load } = useSignInContext(() => RD, read);
    for (let answer = 0; answer < 2; answer++) {
      await load();
      expect(pendingSignIn()).toEqual({
        secondFactors: [],
        enrollableFactors: [StepUpMethod.WEBAUTHN],
      });
      expect(pendingSignInMeta()).toEqual({ "x-csrf-token": "csrf-2" });
      expect(signInStepUp()).toBeNull();
    }
  });
});
