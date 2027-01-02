/**
 * The account's notifications in this browser (Web Push). A browser notifies
 * one user: a subscription it holds that is not the signed-in user's was
 * another one's and is dropped as soon as a page learns so.
 *
 * The application serves the worker that shows them as `push-worker.js` at
 * the account pages' mount, so installations sharing an origin keep their
 * subscriptions apart.
 */
import type { RpcTransport } from "@protobuf-ts/runtime-rpc";
import { AccountServiceClient } from "@structured-id/proto/sid/v1/account/account.client";
import { AuthServiceClient } from "@structured-id/proto/sid/v1/authn/auth.client";
import { getAccountTransport, getTransport } from "../../index";

const WORKER = "push-worker.js";
/** How long a sign-in waits at most for the check of a held subscription. */
const SIGN_IN_CHECK_MS = 3000;

/** Where the worker is served and which pages it belongs to. */
function mount(): URL {
  return new URL(".", document.baseURI);
}

function pushSupported(): boolean {
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** The subscription this browser holds for these pages; never asks the user. */
async function heldSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const scope = mount().href;
  const worker = await navigator.serviceWorker.getRegistration(scope);
  // A worker of a wider scope is another application's.
  return worker?.scope === scope ? worker.pushManager.getSubscription() : null;
}

function account(): AccountServiceClient {
  return new AccountServiceClient(getAccountTransport());
}

/** What this browser can do and does for the signed-in user. */
export interface BrowserPush {
  /** The key to subscribe with; empty where no push can be had here. */
  key: Uint8Array;
  /** The user's notifications reach this browser. */
  on: boolean;
}

/** Ask whose `held` is, with the user's session on `transport`; drop another's. */
async function settle(
  held: PushSubscription | null,
  transport: RpcTransport,
  options: { meta?: Record<string, string>; timeout?: number } = {},
): Promise<BrowserPush> {
  const { response } = await new AccountServiceClient(transport).getPushStatus(
    { endpoint: held?.endpoint ?? "" },
    options,
  );
  if (held && !response.subscribed) await held.unsubscribe();
  return { key: response.applicationServerKey, on: response.subscribed };
}

/** The state of push in this browser, for the signed-in account page. */
export async function browserPush(): Promise<BrowserPush> {
  if (!pushSupported()) return { key: new Uint8Array(), on: false };
  return settle(await heldSubscription(), getAccountTransport());
}

/**
 * Drop a subscription left by another user of this browser, from a page whose
 * sign-in has just completed. Asks nothing when none is held, and never fails
 * the sign-in: the account pages check again when they open.
 */
export async function dropForeignPush(
  surface: "account" | "sign-in",
): Promise<void> {
  try {
    const held = await heldSubscription();
    if (!held) return;
    if (surface === "account") {
      await settle(held, getAccountTransport());
      return;
    }
    // The installation's own session: its cookie with its CSRF token.
    const transport = getTransport();
    const { response } = await new AuthServiceClient(
      transport,
    ).getBrowserSession({}, { timeout: SIGN_IN_CHECK_MS });
    await settle(held, transport, {
      meta: { "x-csrf-token": response.csrfToken },
      timeout: SIGN_IN_CHECK_MS,
    });
  } catch {
    // Not learned whose it is: kept, and asked again by the next page.
  }
}

/**
 * Have the user's notifications reach this browser, subscribed with `key`
 * ({@link BrowserPush}). Call it from the user's click: the browser asks for
 * permission. False when the user or the browser does not permit it.
 */
export async function turnOnPush(key: Uint8Array): Promise<boolean> {
  if ((await Notification.requestPermission()) !== "granted") return false;
  const at = mount();
  const worker = await navigator.serviceWorker.register(new URL(WORKER, at), {
    scope: at.pathname,
  });
  // Only an active worker can be subscribed; this page is within its scope.
  await navigator.serviceWorker.ready;
  // One made with an earlier key cannot be renewed with this one.
  await (await worker.pushManager.getSubscription())?.unsubscribe();
  const subscription = await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: new Uint8Array(key),
  });
  try {
    const p256dh = subscription.getKey("p256dh");
    const auth = subscription.getKey("auth");
    if (!p256dh || !auth) {
      throw new Error("The browser gave no key to encrypt notifications with");
    }
    await account().setPushSubscription({
      subscription: {
        endpoint: subscription.endpoint,
        p256Dh: new Uint8Array(p256dh),
        auth: new Uint8Array(auth),
      },
    });
  } catch (e) {
    await subscription.unsubscribe();
    throw e;
  }
  return true;
}

/** Send this browser nothing more. */
export async function turnOffPush(): Promise<void> {
  const held = await heldSubscription();
  if (!held) return;
  await account().removePushSubscription({ endpoint: held.endpoint });
  await held.unsubscribe();
}
