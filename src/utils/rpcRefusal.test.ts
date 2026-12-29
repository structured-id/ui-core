import { describe, it, expect } from "vitest";
import { RpcError } from "@protobuf-ts/runtime-rpc";
import { base64encode } from "@protobuf-ts/runtime";
import { Any } from "@structured-id/proto/google/protobuf/any";
import { Status } from "@structured-id/proto/google/rpc/status";
import {
  BadRequest,
  ErrorInfo,
  LocalizedMessage,
} from "@structured-id/proto/google/rpc/error_details";
import {
  CaptchaChallenge,
  CaptchaKind,
  ErrorReason,
} from "@structured-id/proto/sid/v1/common/errors";
import { GrpcWebFetchTransport } from "@protobuf-ts/grpcweb-transport";
import { OperationServiceClient } from "@structured-id/proto/sid/v1/common/operation.client";
import {
  MFA_CONTINUATION_TEXTS,
  REFUSAL_TEXTS,
  commandOutcomeUnknown,
  refusalMessage,
  rpcReason,
  rpcRefusal,
  SignInRefusedError,
} from "./rpcRefusal";

/** A refused call as the gRPC-Web transport raises it: the status in the trailer. */
function refused(
  details: Any[],
  message = "this%20password%20was%20used%20before",
): RpcError {
  const status = Status.create({ code: 9, message, details });
  return new RpcError(message, "FAILED_PRECONDITION", {
    "grpc-status-details-bin": base64encode(Status.toBinary(status)),
  });
}

const info = Any.pack(
  ErrorInfo.create({
    reason: "PASSWORD_REUSED",
    domain: "structured.id",
    metadata: {},
  }),
  ErrorInfo,
);

describe("commandOutcomeUnknown", () => {
  /** The failure the real transport raises when `fetch` behaves as given. */
  async function failure(fetch: typeof globalThis.fetch): Promise<unknown> {
    const transport = new GrpcWebFetchTransport({
      baseUrl: "https://sid.example.com",
      fetch,
    });
    try {
      await new OperationServiceClient(transport).getOperationPeriod({});
    } catch (e) {
      return e;
    }
    throw new Error("the call did not fail");
  }

  // What is tested: a broken connection and a proxy answering for a server
  // it lost leave the outcome open, as the transport really reports them.
  // Bug prevented: both arrive as an RpcError and passed for a refusal, so a
  // committed command was never repeated.
  it("is open without the server's own answer", async () => {
    expect(
      commandOutcomeUnknown(
        await failure(() => Promise.reject(new TypeError("Failed to fetch"))),
      ),
    ).toBe(true);
    for (const status of [502, 503, 504]) {
      expect(
        commandOutcomeUnknown(
          await failure(async () => new Response("", { status })),
        ),
      ).toBe(true);
    }
  });

  it("is settled by the server's refusal", () => {
    expect(commandOutcomeUnknown(refused([info]))).toBe(false);
  });
});

