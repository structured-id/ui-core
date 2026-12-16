/**
 * The pass a solved CAPTCHA earns: the issuer accepts it once, on the retry
 * of the sign-in that was asked for the CAPTCHA, from the same client and
 * within a minute. It goes out with the next sign-in completion and is
 * forgotten then, whatever the answer: a pass is spent even when the answer
 * is lost, and a new challenge is solved for another try.
 */

/** The metadata the issuer reads a pass from. */
const PASS_HEADER = "captcha-pass";

let held: string | null = null;

/** Keep `pass` for the next sign-in completion. */
export function holdCaptchaPass(pass: string): void {
  held = pass || null;
}

/** The metadata carrying the held pass, spending it; empty without one. */
export function spendCaptchaPass(): Record<string, string> {
  const pass = held;
  held = null;
  return pass ? { [PASS_HEADER]: pass } : {};
}
