import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref, toValue, type MaybeRefOrGetter, type Ref } from "vue";

interface Offer {
  registration: boolean;
  passwordReset: boolean;
  password: boolean;
  passkey: boolean;
  passkeyPages?: { signInUrl: string; registrationUrl: string };
}

const page = vi.hoisted(() => ({
  listed: [] as { handle: string; name: string }[],
  load: vi.fn(),
  signInThrough: vi.fn(),
  connectionOptions: undefined as
    | undefined
    | {
        withoutPasskeyOffer: (
          signIn: () => Promise<unknown>,
        ) => Promise<unknown>;
        invitation: () => string | null;
      },
  rd: [] as unknown[],
  origin: [] as string[],
  // What the installation answers its sign-in page may offer, one answer per
  // read; `null` is a read that gets no answer, `"open"` one still under way.
  answers: [] as (Offer | null | "open")[],
  loadOffer: vi.fn(),
  // The passkey sign-in the page starts, and what it continues with.
  signInWithPasskey: vi.fn(),
  onPasskeySuccess: undefined as
    undefined | ((r: unknown, login: string | null) => unknown),
  onLoginSuccess: vi.fn(),
  offerPasskey: vi.fn(),
  withoutPasskeyOffer: vi.fn(),
  // Which sign-in runs: the passkey's or another.
  passkeyLoading: undefined as unknown as Ref<boolean>,
  otherWay: undefined as unknown as Ref<boolean>,
  // The logins the page suggests, and where it keeps them.
  remembered: [] as { login: string }[],
  authority: undefined as unknown,
  used: vi.fn(),
  forget: vi.fn(),
  // What the issuer answers about the page's request.
  request: "confirmed" as string,
  context: null as null | {
    issuer: string;
    clientName: string;
    local: boolean;
    federation: boolean;
    registrationUrl?: string;
    stepUp?: unknown;
    pending?: unknown;
  },
  readContext: vi.fn(),
  contextRd: [] as unknown[],
  replace: vi.fn(),
  // The page's CAPTCHA options, and those its sign-ins were given.
  captcha: { solveWidget: vi.fn() },
  passkeyCaptcha: undefined as unknown,
  login: vi.fn(),
}));

const CONFIRMED = {
  issuer: window.location.origin,
  clientName: "Notes",
  local: true,
  federation: true,
};

vi.mock("../../index", () => ({
  SECOND_FACTOR_PATH: "/account/login/mfa",
  SidLoginForm: {
    name: "SidLoginForm",
    props: [
      "loginFn",
      "localLogin",
      "registerUrl",
      "passwordSignIn",
      "subtitle",
      "rememberedLogins",
      "disable",
    ],
    emits: ["success", "forget-login", "identifier-focus"],
    // The slot gets the login typed, as the real form gives it.
    template:
      "<form><slot name='below-form' identifier='alice' /><slot name='footer' /></form>",
  },
  SidSignInPending: {
    name: "SidSignInPending",
    props: ["failed"],
    emits: ["retry"],
    template: "<section data-test='pending'><slot name='footer' /></section>",
  },
  useLoginSuccess: () => ({ onLoginSuccess: page.onLoginSuccess }),
  useCaptchaWidget: () => ({ captchaBox: ref(null), captcha: page.captcha }),
  usePasskeySignIn: (options: {
    onSuccess: (r: unknown, login: string | null) => unknown;
    captcha?: unknown;
  }) => {
    page.onPasskeySuccess = options.onSuccess;
    page.passkeyCaptcha = options.captcha;
    return {
      signInWithPasskey: page.signInWithPasskey,
      offerPasskey: page.offerPasskey,
      withoutPasskeyOffer: page.withoutPasskeyOffer.mockImplementation(
        (signIn: () => unknown) => signIn(),
      ),
      loading: page.passkeyLoading,
      otherWay: page.otherWay,
      error: ref<string | null>(null),
    };
  },
  useRememberedLogins: (authority: string) => {
    page.authority = authority;
    return {
      logins: ref(page.remembered),
      used: page.used,
      forget: page.forget,
    };
  },
  useSignInConnections: (
    rd: () => unknown,
    origin: MaybeRefOrGetter<string>,
    options: typeof page.connectionOptions,
  ) => {
    page.connectionOptions = options;
    const connections = ref<{ handle: string; name: string }[]>([]);
    page.rd.push(rd());
    return {
      connections,
      leaving: ref<string | null>(null),
      load: page.load.mockImplementation(async () => {
        page.origin.push(toValue(origin));
        connections.value = page.listed;
      }),
      signInThrough: page.signInThrough,
    };
  },
  useSignInContext: (rd: () => unknown) => {
    const state = ref("reading");
    const context = ref<typeof page.context>(null);
    return {
      state,
      context,
      load: page.readContext.mockImplementation(async () => {
        page.contextRd.push(rd());
        state.value = page.request;
        context.value = page.context;
      }),
    };
  },
  useSignInOffer: () => {
    const offer = ref<Offer | null>(null);
    const failed = ref(false);
    return {
      offer,
      failed,
      load: page.loadOffer.mockImplementation(async () => {
        const answer = page.answers.shift() ?? null;
        if (answer === "open") return new Promise<void>(() => {});
        offer.value = answer;
        failed.value = answer === null;
      }),
    };
  },
}));

