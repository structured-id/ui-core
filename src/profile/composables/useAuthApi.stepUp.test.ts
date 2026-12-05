import { beforeEach, describe, expect, it, vi } from "vitest";
import { StepUpMethod, completeStepUp, requestStepUp } from "./useAuthApi";
import {
  endSignInStepUp,
  holdSignInStepUp,
  signInStepUp,
} from "../signInStepUp";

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
  authMeta: () => ({ authorization: "Bearer token-1" }),
}));

function call(surface: "signIn" | "account", name: string) {
  return (rpc[surface][name] ??= vi.fn());
}

/** The metadata the sign-in surface's RPC `name` was last called with. */
function metaOf(name: string): unknown {
  return call("signIn", name).mock.calls.at(-1)?.[1]?.meta;
}

const OFFER = {
  allowedMethods: [StepUpMethod.TOTP],
  browserCsrf: "csrf-1",
};

beforeEach(() => {
  endSignInStepUp();
  sessionStorage.clear();
  for (const surface of Object.values(rpc)) {
    for (const fn of Object.values(surface)) fn.mockReset();
  }
});

describe("the sign-in page's step-up", () => {
  // The page steps its live session up with its cookie: the offer's CSRF
  // token goes with the calls and no bearer token, which the page has none of.
  it("sends the offer's CSRF token instead of a bearer token", async () => {
    holdSignInStepUp(OFFER);
    call("signIn", "requestStepUp").mockResolvedValueOnce({
      response: { method: StepUpMethod.TOTP, allowedMethods: [] },
    });
    await requestStepUp(StepUpMethod.TOTP, "sign-in");
    expect(metaOf("requestStepUp")).toEqual({ "x-csrf-token": "csrf-1" });

    call("signIn", "completeStepUp").mockResolvedValueOnce({
      response: { acr: "urn:sid:acr:standard", amr: ["otp"] },
    });
    await completeStepUp(
      StepUpMethod.TOTP,
      undefined,
      { totpCode: "123456" },
      "sign-in",
    );
    expect(metaOf("completeStepUp")).toEqual({ "x-csrf-token": "csrf-1" });
  });

  // The answered completion delivered the new cookie: the offer is over.
  it("ends the offer once the completion answers", async () => {
    holdSignInStepUp(OFFER);
    call("signIn", "completeStepUp").mockResolvedValueOnce({
      response: { acr: "urn:sid:acr:standard", amr: ["otp"] },
    });
    await completeStepUp(
      StepUpMethod.TOTP,
      undefined,
      { totpCode: "123456" },
      "sign-in",
    );
    expect(signInStepUp()).toBeNull();
    expect(sessionStorage.getItem("sid.sign-in-step-up")).toBeNull();
  });

  // Regression guard: a lost answer must be repeated with the same token,
  // which the server answers with the same new cookie.
  it("keeps the offer when the completion fails", async () => {
    holdSignInStepUp(OFFER);
    call("signIn", "completeStepUp").mockRejectedValueOnce(
      new Error("network error"),
    );
    await expect(
      completeStepUp(
        StepUpMethod.TOTP,
        undefined,
        { totpCode: "123456" },
        "sign-in",
      ),
    ).rejects.toThrow("network error");
    expect(signInStepUp()).toEqual({ allowedMethods: [StepUpMethod.TOTP] });

    call("signIn", "completeStepUp").mockResolvedValueOnce({
      response: { acr: "urn:sid:acr:standard", amr: ["otp"] },
    });
    await completeStepUp(
      StepUpMethod.TOTP,
      undefined,
      { totpCode: "123456" },
      "sign-in",
    );
    expect(metaOf("completeStepUp")).toEqual({ "x-csrf-token": "csrf-1" });
  });

  // A reload still completes the step-up from the tab's copy.
  it("survives a reload through the tab's copy", () => {
    holdSignInStepUp(OFFER);
    const copy = JSON.parse(sessionStorage.getItem("sid.sign-in-step-up")!);
    expect(copy).toEqual({
      csrf: "csrf-1",
      allowedMethods: [StepUpMethod.TOTP],
    });
  });

  // An offer naming no method, or without its token, is no offer.
  it("holds no empty or tokenless offer", () => {
    expect(
      holdSignInStepUp({ allowedMethods: [], browserCsrf: "c" }),
    ).toBeNull();
    expect(
      holdSignInStepUp({
        allowedMethods: [StepUpMethod.TOTP],
        browserCsrf: "",
      }),
    ).toBeNull();
    expect(holdSignInStepUp(undefined)).toBeNull();
    expect(signInStepUp()).toBeNull();
  });
});

describe("a token step-up", () => {
  // The default is unchanged: the bearer token names the session.
  it("sends the bearer metadata", async () => {
    holdSignInStepUp(OFFER);
    call("signIn", "completeStepUp").mockResolvedValueOnce({
      response: { acr: "urn:sid:acr:standard", amr: ["otp"] },
    });
    await completeStepUp(StepUpMethod.TOTP, undefined, { totpCode: "123456" });
    expect(metaOf("completeStepUp")).toEqual({
      authorization: "Bearer token-1",
    });
    expect(signInStepUp()).not.toBeNull();
  });
});
