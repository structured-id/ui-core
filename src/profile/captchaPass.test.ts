import { beforeEach, describe, expect, it } from "vitest";
import { holdCaptchaPass, spendCaptchaPass } from "./captchaPass";

beforeEach(() => {
  spendCaptchaPass();
});

describe("CAPTCHA pass", () => {
  // The pass goes out once, with the next completion; a second completion
  // carries none, as the issuer accepts it only once.
  it("goes out with one completion", () => {
    holdCaptchaPass("pass-1");
    expect(spendCaptchaPass()).toEqual({ "captcha-pass": "pass-1" });
    expect(spendCaptchaPass()).toEqual({});
  });

  // Nothing is sent without a solved CAPTCHA.
  it("sends nothing without one", () => {
    expect(spendCaptchaPass()).toEqual({});
    holdCaptchaPass("");
    expect(spendCaptchaPass()).toEqual({});
  });
});
