import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CaptchaChallenge,
  CaptchaKind,
} from "@structured-id/proto/sid/v1/common/errors";
import { solveCaptchaWidget } from "./captchaWidget";

const globals = window as unknown as Record<string, unknown>;

afterEach(() => {
  delete globals.hcaptcha;
  delete globals.turnstile;
});

/** A provider API whose widget answers with `outcome`. */
function provider(outcome: "solved" | "failed") {
  return {
    render: vi.fn(
      (
        _container: HTMLElement,
        params: {
          callback: (t: string) => void;
          "error-callback"?: () => void;
        },
      ) => {
        if (outcome === "solved") params.callback("widget-token");
        else params["error-callback"]?.();
      },
    ),
  };
}

describe("CAPTCHA widgets", () => {
  // The widget is drawn with the site key the challenge names, into the
  // page's container, and its token is the solution.
  it("draws the hCaptcha widget and returns its token", async () => {
    const api = provider("solved");
    globals.hcaptcha = api;
    const container = document.createElement("div");

    const token = await solveCaptchaWidget(
      container,
      CaptchaChallenge.create({
        challengeId: "c",
        kind: CaptchaKind.HCAPTCHA,
        siteKey: "site-1",
      }),
    );

    expect(token).toBe("widget-token");
    expect(api.render).toHaveBeenCalledWith(
      container,
      expect.objectContaining({ sitekey: "site-1" }),
    );
  });

  it("draws the Turnstile widget", async () => {
    globals.turnstile = provider("solved");
    await expect(
      solveCaptchaWidget(
        document.createElement("div"),
        CaptchaChallenge.create({
          challengeId: "c",
          kind: CaptchaKind.TURNSTILE,
          siteKey: "site-2",
        }),
      ),
    ).resolves.toBe("widget-token");
  });

  // A failed widget is no solution.
  it("rejects when the widget fails", async () => {
    globals.hcaptcha = provider("failed");
    await expect(
      solveCaptchaWidget(
        document.createElement("div"),
        CaptchaChallenge.create({
          challengeId: "c",
          kind: CaptchaKind.HCAPTCHA,
          siteKey: "site-1",
        }),
      ),
    ).rejects.toThrow();
  });

  // The proof of work, or a widget without its site key, is not drawn here.
  it("refuses what is not a widget it can draw", async () => {
    await expect(
      solveCaptchaWidget(
        document.createElement("div"),
        CaptchaChallenge.create({ kind: CaptchaKind.SID_POW }),
      ),
    ).rejects.toThrow();
  });
});
