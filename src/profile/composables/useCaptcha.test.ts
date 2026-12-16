import { beforeEach, describe, expect, it, vi } from "vitest";
import { RpcError } from "@protobuf-ts/runtime-rpc";
import { base64encode } from "@protobuf-ts/runtime";
import { Any } from "@structured-id/proto/google/protobuf/any";
import { Status } from "@structured-id/proto/google/rpc/status";
import { ErrorInfo } from "@structured-id/proto/google/rpc/error_details";
import {
  CaptchaChallenge,
  CaptchaKind,
} from "@structured-id/proto/sid/v1/common/errors";

const verifyCaptcha = vi.hoisted(() => vi.fn());
vi.mock("./useAuthApi", () => ({ verifyCaptcha }));
const solveSidPow = vi.hoisted(() => vi.fn());
vi.mock("../../utils/captchaPow", () => ({ solveSidPow }));

import { spendCaptchaPass } from "../captchaPass";
import { passCaptcha, withCaptcha } from "./useCaptcha";

/** A sign-in refused with CAPTCHA_REQUIRED and `challenge`. */
function captchaRequired(challenge: CaptchaChallenge): RpcError {
  const status = Status.create({
    code: 9,
    message: "captcha",
    details: [
      Any.pack(
        ErrorInfo.create({
          domain: "structured.id",
          reason: "CAPTCHA_REQUIRED",
          metadata: {},
        }),
        ErrorInfo,
      ),
      Any.pack(challenge, CaptchaChallenge),
    ],
  });
  return new RpcError("captcha", "FAILED_PRECONDITION", {
    "grpc-status-details-bin": base64encode(Status.toBinary(status)),
  });
}

const POW = CaptchaChallenge.create({
  challengeId: "aa:18:1:sig",
  kind: CaptchaKind.SID_POW,
  difficulty: 18,
});
const WIDGET = CaptchaChallenge.create({
  challengeId: "c-1",
  kind: CaptchaKind.HCAPTCHA,
  siteKey: "site",
});

beforeEach(() => {
  vi.clearAllMocks();
  spendCaptchaPass();
  solveSidPow.mockResolvedValue("nonce");
  verifyCaptcha.mockResolvedValue({ verified: true, bypassToken: "pass-1" });
});

describe("a sign-in asked for a CAPTCHA", () => {
  // Regression: a sign-in asked for a CAPTCHA could never go through; no
  // page read the challenge. The proof of work is solved, exchanged for a
  // pass, and the sign-in is made once more, carrying that pass.
  it("solves the proof of work and signs in again with the pass", async () => {
    const sent: Record<string, string>[] = [];
    const attempt = vi.fn(async () => {
      sent.push(spendCaptchaPass());
      if (attempt.mock.calls.length === 1) throw captchaRequired(POW);
      return "signed-in";
    });

    await expect(withCaptcha(attempt)).resolves.toBe("signed-in");

    expect(solveSidPow).toHaveBeenCalledWith("aa:18:1:sig", 18, undefined);
    expect(verifyCaptcha).toHaveBeenCalledWith("aa:18:1:sig", "nonce");
    expect(sent).toEqual([{}, { "captcha-pass": "pass-1" }]);
  });

  // A third-party widget is solved by the page that shows it.
  it("solves a widget challenge with the page's solver", async () => {
    const solveWidget = vi.fn().mockResolvedValue("widget-token");
    await passCaptcha(WIDGET, { solveWidget });
    expect(solveWidget).toHaveBeenCalledWith(WIDGET);
    expect(verifyCaptcha).toHaveBeenCalledWith("c-1", "widget-token");
    expect(spendCaptchaPass()).toEqual({ "captcha-pass": "pass-1" });
  });

  // A page that cannot show the widget says so rather than retrying
  // without a pass.
  it("refuses a widget challenge without a solver", async () => {
    await expect(passCaptcha(WIDGET)).rejects.toThrow();
    expect(verifyCaptcha).not.toHaveBeenCalled();
  });

  // A second CAPTCHA on the retry is the retry's outcome: no loop.
  it("makes the sign-in only once more", async () => {
    const attempt = vi.fn().mockRejectedValue(captchaRequired(POW));
    await expect(withCaptcha(attempt)).rejects.toThrow();
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  // Any other refusal is the sign-in's own.
  it("leaves other refusals to the caller", async () => {
    const attempt = vi.fn().mockRejectedValue(new Error("refused"));
    await expect(withCaptcha(attempt)).rejects.toThrow("refused");
    expect(attempt).toHaveBeenCalledOnce();
    expect(verifyCaptcha).not.toHaveBeenCalled();
  });
});