describe("rpcRefusal", () => {
  // The contract a page branches on is the (domain, reason) pair of ErrorInfo.
  it("reads the domain and reason from the status details", () => {
    expect(rpcRefusal(refused([info]))).toMatchObject({
      code: "FAILED_PRECONDITION",
      domain: "structured.id",
      reason: "PASSWORD_REUSED",
    });
    expect(rpcReason(refused([info]))).toBe("PASSWORD_REUSED");
  });

  // A sign-in asked for a CAPTCHA carries the challenge as its own detail;
  // the page solves that challenge. Without it the refusal named a
  // challenge no page could read, so the sign-in could never go through.
  it("reads the CAPTCHA challenge a refusal carries", () => {
    const asked = Any.pack(
      ErrorInfo.create({
        reason: "CAPTCHA_REQUIRED",
        domain: "structured.id",
        metadata: {},
      }),
      ErrorInfo,
    );
    const challenge = Any.pack(
      CaptchaChallenge.create({
        challengeId: "prefix:18:1:sig",
        kind: CaptchaKind.SID_POW,
        siteKey: "",
        difficulty: 18,
      }),
      CaptchaChallenge,
    );
    expect(rpcRefusal(refused([asked, challenge]))).toMatchObject({
      reasonCode: ErrorReason.CAPTCHA_REQUIRED,
      captcha: {
        challengeId: "prefix:18:1:sig",
        kind: CaptchaKind.SID_POW,
        difficulty: 18,
      },
    });
    expect(rpcRefusal(refused([info]))?.captcha).toBeNull();
  });

  // A reason is defined only within its domain: the same name from another
  // service (a proxied upstream, another edition) is not SID's reason, so a
  // page must not branch on it as if it were.
  it("reports a reason only for the domain asked about", () => {
    const foreign = Any.pack(
      ErrorInfo.create({
        reason: "PASSWORD_REUSED",
        domain: "upstream.example.com",
        metadata: {},
      }),
      ErrorInfo,
    );
    expect(rpcReason(refused([foreign]))).toBeNull();
    expect(rpcReason(refused([foreign]), "upstream.example.com")).toBe(
      "PASSWORD_REUSED",
    );
  });

  // gRPC percent-encodes the status message on the wire; people read it decoded.
  it("decodes the percent-encoded status message", () => {
    expect(rpcRefusal(refused([]))?.message).toBe(
      "this password was used before",
    );
  });

  it("prefers the server's text for people", () => {
    const localized = Any.pack(
      LocalizedMessage.create({ locale: "en", message: "Choose another." }),
      LocalizedMessage,
    );
    expect(refusalMessage(refused([info, localized]))).toBe("Choose another.");
  });

  // The status message is written for developers: people see the client's
  // text for the reason, never the message.
  it("shows the client's text for the reason", () => {
    expect(refusalMessage(refused([info]))).toBe(
      REFUSAL_TEXTS[ErrorReason.PASSWORD_REUSED],
    );
    expect(rpcRefusal(refused([info]))?.reasonCode).toBe(
      ErrorReason.PASSWORD_REUSED,
    );
  });

  // A refusal without SID's reason (a transport failure, another domain, a
  // reason this client does not know) has nothing for people but the
  // caller's own context.
  it("falls back to the caller's text without a known SID reason", () => {
    expect(refusalMessage(refused([]), "Failed to load")).toBe(
      "Failed to load",
    );
    const foreign = Any.pack(
      ErrorInfo.create({
        reason: "PASSWORD_REUSED",
        domain: "upstream.example.com",
        metadata: {},
      }),
      ErrorInfo,
    );
    expect(refusalMessage(refused([foreign]), "Failed to load")).toBe(
      "Failed to load",
    );
    const unknown = Any.pack(
      ErrorInfo.create({
        reason: "NOT_YET_DEFINED",
        domain: "structured.id",
        metadata: {},
      }),
      ErrorInfo,
    );
    expect(rpcRefusal(refused([unknown]))?.reasonCode).toBeNull();
    expect(refusalMessage(refused([unknown]), "Failed to load")).toBe(
      "Failed to load",
    );
  });

  // Every reason of the proto has a text: a reason added without one would
  // reach people as the bare fallback.
  it("has a text for every reason", () => {
    const texts: Partial<Record<ErrorReason, string>> = REFUSAL_TEXTS;
    for (const value of Object.values(ErrorReason)) {
      if (typeof value !== "number") continue;
      if (value === ErrorReason.ERROR_REASON_UNSPECIFIED) continue;
      expect(texts[value]).toBeTruthy();
    }
  });

  it("leaves any other error alone", () => {
    expect(rpcRefusal(new Error("boom"))).toBeNull();
    expect(rpcReason(new Error("boom"))).toBeNull();
    expect(refusalMessage(new Error("boom"))).toBe("boom");
    expect(refusalMessage("not an error", "Request failed")).toBe(
      "Request failed",
    );
  });

  // A password the device refused reads as the server's refusal of a sign-in,
  // never as the client's own wording, so a wrong password and an unknown
  // account look alike.
  it("shows a refused sign-in as the server's sign-in refusal", () => {
    const refused = new Error("invalid login");
    expect(
      refusalMessage(new SignInRefusedError(refused), "Login failed"),
    ).toBe(REFUSAL_TEXTS[ErrorReason.AUTHENTICATION_FAILED]);
  });

  // A refusal that names the fields it concerns lets the form show each
  // text under its field: the server's text for people when it sent one,
  // else its description.
  it("reads the field violations", () => {
    const bad = Any.pack(
      BadRequest.create({
        fieldViolations: [
          {
            field: "principal",
            description: "registration here accepts: email",
            reason: "PRINCIPAL_TYPE_NOT_ACCEPTED",
          },
          {
            field: "claim_token",
            description: "not the installation's token",
            reason: "",
            localizedMessage: LocalizedMessage.create({
              locale: "en",
              message: "This claim token is not valid.",
            }),
          },
        ],
      }),
      BadRequest,
    );
    const refusal = rpcRefusal(refused([info, bad]));
    expect(refusal?.fieldViolations).toEqual([
      {
        field: "principal",
        reason: "PRINCIPAL_TYPE_NOT_ACCEPTED",
        text: "registration here accepts: email",
      },
      {
        field: "claim_token",
        reason: null,
        text: "This claim token is not valid.",
      },
    ]);
    expect(rpcRefusal(refused([info]))?.fieldViolations).toEqual([]);
  });

  // Bug prevented: every MFA_REQUIRED read "Set up a second factor first.",
  // so a session that was only too old was told to set up a factor it may
  // already hold, and that setup was refused the same way. The text follows
  // what the server asks for in `continuation`.
  it("says what an MFA_REQUIRED refusal asks for", () => {
    const mfa = (continuation?: string) =>
      refused(
        [
          Any.pack(
            ErrorInfo.create({
              reason: "MFA_REQUIRED",
              domain: "structured.id",
              metadata: continuation ? { continuation } : {},
            }),
            ErrorInfo,
          ),
        ],
        "a%20stronger%20authentication%20is%20required",
      );
    expect(refusalMessage(mfa("reauthenticate"))).toBe(
      MFA_CONTINUATION_TEXTS.reauthenticate,
    );
    expect(refusalMessage(mfa("step_up"))).toBe(MFA_CONTINUATION_TEXTS.step_up);
    expect(refusalMessage(mfa("authenticate"))).toBe(
      MFA_CONTINUATION_TEXTS.authenticate,
    );
    expect(refusalMessage(mfa())).toBe(REFUSAL_TEXTS[ErrorReason.MFA_REQUIRED]);
    // A continuation this client does not know keeps the reason's text.
    expect(refusalMessage(mfa("later"))).toBe(
      REFUSAL_TEXTS[ErrorReason.MFA_REQUIRED],
    );
    expect(MFA_CONTINUATION_TEXTS.reauthenticate).not.toBe(
      REFUSAL_TEXTS[ErrorReason.MFA_REQUIRED],
    );
  });

  it("survives an unreadable trailer", () => {
    const err = new RpcError("m", "INTERNAL", {
      "grpc-status-details-bin": "!!!",
    });
    expect(rpcRefusal(err)).toMatchObject({ reason: null, message: "m" });
  });
});