vi.mock("../config", () => ({
  useAccountAuth: () => ({
    login: page.login,
    prewarm: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock("../surfaces", () => ({ accountSitePrefix: () => "/i/aaaa" }));

const RD = "https://sid.example.com/oauth2/authorize?client_id=a";
vi.mock("vue-router", () => ({
  useRoute: () => ({ query: { rd: RD } }),
  useRouter: () => ({ replace: page.replace }),
}));

import { StepUpMethod } from "@structured-id/proto/sid/v1/authn/auth";

import { keepInvitation } from "../arrivedInvitation";
import LoginPage from "./LoginPage.vue";

const stubs = {
  CeremonyFrame: { template: "<div><slot /></div>" },
  QSeparator: true,
  QCardSection: { template: "<div><slot /></div>" },
  QBanner: { template: "<div><slot /></div>" },
  QBtn: {
    name: "QBtn",
    props: ["label", "loading", "disable"],
    emits: ["click"],
    template:
      "<button :disabled='disable' @click=\"$emit('click')\">{{ label }}</button>",
  },
  RouterLink: {
    name: "RouterLink",
    props: ["to"],
    template: "<a :href='to'><slot /></a>",
  },
};

const OPEN: Offer = {
  registration: true,
  passwordReset: true,
  password: true,
  passkey: true,
};

async function shown() {
  const w = mount(LoginPage, { global: { stubs } });
  await flushPromises();
  return w;
}

beforeEach(() => {
  vi.clearAllMocks();
  page.listed = [];
  page.rd.length = 0;
  page.origin.length = 0;
  page.answers = [OPEN];
  page.onPasskeySuccess = undefined;
  page.request = "confirmed";
  page.context = { ...CONFIRMED };
  page.contextRd.length = 0;
  page.remembered = [];
  page.passkeyLoading = ref(false);
  page.otherWay = ref(false);
});

describe("the request the sign-in page completes", () => {
  // What is tested: the page reads its own request at its issuer and names
  // the requesting application.
  // Bug prevented: a sign-in that never checks the request it continues, or
  // a user who cannot tell which application asked.
  it("reads its request and names the application", async () => {
    const w = await shown();
    expect(page.readContext).toHaveBeenCalledOnce();
    expect(page.contextRd).toEqual([RD]);
    expect(w.findComponent({ name: "SidLoginForm" }).props("subtitle")).toBe(
      "to continue to Notes",
    );
  });

  // What is tested: the page gives its connections the invitation the user
  // arrived with.
  // Bug prevented: an invitation opened from a notice lost on the way to the
  // issuer that delivered it.
  it("enters with the invitation the user arrived with", async () => {
    sessionStorage.clear();
    keepInvitation("AaLWU5txdOi7PVQQh5m7dQ");
    await shown();
    expect(page.connectionOptions!.invitation()).toBe("AaLWU5txdOi7PVQQh5m7dQ");
  });

  // What is tested: a request the issuer refused gets no form and no
  // connection.
  // Bug prevented: credentials typed for a request that can never complete.
  it("starts nothing for a refused request", async () => {
    page.request = "refused";
    page.context = null;
    page.listed = [{ handle: "aaaa1111", name: "Partner" }];
    const w = await shown();
    expect(w.find('[data-test="request-refused"]').exists()).toBe(true);
    expect(w.findComponent({ name: "SidLoginForm" }).exists()).toBe(false);
    expect(w.findAll('[data-test="sign-in-connection"]')).toHaveLength(0);
  });

  // What is tested: an unreachable issuer leaves the page waiting with a
  // retry that reads the request again.
  // Bug prevented: a form shown for a request nobody confirmed.
  it("retries a read that got no answer", async () => {
    page.request = "failed";
    page.context = null;
    const w = await shown();
    const pending = w.findComponent({ name: "SidSignInPending" });
    expect(pending.props("failed")).toBe(true);
    expect(w.findComponent({ name: "SidLoginForm" }).exists()).toBe(false);
    page.request = "confirmed";
    page.context = { ...CONFIRMED };
    pending.vm.$emit("retry");
    await flushPromises();
    expect(page.readContext).toHaveBeenCalledTimes(2);
    expect(w.findComponent({ name: "SidLoginForm" }).exists()).toBe(true);
  });

  // What is tested: a live session short of the request's requirements
  // goes to the step-up page with the same request.
  // Bug prevented: a signed-in user asked for their password again instead
  // of the factor the request needs.
  it("steps a live session up for the same request", async () => {
    page.context = { ...CONFIRMED, stepUp: { allowedMethods: [1] } };
    await shown();
    expect(page.replace).toHaveBeenCalledExactlyOnceWith(
      `/account/login/step-up?rd=${encodeURIComponent(RD)}`,
    );
  });

  // What is tested: a sign-in pending at the issuer for the request goes on
  // to the page that completes it, with the same request.
  // Bug prevented: a user returned from their issuer shown the sign-in form
  // again, or sent to step up a session they do not have yet.
  it("goes on with a sign-in pending for the same request", async () => {
    page.context = {
      ...CONFIRMED,
      pending: {
        secondFactors: [],
        enrollableFactors: [StepUpMethod.WEBAUTHN],
      },
    };
    await shown();
    expect(page.replace).toHaveBeenCalledExactlyOnceWith(
      `/account/login/mfa?rd=${encodeURIComponent(RD)}`,
    );
    expect(page.offerPasskey).not.toHaveBeenCalled();
  });

  // What is tested: without the local branch the page offers only the
  // admitted federated entry, and without either it says so.
  // Bug prevented: a password form the issuer refuses for this request, or
  // a connection offered for a request whose issuer admits no federation.
  it("offers only the branches the issuer admits", async () => {
    page.listed = [{ handle: "aaaa1111", name: "Partner" }];
    page.context = { ...CONFIRMED, local: false };
    let w = await shown();
    expect(w.findComponent({ name: "SidLoginForm" }).exists()).toBe(false);
    expect(w.findAll('[data-test="sign-in-connection"]')).toHaveLength(1);

    page.context = { ...CONFIRMED, local: false, federation: false };
    w = await shown();
    expect(w.findAll('[data-test="sign-in-connection"]')).toHaveLength(0);
    expect(w.find('[data-test="no-branch"]').exists()).toBe(true);
  });
});

describe("the sign-in page's entry connections", () => {
  // What is tested: the page reads the connections for its own request and
  // origin when it opens.
  // Bug prevented: a page that never asks, so a configured connection is
  // unreachable from it.
  it("reads the connections of its request on its own origin", async () => {
    await shown();
    expect(page.load).toHaveBeenCalledOnce();
    expect(page.rd).toEqual([RD]);
    expect(page.origin).toEqual([window.location.origin]);
  });

  // What is tested: on a page an application's frontend serves, the
  // connections are read for the issuer the installation confirmed.
  // Bug prevented: the federated entry missing from an application's own
  // sign-in page, whose origin is not the issuer's.
  it("reads the connections of an issuer confirmed at another origin", async () => {
    page.context = { ...CONFIRMED, issuer: "https://sid.example.com" };
    await shown();
    expect(page.origin.at(-1)).toBe("https://sid.example.com");
  });

  // What is tested: an installation without connections shows local
  // sign-in alone.
  // Bug prevented: an empty "or sign in with" section on every CE page.
  it("shows nothing beside the form without connections", async () => {
    const w = await shown();
    expect(w.findAll('[data-test="sign-in-connection"]')).toHaveLength(0);
    expect(w.text()).not.toContain("Or sign in with");
  });

  // What is tested: each connection is a button by its name, and choosing
  // one passes that connection's handle.
  // Bug prevented: two connections with one name both entering the first.
  it("offers each connection by name and enters the chosen one by handle", async () => {
    page.listed = [
      { handle: "aaaa1111", name: "Partner" },
      { handle: "bbbb2222", name: "Partner" },
      { handle: "cccc3333", name: "Head office" },
    ];
    const w = await shown();
    const buttons = w.findAll('[data-test="sign-in-connection"]');
    expect(buttons.map((b) => b.text())).toEqual([
      "Partner",
      "Partner",
      "Head office",
    ]);
    await buttons[1]!.trigger("click");
    expect(page.signInThrough).toHaveBeenCalledExactlyOnceWith("bbbb2222");
  });

  // What is tested: a connection is left through with the page's own passkey
  // offer withdrawn, and none can be chosen while another sign-in runs.
  // Bug prevented: an earlier passkey offer, or a running sign-in, finishing
  // after the user chose a connection.
  it("runs no connection beside another way of signing in", async () => {
    page.listed = [{ handle: "aaaa1111", name: "Partner" }];
    const w = await shown();
    const button = () => w.get('[data-test="sign-in-connection"]');
    const leave = vi.fn().mockResolvedValue(undefined);
    await page.connectionOptions!.withoutPasskeyOffer(leave);
    expect(page.withoutPasskeyOffer).toHaveBeenCalledExactlyOnceWith(leave);

    expect(button().attributes("disabled")).toBeUndefined();
    page.passkeyLoading.value = true;
    await flushPromises();
    expect(button().attributes("disabled")).toBeDefined();
    page.passkeyLoading.value = false;
    page.otherWay.value = true;
    await flushPromises();
    expect(button().attributes("disabled")).toBeDefined();
  });
});

describe("what the sign-in page offers", () => {
  // What is tested: an installation that registers nobody by themselves and
  // serves no password reset gets a sign-in form with neither link.
  // Bug prevented (seen on the development platform): "Create one" and
  // "Forgot password?" on an invitation-only issuer, both leading to a
  // refusal.
  it("links neither registration nor recovery when the installation offers none", async () => {
    page.answers = [{ ...OPEN, registration: false, passwordReset: false }];
    const w = await shown();
    const form = w.findComponent({ name: "SidLoginForm" });
    expect(page.loadOffer).toHaveBeenCalledOnce();
    expect(form.props("registerUrl")).toBeUndefined();
    expect(form.props("passwordSignIn")).toBe(true);
    expect(w.find('[data-test="forgot-password"]').exists()).toBe(false);
  });

  // What is tested: the password and passkey sign-ins both pass a CAPTCHA
  // the issuer asks for with the page's own widget, shown in its container.
  // Bug prevented: an installation configured for hCaptcha or Turnstile
  // whose sign-in page had no widget to solve, so no sign-in went through.
  it("gives both sign-ins the page's CAPTCHA widget", async () => {
    const w = await shown();
    expect(w.find('[data-test="captcha"]').exists()).toBe(true);
    expect(page.passkeyCaptcha).toBe(page.captcha);

    const loginFn = w
      .findComponent({ name: "SidLoginForm" })
      .props("loginFn") as (i: string, p: string) => unknown;
    await loginFn("alice", "pw");
    expect(page.login).toHaveBeenCalledWith(
      "alice",
      "pw",
      undefined,
      page.captcha,
    );
  });

  // What is tested: an application with a registration page of its own
  // registers its users there, with the waiting request.
  it("links the requesting application's own registration page", async () => {
    const registrationUrl = "https://app.example.net/join";
    page.context = { ...CONFIRMED, registrationUrl };
    const w = await shown();
    expect(w.findComponent({ name: "SidLoginForm" }).props("registerUrl")).toBe(
      `${registrationUrl}?rd=${encodeURIComponent(RD)}`,
    );
  });

  // What is tested: each link follows its own setting and keeps the waiting
  // request.
  // Bug prevented: an open installation losing its links, or a link dropping
  // the request the browser was sent here to complete.
  it("links what the installation offers, with the waiting request", async () => {
    const w = await shown();
    const form = w.findComponent({ name: "SidLoginForm" });
    const register = new URL(
      form.props("registerUrl") as string,
      "https://sid.example.com",
    );
    expect(register.pathname).toBe("/account/register");
    expect(register.searchParams.get("rd")).toBe(RD);
    const reset = new URL(
      w.find('[data-test="forgot-password"]').attributes("href")!,
      "https://sid.example.com",
    );
    expect(reset.pathname).toBe("/account/reset");
    expect(reset.searchParams.get("rd")).toBe(RD);
  });

  // What is tested: an installation that offers passkeys alone shows no
  // password form and no recovery link, and has a passkey button that starts
  // the sign-in for the login typed and continues as any other sign-in.
  // Bug prevented: the password form hidden with nothing left to press, or
  // a passkey sign-in that never returns to the waiting request.
  it("signs in with a passkey when the installation offers no password", async () => {
    page.answers = [{ ...OPEN, password: false }];
    const w = await shown();
    expect(
      w.findComponent({ name: "SidLoginForm" }).props("passwordSignIn"),
    ).toBe(false);
    expect(w.find('[data-test="forgot-password"]').exists()).toBe(false);

    await w.find('[data-test="passkey"]').trigger("click");
    expect(page.signInWithPasskey).toHaveBeenCalledExactlyOnceWith("alice");

    const signedIn = { sessionId: "s", pending: null };
    await page.onPasskeySuccess!(signedIn, "alice");
    expect(page.onLoginSuccess).toHaveBeenCalledExactlyOnceWith(signedIn);
  });

  // What is tested: without the passkey method there is no passkey button.
  // Bug prevented: a button whose every attempt the installation refuses.
  it("shows no passkey button when the installation offers none", async () => {
    page.answers = [{ ...OPEN, passkey: false }];
    const w = await shown();
    expect(w.find('[data-test="passkey"]').exists()).toBe(false);
    expect(w.find('[data-test="passkey-page"]').exists()).toBe(false);
  });

  // What is tested: on a page whose origin admits no passkey, the passkey is
  // a link to the installation's own page with the waiting request, and the
  // browser is never asked for one; the password form stays.
  // Bug prevented: a passkey prompt on an application's own page whose
  // answer the installation always refuses.
  it("links the page that uses a passkey where this one cannot", async () => {
    page.answers = [
      {
        ...OPEN,
        passkey: false,
        passkeyPages: {
          signInUrl: "https://login.example.com/account/login",
          registrationUrl: "https://login.example.com/account/register",
        },
      },
    ];
    const w = await shown();
    expect(w.find('[data-test="passkey"]').exists()).toBe(false);
    expect(w.findComponent({ name: "PasskeyPageLink" }).props("href")).toBe(
      `https://login.example.com/account/login?rd=${encodeURIComponent(RD)}`,
    );
    expect(page.offerPasskey).not.toHaveBeenCalled();
    expect(
      w.findComponent({ name: "SidLoginForm" }).props("passwordSignIn"),
    ).toBe(true);
  });
});

describe("the passkeys the page offers by itself", () => {
  // What is tested: the page offers the browser's passkeys once its form is
  // there, without a click, and again when the login field is entered.
  // Bug prevented: a holder of a passkey who must find a button first.
  it("offers them as soon as the form is ready", async () => {
    const w = await shown();
    expect(page.offerPasskey).toHaveBeenCalledOnce();
    w.findComponent({ name: "SidLoginForm" }).vm.$emit("identifier-focus");
    expect(page.offerPasskey).toHaveBeenCalledTimes(2);
  });

  // What is tested: the password form and the passkey button each wait while
  // the other signs in.
  // Bug prevented: both finishing, the page continuing with whichever
  // account came last.
  it("runs one sign-in at a time", async () => {
    const w = await shown();
    const form = w.findComponent({ name: "SidLoginForm" });
    const passkey = w
      .findAllComponents({ name: "QBtn" })
      .find((b) => b.attributes("data-test") === "passkey")!;
    expect(form.props("disable")).toBe(false);
    expect(passkey.props("disable")).toBe(false);
    page.passkeyLoading.value = true;
    await flushPromises();
    expect(form.props("disable")).toBe(true);
    page.passkeyLoading.value = false;
    page.otherWay.value = true;
    await flushPromises();
    expect(form.props("disable")).toBe(false);
    expect(passkey.props("disable")).toBe(true);
  });

  // What is tested: nothing is offered without the method, without the
  // local branch, or to a live session that continues with its step-up.
  // Bug prevented: a challenge started for a sign-in the issuer refuses.
  it("offers none where the page signs nobody in with one", async () => {
    page.answers = [{ ...OPEN, passkey: false }];
    const w = await shown();
    w.findComponent({ name: "SidLoginForm" }).vm.$emit("identifier-focus");
    page.answers = [OPEN];
    page.context = { ...CONFIRMED, local: false };
    await shown();
    page.answers = [OPEN];
    page.context = { ...CONFIRMED, stepUp: { allowedMethods: [1] } };
    await shown();
    expect(page.offerPasskey).not.toHaveBeenCalled();
  });
});

describe("the logins used on the sign-in page", () => {
  const signedIn = { sessionId: "s", pending: null };

  function loginFn(w: Awaited<ReturnType<typeof shown>>) {
    return w.findComponent({ name: "SidLoginForm" }).props("loginFn") as (
      i: string,
      p: string,
    ) => Promise<unknown>;
  }

  // What is tested: the page suggests and forgets the logins of its own
  // installation, by its path on a shared origin.
  // Bug prevented: one installation's logins on another's page.
  it("suggests and forgets those of its installation", async () => {
    page.remembered = [{ login: "alice" }];
    const w = await shown();
    const form = w.findComponent({ name: "SidLoginForm" });
    expect(page.authority).toBe("/i/aaaa");
    expect(form.props("rememberedLogins")).toEqual([{ login: "alice" }]);
    form.vm.$emit("forget-login", "alice");
    expect(page.forget).toHaveBeenCalledExactlyOnceWith("alice");
  });

  // What is tested: a password sign-in ends the passkey offer and records
  // its login only when it succeeded.
  // Bug prevented: a mistyped or refused login suggested next time.
  it("records a password sign-in only once it succeeded", async () => {
    const w = await shown();
    page.login.mockRejectedValueOnce(new Error("refused"));
    await expect(loginFn(w)("alcie", "pw")).rejects.toThrow("refused");
    expect(page.used).not.toHaveBeenCalled();

    page.login.mockResolvedValueOnce(signedIn);
    expect(await loginFn(w)("alice", "pw")).toBe(signedIn);
    expect(page.withoutPasskeyOffer).toHaveBeenCalledTimes(2);
    expect(page.used).toHaveBeenCalledExactlyOnceWith(
      "alice",
      "password",
      signedIn,
    );
  });

  // What is tested: a passkey for a typed login records it; one that named
  // its account itself records nothing.
  // Bug prevented: an empty suggestion, or a question for a login the user
  // did not need.
  it("records a passkey sign-in by the login it was for", async () => {
    await shown();
    await page.onPasskeySuccess!(signedIn, null);
    expect(page.used).not.toHaveBeenCalled();
    await page.onPasskeySuccess!(signedIn, "alice");
    expect(page.used).toHaveBeenCalledExactlyOnceWith(
      "alice",
      "passkey",
      signedIn,
    );
    expect(page.onLoginSuccess).toHaveBeenCalledTimes(2);
  });
});

describe("the sign-in page before it knows the offer", () => {
  // What is tested: an installation that does not answer gets the failure
  // with its connections and no sign-in form; a retry that is answered shows
  // the offered form.
  // Bug prevented: both sign-in forms shown for an installation that never
  // stated them, or a failed page with no way on.
  it("shows no form until the installation answers, and recovers on a retry", async () => {
    page.answers = [null, { ...OPEN, registration: false }];
    page.listed = [{ handle: "aaaa1111", name: "Partner" }];
    const w = await shown();

    const pending = w.findComponent({ name: "SidSignInPending" });
    expect(pending.props("failed")).toBe(true);
    expect(w.findComponent({ name: "SidLoginForm" }).exists()).toBe(false);
    expect(w.find('[data-test="passkey"]').exists()).toBe(false);
    // The connections are confirmed by their own read.
    expect(w.findAll('[data-test="sign-in-connection"]')).toHaveLength(1);

    pending.vm.$emit("retry");
    await flushPromises();
    expect(page.loadOffer).toHaveBeenCalledTimes(2);
    expect(w.findComponent({ name: "SidSignInPending" }).exists()).toBe(false);
    expect(w.findComponent({ name: "SidLoginForm" }).exists()).toBe(true);
  });

  // What is tested: while the read is under way the page waits, without a
  // form and without a failure.
  // Bug prevented: a form flashing before the answer.
  it("waits without a form while the offer is read", async () => {
    page.answers = ["open"];
    const w = await shown();
    const pending = w.findComponent({ name: "SidSignInPending" });
    expect(pending.exists()).toBe(true);
    expect(pending.props("failed")).toBe(false);
    expect(w.findComponent({ name: "SidLoginForm" }).exists()).toBe(false);
  });
});
