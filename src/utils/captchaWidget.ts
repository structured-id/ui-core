/**
 * Third-party CAPTCHA widgets the issuer may ask for: hCaptcha and
 * Cloudflare Turnstile, each loaded from its provider in explicit-render mode
 * and drawn into a container the page shows. The widget's response token is
 * what the issuer verifies with the provider.
 */
import {
  CaptchaKind,
  type CaptchaChallenge,
} from "@structured-id/proto/sid/v1/common/errors";

/** The render call both providers expose. */
interface WidgetApi {
  render(
    container: HTMLElement,
    params: {
      sitekey: string;
      callback: (token: string) => void;
      "error-callback"?: () => void;
      "expired-callback"?: () => void;
    },
  ): unknown;
}

/** Where each provider's script is, and the global it defines. */
const PROVIDERS: Partial<
  Record<CaptchaKind, { script: string; global: "hcaptcha" | "turnstile" }>
> = {
  [CaptchaKind.HCAPTCHA]: {
    script: "https://js.hcaptcha.com/1/api.js?render=explicit",
    global: "hcaptcha",
  },
  [CaptchaKind.TURNSTILE]: {
    script:
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    global: "turnstile",
  },
};

/** Scripts loading or loaded, by URL: each is added to the page once. */
const loading = new Map<string, Promise<void>>();

function loadScript(src: string): Promise<void> {
  let loaded = loading.get(src);
  if (!loaded) {
    loaded = new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        loading.delete(src);
        reject(new Error("The CAPTCHA could not be loaded"));
      };
      document.head.appendChild(script);
    });
    loading.set(src, loaded);
  }
  return loaded;
}

/**
 * Draw the widget `challenge` asks for into `container`; resolves with the
 * token once the user solved it. A failed or expired widget rejects, and the
 * sign-in is tried again for a new challenge.
 */
export async function solveCaptchaWidget(
  container: HTMLElement,
  challenge: CaptchaChallenge,
): Promise<string> {
  const provider = PROVIDERS[challenge.kind];
  if (!provider || !challenge.siteKey) {
    throw new Error("This page cannot show the CAPTCHA the issuer asks for");
  }
  const globals = window as unknown as Record<string, WidgetApi | undefined>;
  if (!globals[provider.global]) await loadScript(provider.script);
  const api = globals[provider.global];
  if (!api) throw new Error("The CAPTCHA could not be loaded");
  container.replaceChildren();
  return new Promise<string>((resolve, reject) => {
    api.render(container, {
      sitekey: challenge.siteKey,
      callback: resolve,
      "error-callback": () => reject(new Error("The CAPTCHA failed")),
      "expired-callback": () => reject(new Error("The CAPTCHA expired")),
    });
  });
}
