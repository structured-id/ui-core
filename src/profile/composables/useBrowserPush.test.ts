// A browser notifies one user at a time. These cases run the page's side
// against a browser that holds, makes and drops subscriptions, and an
// installation that says whose a subscription is.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({
  getPushStatus: vi.fn(),
  setPushSubscription: vi.fn(),
  removePushSubscription: vi.fn(),
  getBrowserSession: vi.fn(),
}));

vi.mock("../../index", () => ({
  getTransport: () => "sign-in",
  getAccountTransport: () => "account",
}));
vi.mock("@structured-id/proto/sid/v1/account/account.client", () => ({
  AccountServiceClient: vi.fn().mockImplementation(function (at: string) {
    return {
      getPushStatus: (...a: unknown[]) => rpc.getPushStatus(at, ...a),
      setPushSubscription: rpc.setPushSubscription,
      removePushSubscription: rpc.removePushSubscription,
    };
  }),
}));
vi.mock("@structured-id/proto/sid/v1/authn/auth.client", () => ({
  AuthServiceClient: vi.fn().mockImplementation(function () {
    return { getBrowserSession: rpc.getBrowserSession };
  }),
}));

import {
  browserPush,
  dropForeignPush,
  turnOffPush,
  turnOnPush,
} from "./useBrowserPush";

const KEY = new Uint8Array([4, 1, 2]);
const SCOPE = new URL("/account/", location.origin).href;

/** What the browser holds: at most one subscription of these pages' worker. */
let held: ReturnType<typeof subscription> | null;
let scope: string;
const register = vi.fn();
const requestPermission = vi.fn();

function subscription(endpoint: string) {
  return {
    endpoint,
    getKey: (name: string): ArrayBuffer | null =>
      new Uint8Array(name === "auth" ? [2] : [1]).buffer,
    unsubscribe: vi.fn(async () => {
      held = null;
      return true;
    }),
  };
}

