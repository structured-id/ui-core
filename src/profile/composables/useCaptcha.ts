/**
 * A sign-in the issuer asks to solve a CAPTCHA first: the refusal carries
 * the challenge, the solution is exchanged for a pass, and the sign-in is
 * made again with that pass. SID's proof of work is solved here; a
 * third-party widget is solved by the page that shows it.
 */
import {
  CaptchaKind,
  type CaptchaChallenge,
} from "@structured-id/proto/sid/v1/common/errors";
import { ref } from "vue";
import { rpcRefusal } from "../../utils/rpcRefusal";
import { solveSidPow } from "../../utils/captchaPow";
import { solveCaptchaWidget } from "../../utils/captchaWidget";
import { holdCaptchaPass } from "../captchaPass";
import { verifyCaptcha } from "./useAuthApi";

export { spendCaptchaPass } from "../captchaPass";

/** Solves a third-party widget challenge; resolves with its response token. */
export type CaptchaWidgetSolver = (
  challenge: CaptchaChallenge,
) => Promise<string>;

/** Exchanges a solution at the issuer that asked for it, for the pass. */
export type CaptchaVerifier = (
  challengeId: string,
  token: string,
) => Promise<{ bypassToken: string }>;

/** How a page lets a sign-in pass a CAPTCHA. */
export interface CaptchaOptions {
  /**
   * The issuer that asks; the installation's own sign-in service by default.
   * The pass goes out with the metadata of {@link spendCaptchaPass}, which a
   * page with its own client adds to the call that completes the sign-in.
   */
  verify?: CaptchaVerifier;
  /** Shows a third-party widget; without one, only SID's proof of work is solved. */
  solveWidget?: CaptchaWidgetSolver;
  /** Abandons the work, for a page that is left. */
  signal?: AbortSignal;
}

/**
 * Solve `challenge` and keep the pass it earns for the next sign-in
 * completion.
 */
export async function passCaptcha(
  challenge: CaptchaChallenge,
  options: CaptchaOptions = {},
): Promise<void> {
  let token: string;
  if (challenge.kind === CaptchaKind.SID_POW) {
    token = await solveSidPow(
      challenge.challengeId,
      challenge.difficulty,
      options.signal,
    );
  } else if (options.solveWidget) {
    token = await options.solveWidget(challenge);
  } else {
    throw new Error("This page cannot show the CAPTCHA the issuer asks for");
  }
  const answer = await (options.verify ?? verifyCaptcha)(
    challenge.challengeId,
    token,
  );
  holdCaptchaPass(answer.bypassToken);
}

/**
 * A sign-in page's CAPTCHA: `captchaBox` is the element the page shows a
 * third-party widget in, and `captcha` the options its sign-ins pass, which
 * draw the widget there.
 */
export function useCaptchaWidget() {
  const captchaBox = ref<HTMLElement | null>(null);
  const captcha: CaptchaOptions = {
    solveWidget: (challenge) => {
      if (!captchaBox.value) {
        throw new Error(
          "This page cannot show the CAPTCHA the issuer asks for",
        );
      }
      return solveCaptchaWidget(captchaBox.value, challenge);
    },
  };
  return { captchaBox, captcha };
}

/**
 * Make the sign-in `attempt`; when the issuer asks for a CAPTCHA first,
 * pass it and make the sign-in once more with the pass. Any other outcome is
 * the attempt's own.
 */
export async function withCaptcha<T>(
  attempt: () => Promise<T>,
  options: CaptchaOptions = {},
): Promise<T> {
  try {
    return await attempt();
  } catch (e) {
    const challenge = rpcRefusal(e)?.captcha;
    if (!challenge) throw e;
    await passCaptcha(challenge, options);
    return attempt();
  }
}
