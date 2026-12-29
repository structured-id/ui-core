import { beforeEach, describe, expect, it, vi } from "vitest";
import { RpcError } from "@protobuf-ts/runtime-rpc";
import { Any } from "@structured-id/proto/google/protobuf/any";
import { Status } from "@structured-id/proto/google/rpc/status";
import { ErrorInfo } from "@structured-id/proto/google/rpc/error_details";
import { base64encode } from "@protobuf-ts/runtime";

const calls = vi.hoisted(() => ({
  requestStepUp: vi.fn(),
  completeStepUp: vi.fn(),
  webAuthnRegistrationStart: vi.fn(),
  finishSignInPasskeyRegistration: vi.fn(),
  getPasskey: vi.fn(),
  createPasskey: vi.fn(),
}));

vi.mock("./useAuthApi", () => calls);
vi.mock("../../utils/passkey", async () => ({
  ...(await vi.importActual<object>("../../utils/passkey")),
  getPasskey: calls.getPasskey,
  createPasskey: calls.createPasskey,
}));

import { PasskeyError } from "../../utils/passkey";
import { useSignInPasskeyStep } from "./useSignInPasskeyStep";

/** A broken connection, as the gRPC-Web transport reports it. */
const lost = () => new RpcError("Failed to fetch", "INTERNAL");

/** A refusal the issuer answered with. */
function refused(reason: string, code = "FAILED_PRECONDITION") {
  const status = Status.create({
    code: 9,
    details: [
      Any.pack(
        ErrorInfo.create({ domain: "structured.id", reason }),
        ErrorInfo,
      ),
    ],
  });
  return new RpcError("refused", code, {
    "grpc-status-details-bin": base64encode(Status.toBinary(status)),
  });
}

const ASSERTION = new Uint8Array([7]);

beforeEach(() => {
  vi.resetAllMocks();
  let challenge = 0;
  calls.requestStepUp.mockImplementation(async () => ({
    challengeId: `c${++challenge}`,
    challenge: { oneofKind: "webauthnOptions", webauthnOptions: "{}" },
  }));
  calls.getPasskey.mockResolvedValue(ASSERTION);
  calls.webAuthnRegistrationStart.mockResolvedValue({ options: "{}" });
  calls.createPasskey.mockResolvedValue(new Uint8Array([1]));
});

describe("the assertion that finishes a sign-in", () => {
  // What is tested: a completion whose answer was lost is repeated as it was
  // sent, on the same challenge and with the same assertion.
  // Bug prevented: the repeat asked for a new challenge, which the issuer
  // refuses once the completion committed, so the created session was lost.
  it("repeats a completion without an answer as it was sent", async () => {
    calls.completeStepUp.mockRejectedValueOnce(lost()).mockResolvedValue({});
    const signedIn = vi.fn();
    const step = useSignInPasskeyStep(signedIn, true);

    await step.assertPasskey();
    expect(signedIn).not.toHaveBeenCalled();
    expect(step.error.value).not.toBeNull();

    await step.assertPasskey();
    expect(calls.requestStepUp).toHaveBeenCalledOnce();
    expect(calls.getPasskey).toHaveBeenCalledOnce();
    expect(calls.completeStepUp.mock.calls[1]).toEqual(
      calls.completeStepUp.mock.calls[0],
    );
    expect(signedIn).toHaveBeenCalledOnce();
    expect(step.error.value).toBeNull();
  });

  // What is tested: a refusal ends the attempt.
  // Bug prevented: a spent assertion sent again for ever.
  it("starts over after the issuer refused the assertion", async () => {
    calls.completeStepUp
      .mockRejectedValueOnce(refused("AUTHENTICATION_FAILED"))
      .mockResolvedValue({});
    const step = useSignInPasskeyStep(vi.fn(), true);

    await step.assertPasskey();
    await step.assertPasskey();

    expect(calls.requestStepUp).toHaveBeenCalledTimes(2);
    expect(calls.getPasskey).toHaveBeenCalledTimes(2);
    expect(calls.completeStepUp.mock.calls[1]?.[1]).toBe("c2");
  });

  // What is tested: a repeat the issuer refuses ends the kept attempt too,
  // so a completion that never arrived does not block a new one.
  it("starts over when the repeated completion is refused", async () => {
    calls.completeStepUp
      .mockRejectedValueOnce(lost())
      .mockRejectedValueOnce(refused("INVALID_STATE"))
      .mockResolvedValue({});
    const signedIn = vi.fn();
    const step = useSignInPasskeyStep(signedIn, true);

    await step.assertPasskey();
    await step.assertPasskey();
    await step.assertPasskey();

    expect(calls.requestStepUp).toHaveBeenCalledTimes(2);
    expect(signedIn).toHaveBeenCalledOnce();
  });

  // What is tested: a cancelled prompt sent nothing, so nothing is repeated.
  it("asks the authenticator again after a cancelled prompt", async () => {
    calls.getPasskey.mockRejectedValueOnce(
      new PasskeyError("cancelled", "dismissed"),
    );
    calls.completeStepUp.mockResolvedValue({});
    const signedIn = vi.fn();
    const step = useSignInPasskeyStep(signedIn, true);

    await step.assertPasskey();
    expect(calls.completeStepUp).not.toHaveBeenCalled();
    expect(step.error.value).toContain("cancelled");

    await step.assertPasskey();
    expect(calls.requestStepUp).toHaveBeenCalledTimes(2);
    expect(signedIn).toHaveBeenCalledOnce();
  });
});

describe("the registration a sign-in owes", () => {
  // What is tested: a finish whose connection broke is repeated with the
  // passkey already created.
  // Bug prevented: the transport reports a broken connection as a call error
  // too, which was taken for the issuer's refusal and made a second passkey.
  it("repeats a finish without an answer with the same passkey", async () => {
    calls.finishSignInPasskeyRegistration
      .mockRejectedValueOnce(lost())
      .mockResolvedValue("s");
    const signedIn = vi.fn();
    const step = useSignInPasskeyStep(signedIn);

    await step.registerPasskey();
    await step.registerPasskey();

    expect(calls.createPasskey).toHaveBeenCalledOnce();
    expect(calls.finishSignInPasskeyRegistration).toHaveBeenCalledTimes(2);
    expect(signedIn).toHaveBeenCalledExactlyOnceWith({ sessionId: "s" });
  });
});