const worker = {
  get scope() {
    return scope;
  },
  pushManager: {
    getSubscription: async () => held,
    subscribe: vi.fn(async () => (held = subscription("https://push/new"))),
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  held = null;
  history.replaceState(null, "", "/account/invitations");
  scope = SCOPE;
  rpc.getPushStatus.mockResolvedValue({
    response: { applicationServerKey: KEY, subscribed: false },
  });
  rpc.setPushSubscription.mockResolvedValue({});
  rpc.removePushSubscription.mockResolvedValue({});
  rpc.getBrowserSession.mockResolvedValue({ response: { csrfToken: "c" } });
  register.mockResolvedValue(worker);
  requestPermission.mockResolvedValue("granted");
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", { requestPermission });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      register,
      ready: Promise.resolve(worker),
      getRegistration: async () => worker,
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

describe("push in this browser", () => {
  it("keeps the user's own subscription", async () => {
    held = subscription("https://push/mine");
    rpc.getPushStatus.mockResolvedValue({
      response: { applicationServerKey: KEY, subscribed: true },
    });
    expect(await browserPush()).toEqual({ key: KEY, on: true });
    expect(rpc.getPushStatus.mock.calls[0][1]).toEqual({
      endpoint: "https://push/mine",
    });
    expect(held).not.toBeNull();
  });

  // Bug prevented: the previous user's invitations shown to whoever uses the
  // browser now.
  it("drops a subscription that is not the user's", async () => {
    held = subscription("https://push/theirs");
    expect(await browserPush()).toEqual({ key: KEY, on: false });
    expect(held).toBeNull();
  });

  it("offers nothing where the browser has no push", async () => {
    Reflect.deleteProperty(navigator, "serviceWorker");
    expect((await browserPush()).key).toHaveLength(0);
    expect(rpc.getPushStatus).not.toHaveBeenCalled();
  });
});

describe("a completed sign-in", () => {
  // The check acts in the session the sign-in just set, with its CSRF token.
  it("drops another user's subscription", async () => {
    held = subscription("https://push/theirs");
    await dropForeignPush("sign-in");
    expect(rpc.getPushStatus).toHaveBeenCalledWith(
      "sign-in",
      { endpoint: "https://push/theirs" },
      expect.objectContaining({ meta: { "x-csrf-token": "c" } }),
    );
    expect(held).toBeNull();
  });

  it("asks nothing when no subscription is held", async () => {
    await dropForeignPush("sign-in");
    await dropForeignPush("account");
    expect(rpc.getBrowserSession).not.toHaveBeenCalled();
    expect(rpc.getPushStatus).not.toHaveBeenCalled();
  });

  // The shell may name no `<base href>`, so the page's own address is all
  // there is, and it differs from the one push was turned on at. Bug
  // prevented: a second factor's page, or the account's own address without a
  // final slash, looked for the worker elsewhere and left the previous user's
  // notifications on. The neighbouring installation's is never touched.
  it.each([
    ["/account/login/mfa", "/account/"],
    ["/account", "/account/"],
    ["/i/0123abcd/account/login/mfa", "/i/0123abcd/account/"],
    ["/i/0123abcd/account", "/i/0123abcd/account/"],
  ])("finds the subscription from %s", async (page, mount) => {
    const at = (path: string) => new URL(path, location.origin).href;
    const neighbour = subscription("https://push/neighbour");
    const workers = [
      [at(mount), worker],
      [
        at("/i/4567cdef/account/"),
        { pushManager: { getSubscription: async () => neighbour } },
      ],
    ] as const;
    scope = at(mount);
    Object.assign(navigator.serviceWorker, {
      // The browser answers the registration whose scope holds the address.
      getRegistration: async (address: string) =>
        workers.find(([held]) => address.startsWith(held))?.[1],
    });
    held = subscription("https://push/theirs");
    history.replaceState(null, "", page);
    await dropForeignPush("sign-in");
    expect(held).toBeNull();
    expect(neighbour.unsubscribe).not.toHaveBeenCalled();
  });

  // An outage neither fails the sign-in nor drops what may be the user's own.
  it("keeps the subscription when nobody can say whose it is", async () => {
    held = subscription("https://push/unknown");
    rpc.getPushStatus.mockRejectedValue(new Error("UNAVAILABLE"));
    await dropForeignPush("sign-in");
    expect(held).not.toBeNull();
  });

  // A worker of a wider scope belongs to another application of the origin.
  it("leaves another application's subscription alone", async () => {
    held = subscription("https://push/other-app");
    scope = new URL("/", "https://sid.example.com").href;
    await dropForeignPush("sign-in");
    expect(rpc.getPushStatus).not.toHaveBeenCalled();
    expect(held).not.toBeNull();
  });
});

describe("turning push on and off", () => {
  it("subscribes with the installation's key and registers it", async () => {
    expect(await turnOnPush(KEY)).toBe(true);
    expect(register.mock.calls[0][0].href).toBe(`${SCOPE}push-worker.js`);
    expect(worker.pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: KEY,
    });
    expect(rpc.setPushSubscription).toHaveBeenCalledWith({
      subscription: {
        endpoint: "https://push/new",
        p256Dh: new Uint8Array([1]),
        auth: new Uint8Array([2]),
      },
    });
  });

  it("subscribes nothing without permission", async () => {
    requestPermission.mockResolvedValue("denied");
    expect(await turnOnPush(KEY)).toBe(false);
    expect(register).not.toHaveBeenCalled();
  });

  // Bug prevented: a subscription left in the browser that no installation
  // knows, shown as on.
  it("drops a subscription the installation did not take", async () => {
    rpc.setPushSubscription.mockRejectedValue(new Error("refused"));
    await expect(turnOnPush(KEY)).rejects.toThrow("refused");
    expect(held).toBeNull();
  });

  // The installation stops first: were it unreachable, the browser would
  // otherwise lose the address it has to name.
  it("turns off at the installation, then in the browser", async () => {
    held = subscription("https://push/mine");
    rpc.removePushSubscription.mockRejectedValueOnce(new Error("UNAVAILABLE"));
    await expect(turnOffPush()).rejects.toThrow();
    expect(held).not.toBeNull();
    await turnOffPush();
    expect(rpc.removePushSubscription).toHaveBeenLastCalledWith({
      endpoint: "https://push/mine",
    });
    expect(held).toBeNull();
  });
});
