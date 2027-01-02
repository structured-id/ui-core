import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, shallowMount } from "@vue/test-utils";

// The page's boundary: the installation's registration state and policy,
// and the password ceremonies.
const api = vi.hoisted(() => ({
  getInstanceStatus: vi.fn(),
  getEnrollmentPolicy: vi.fn(),
  readRegistrationSettings: vi.fn(),
  register: vi.fn(),
  login: vi.fn(),
  onLoginSuccess: vi.fn(),
  passkeysSupported: vi.fn(),
  startEmailRegistration: vi.fn(),
  startBffLogin: vi.fn(),
  account: { isAuthenticated: false },
}));

vi.mock("../../index", () => ({
  SidEmailCode: {
    name: "SidEmailCode",
    props: ["session", "maskedTarget", "codeLength"],
    emits: ["confirmed"],
    template: "<form />",
  },
  startEmailRegistration: api.startEmailRegistration,
  AdministratorClaim: { UNSPECIFIED: 0, OPEN: 1, CLAIMED: 2 },
  EnrollmentMode: {
    UNSPECIFIED: 0,
    OPEN: 1,
    INVITE_ONLY: 2,
    ADMIN_ONLY: 3,
    DOMAIN_RESTRICTED: 4,
  },
  SidRegistrationForm: {
    name: "SidRegistrationForm",
    props: [
      "registerFn",
      "claimRequired",
      "inviteRequired",
      "initialInviteCode",
      "loginUrl",
      "principalTypes",
      "usernameMinLength",
    ],
    emits: ["success"],
    template: "<form />",
  },
  SidPasskeyRegistration: {
    name: "SidPasskeyRegistration",
    props: ["claimRequired", "inviteRequired", "initialInviteCode"],
    emits: ["success", "registered"],
    template: "<form />",
  },
  getInstanceStatus: api.getInstanceStatus,
  getEnrollmentPolicy: api.getEnrollmentPolicy,
  passkeysSupported: api.passkeysSupported,
  readRegistrationSettings: api.readRegistrationSettings,
  useLoginSuccess: () => ({ onLoginSuccess: api.onLoginSuccess }),
}));

vi.mock("../../../index", () => ({
  refusalMessage: (_e: unknown, fallback: string) => fallback,
  registrationRequirement: (e: { requirement?: string }) =>
    e.requirement ?? null,
  rpcReason: (e: { reason?: string }) => e.reason ?? null,
  startBffLogin: api.startBffLogin,
  useAuthStore: () => api.account,
}));

vi.mock("../config", () => ({
  useAccountAuth: () => ({
    register: api.register,
    login: api.login,
    prewarm: vi.fn().mockResolvedValue(undefined),
  }),
}));

const query: Record<string, string> = {};
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock("vue-router", () => ({
  useRoute: () => ({ query }),
  useRouter: () => ({
    push,
    replace,
    resolve: (path: string) => ({ href: path }),
  }),
}));

import { arrivedInvitation } from "../arrivedInvitation";
import RegisterPage from "./RegisterPage.vue";

function mountPage() {
  return shallowMount(RegisterPage, {
    global: {
      stubs: {
        CeremonyFrame: { template: "<div><slot /></div>" },
        QCard: { template: "<div><slot /></div>" },
        QDialog: {
          props: ["modelValue"],
          template: "<div v-if='modelValue'><slot /></div>",
        },
        QCardSection: { template: "<div><slot /></div>" },
        QCardActions: { template: "<div><slot /></div>" },
        QSkeleton: true,
        QBtn: true,
        QBanner: { template: "<div><slot /><slot name='action' /></div>" },
      },
    },
  });
}

function form(w: ReturnType<typeof mountPage>) {
  return w.findComponent({ name: "SidRegistrationForm" });
}

describe("RegisterPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const k of Object.keys(query)) delete query[k];
    api.passkeysSupported.mockReturnValue(true);
    // A self-hosted installation's open registration, unless a case says
    // otherwise.
    api.readRegistrationSettings.mockResolvedValue({
      open: true,
      principalTypes: ["email", "phone", "username"],
      usernameMinLength: 3,
      passkeys: true,
    });
  });

  // A notice another installation delivered opens this page with the
  // invitation's reference and no code: its holder signs in with the account
  // the notice reached, and that sign-in names the invitation.
  // Bug prevented: a form asking the holder for a code nobody gave them.
  it("starts the sign-in a delivered notice is for", async () => {
    sessionStorage.clear();
    api.account.isAuthenticated = false;
    query.invitation = "AaLWU5txdOi7PVQQh5m7dQ";
    const w = mountPage();
    await flushPromises();

    expect(api.startBffLogin).toHaveBeenCalledExactlyOnceWith(
      undefined,
      "/account",
    );
    expect(
      arrivedInvitation("https://sid.example.com/oauth2/authorize?a=1"),
    ).toBe("AaLWU5txdOi7PVQQh5m7dQ");
    expect(form(w).exists()).toBe(false);
    expect(api.getEnrollmentPolicy).not.toHaveBeenCalled();
  });

  // Who is signed in has an account here already: nothing is registered, and
  // no later sign-in names the invitation.
  it("opens the account of a user signed in already", async () => {
    sessionStorage.clear();
    api.account.isAuthenticated = true;
    query.invitation = "AaLWU5txdOi7PVQQh5m7dQ";
    mountPage();
    await flushPromises();

    expect(replace).toHaveBeenCalledExactlyOnceWith("/account");
    expect(api.startBffLogin).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
    api.account.isAuthenticated = false;
  });

  // The policy may admit visitors while the installation itself takes no
  // registrations (its own switch is off): it then publishes registration
  // as closed, with the types and minimum unchanged.
  // Bug prevented: the form shown on the direct address, where the first
  // request of the registration is refused.
  it("offers no form when the installation publishes registration closed", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 2 });
    api.getEnrollmentPolicy.mockResolvedValue({ mode: 1 });
    api.readRegistrationSettings.mockResolvedValue({
      open: false,
      principalTypes: ["email", "phone", "username"],
      usernameMinLength: 3,
    });
    const w = mountPage();
    await flushPromises();

    expect(form(w).exists()).toBe(false);
    expect(w.text()).toContain("does not accept registration");
  });

  // The form admits what the installation publishes: its types and its
  // username minimum, not values of the page's own.
  // Bug prevented: a three-character name stopped before any request on an
  // installation that admits it, because the form assumed six.
  it("gives the form the installation's registration settings", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 2 });
    api.getEnrollmentPolicy.mockResolvedValue({ mode: 1 });
    const w = mountPage();
    await flushPromises();

    expect(form(w).props("principalTypes")).toEqual([
      "email",
      "phone",
      "username",
    ]);
    expect(form(w).props("usernameMinLength")).toBe(3);
  });

  // Under a domain-restricted policy the installation registers an email
  // only, and the form offers nothing else.
  it("offers only an email under a domain-restricted policy", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 2 });
    api.getEnrollmentPolicy.mockResolvedValue({ mode: 4 });
    api.readRegistrationSettings.mockResolvedValue({
      open: true,
      principalTypes: ["email"],
      usernameMinLength: undefined,
    });
    const w = mountPage();
    await flushPromises();

    expect(form(w).props("principalTypes")).toEqual(["email"]);
    expect(form(w).props("usernameMinLength")).toBeUndefined();
  });

  // Settings that cannot be read are an outage: no form opens with values
  // the installation never stated.
  it("shows an outage when the settings cannot be read", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 2 });
    api.getEnrollmentPolicy.mockResolvedValue({ mode: 1 });
    api.readRegistrationSettings.mockRejectedValue(new Error("UNAVAILABLE"));
    const w = mountPage();
    await flushPromises();

    expect(form(w).exists()).toBe(false);
    expect(w.text()).toContain("cannot be reached");
  });

  // The claim registration is a scenario of its own: the first administrator
  // registers by the claim's rules. The published admission neither limits
  // its form nor, when it cannot be read, closes it.
  it.each([
    [
      "published",
      () =>
        Promise.resolve({ open: false, principalTypes: [], passkeys: true }),
    ],
    ["unread", () => Promise.reject(new Error("UNAVAILABLE"))],
  ])(
    "keeps the claim registration's own admission (%s settings)",
    async (_name, answer) => {
      api.getInstanceStatus.mockResolvedValue({ claim: 1 });
      api.readRegistrationSettings.mockImplementation(answer);
      const w = mountPage();
      await flushPromises();

      expect(form(w).props("claimRequired")).toBe(true);
      expect(form(w).props("principalTypes")).toBeUndefined();
    },
  );

  // While the installation waits for its first administrator, the claim
  // token alone admits a registration: the policy is not even read.
  it("asks for the claim token while the installation is unclaimed", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 1 });
    const w = mountPage();
    await flushPromises();

    expect(form(w).props("claimRequired")).toBe(true);
    expect(form(w).props("inviteRequired")).toBe(false);
    expect(api.getEnrollmentPolicy).not.toHaveBeenCalled();
  });

  // Once claimed, an invite-only policy asks for an invite, pre-filled from
  // the link an administrator shared. The installation publishes
  // registration as closed to a visitor then: the invite is its own entry.
  it("asks for an invite under an invite-only policy", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 2 });
    api.getEnrollmentPolicy.mockResolvedValue({ mode: 2 });
    api.readRegistrationSettings.mockResolvedValue({
      open: false,
      principalTypes: ["email", "phone", "username"],
      usernameMinLength: 3,
    });
    query.invite = "ABCD1234";
    const w = mountPage();
    await flushPromises();

    expect(form(w).props("claimRequired")).toBe(false);
    expect(form(w).props("inviteRequired")).toBe(true);
    expect(form(w).props("initialInviteCode")).toBe("ABCD1234");
  });

  // The way back to sign-in keeps the authorization continuation.
  it("keeps the continuation on its sign-in link", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 1 });
    query.rd = "https://sid.example.com/oauth2/authorize?client_id=a";
    const w = mountPage();
    await flushPromises();

    expect(form(w).props("loginUrl")).toBe(
      `/account/login?rd=${encodeURIComponent(query.rd)}`,
    );
  });

  // An administrator-only installation offers no form at all.
  it("offers no registration when only administrators create accounts", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 2 });
    api.getEnrollmentPolicy.mockResolvedValue({ mode: 3 });
    const w = mountPage();
    await flushPromises();

    expect(form(w).exists()).toBe(false);
    expect(w.text()).toContain("does not accept registration");
  });

  // An unreachable installation is an outage, not an open registration.
  it("shows an outage instead of a form when the state cannot be read", async () => {
    api.getInstanceStatus.mockRejectedValue(new Error("UNAVAILABLE"));
    const w = mountPage();
    await flushPromises();

    expect(form(w).exists()).toBe(false);
    expect(w.text()).toContain("cannot be reached");
  });

  // An invited user can register with an emailed code and a passkey instead of
  // a password; the invite carries over. An account created without a session
  // signs in on the page that keeps the waiting request.
  it("registers with an emailed code and a passkey on request", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 2 });
    api.getEnrollmentPolicy.mockResolvedValue({ mode: 2 });
    query.invite = "ABCD1234";
    query.rd = "https://sid.example.com/oauth2/authorize?client_id=a";
    const w = mountPage();
    await flushPromises();
    const passkey = () => w.findComponent({ name: "SidPasskeyRegistration" });
    expect(form(w).exists()).toBe(true);
    expect(passkey().exists()).toBe(false);

    await w.find('[data-test="registration-switch"]').trigger("click");

    expect(form(w).exists()).toBe(false);
    expect(passkey().props("inviteRequired")).toBe(true);
    expect(passkey().props("initialInviteCode")).toBe("ABCD1234");

    const signedIn = { sessionId: "s", expiresIn: 600 };
    passkey().vm.$emit("success", signedIn);
    expect(api.onLoginSuccess).toHaveBeenCalledWith(signedIn);

    passkey().vm.$emit("registered");
    expect(push).toHaveBeenCalledWith(
      `/account/login?rd=${encodeURIComponent(query.rd)}`,
    );
  });

  // The registration ends in a passkey: it is offered only where both the
  // installation and the browser can make one. An installation reached at an
  // IP address publishes none even over HTTPS. The password form stays.
  // Bug prevented: a way offered that the installation refuses at its start,
  // or that the browser cannot finish after the code was mailed.
  it.each([
    ["an open registration", 2, 1, { passkeys: false }, true],
    ["an invitation", 2, 2, { passkeys: false, open: false }, true],
    ["the claim", 1, 0, { passkeys: false }, true],
    ["a browser without passkeys", 2, 1, { passkeys: true }, false],
    ["the claim in such a browser", 1, 0, { passkeys: true }, false],
  ])(
    "offers only the password where no passkey can be made: %s",
    async (_name, claim, mode, published, supported) => {
      api.getInstanceStatus.mockResolvedValue({ claim });
      api.getEnrollmentPolicy.mockResolvedValue({ mode });
      api.passkeysSupported.mockReturnValue(supported);
      api.readRegistrationSettings.mockResolvedValue({
        open: true,
        principalTypes: ["email"],
        usernameMinLength: undefined,
        ...published,
      });
      const w = mountPage();
      await flushPromises();

      expect(form(w).exists()).toBe(true);
      expect(w.find('[data-test="registration-switch"]').exists()).toBe(false);
    },
  );

  // What is tested: on a page whose origin admits no passkey, registering
  // with one leads to the installation's own page, the request and the
  // invitation kept; no code is mailed here first.
  // Bug prevented: a user who confirmed the mailed code on an application's
  // page and then could create no passkey there.
  it("leads to the page that makes a passkey where this one cannot", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 2 });
    api.getEnrollmentPolicy.mockResolvedValue({ mode: 2 });
    api.readRegistrationSettings.mockResolvedValue({
      open: false,
      principalTypes: ["email"],
      usernameMinLength: undefined,
      passkeys: false,
      passkeyPages: {
        signInUrl: "https://login.example.com/account/login",
        registrationUrl: "https://login.example.com/account/register",
      },
    });
    query.invite = "ABCD1234";
    query.rd = "https://sid.example.com/oauth2/authorize?client_id=a";
    const w = mountPage();
    await flushPromises();

    expect(form(w).exists()).toBe(true);
    expect(w.find('[data-test="registration-switch"]').exists()).toBe(false);
    expect(w.findComponent({ name: "PasskeyPageLink" }).props("href")).toBe(
      `https://login.example.com/account/register?rd=${encodeURIComponent(query.rd)}&invite=ABCD1234`,
    );
  });

  // The first administrator may register with a code and a passkey too.
  it("offers the claim a passkey where the installation serves them", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 1 });
    const w = mountPage();
    await flushPromises();
    expect(w.find('[data-test="registration-switch"]').exists()).toBe(true);
  });

  // The code is mailed: where no email registers, the way is not offered.
  it("offers no emailed code where an email does not register", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 2 });
    api.getEnrollmentPolicy.mockResolvedValue({ mode: 1 });
    api.readRegistrationSettings.mockResolvedValue({
      open: true,
      principalTypes: ["username"],
      usernameMinLength: 3,
      passkeys: true,
    });
    const w = mountPage();
    await flushPromises();

    expect(form(w).exists()).toBe(true);
    expect(w.find('[data-test="registration-switch"]').exists()).toBe(false);
  });

  // The new account signs in with the same password, and the sign-in (with
  // a factor it may still owe) continues once the form closes.
  it("signs the new account in and hands the sign-in on", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 1 });
    const signedIn = { sessionId: "s", expiresIn: 600, pending: null };
    api.login.mockResolvedValue(signedIn);
    const w = mountPage();
    await flushPromises();

    const registerFn = form(w).props("registerFn") as (
      ...a: unknown[]
    ) => Promise<void>;
    await registerFn("admin", "pw", { claimToken: "sidclaim_x" });
    expect(api.register).toHaveBeenCalledWith(
      "admin",
      "pw",
      { claimToken: "sidclaim_x" },
      undefined,
    );
    expect(api.login).toHaveBeenCalledWith("admin", "pw");

    form(w).vm.$emit("success", {
      identifier: "admin",
      principalType: "username",
    });
    await flushPromises();
    expect(api.onLoginSuccess).toHaveBeenCalledWith(signedIn);
  });

  describe("an invitation mailed to the address", () => {
    type Register = (...a: unknown[]) => Promise<void>;
    const INVITED = { inviteCode: "ABCD1234" };
    const unconfirmed = () =>
      Object.assign(new Error("restricted"), { requirement: "verified_email" });

    async function invited(settings = {}) {
      api.getInstanceStatus.mockResolvedValue({ claim: 2 });
      api.getEnrollmentPolicy.mockResolvedValue({ mode: 1 });
      api.readRegistrationSettings.mockResolvedValue({
        open: true,
        principalTypes: ["email"],
        passkeys: true,
        ...settings,
      });
      api.login.mockResolvedValue({ sessionId: "s" });
      api.startEmailRegistration.mockResolvedValue({
        otpSessionId: "code-session",
        maskedTarget: "a****@example.com",
        codeLength: 6,
      });
      const w = mountPage();
      await flushPromises();
      const register = form(w).props("registerFn") as Register;
      return {
        w,
        submit: () => register("alice@example.com", "pw", INVITED),
        code: () => w.findComponent({ name: "SidEmailCode" }),
      };
    }

    // The installation asks for a code of this registration: the page mails
    // it, and the same registration goes on with the confirmed address.
    // Bug prevented: the refusal shown to the user with no way to go on.
    it("registers once a mailed code confirmed the address", async () => {
      api.register.mockRejectedValueOnce(unconfirmed()).mockResolvedValue({});
      const { submit, code } = await invited();
      const done = submit();
      await flushPromises();

      expect(api.startEmailRegistration).toHaveBeenCalledWith(
        "alice@example.com",
        INVITED,
      );
      expect(code().props("maskedTarget")).toBe("a****@example.com");
      expect(api.register).toHaveBeenCalledTimes(1);

      code().vm.$emit("confirmed", "csrf-r");
      await done;

      expect(api.register).toHaveBeenLastCalledWith(
        "alice@example.com",
        "pw",
        { ...INVITED, enrollmentCsrf: "csrf-r" },
        undefined,
      );
      expect(api.login).toHaveBeenCalledTimes(1);
      expect(code().exists()).toBe(false);
    });

    // The password is refused after the address was confirmed: the next
    // attempt goes on with the confirmed address, without another code.
    it("keeps the confirmed address for the next attempt", async () => {
      api.register
        .mockRejectedValueOnce(unconfirmed())
        .mockRejectedValueOnce(new Error("password refused"))
        .mockResolvedValue({});
      const { submit, code } = await invited();
      const first = submit();
      await flushPromises();
      code().vm.$emit("confirmed", "csrf-r");
      await expect(first).rejects.toThrow("password refused");

      await submit();

      expect(api.startEmailRegistration).toHaveBeenCalledTimes(1);
      expect(api.register).toHaveBeenLastCalledWith(
        "alice@example.com",
        "pw",
        { ...INVITED, enrollmentCsrf: "csrf-r" },
        undefined,
      );
    });

    // Cancelled, nothing is registered and nobody is signed in.
    it("registers nothing when the code is cancelled", async () => {
      api.register.mockRejectedValueOnce(unconfirmed());
      const { w, submit } = await invited();
      const done = submit();
      await flushPromises();
      await w.find('[label="Cancel"]').trigger("click");

      await expect(done).rejects.toThrow("not confirmed");
      expect(api.register).toHaveBeenCalledTimes(1);
      expect(api.login).not.toHaveBeenCalled();
    });

    // A page of another site cannot hold the confirmed registration: the
    // user goes on at the installation's own page, the invitation kept.
    it("leads to the installation's page where this one cannot confirm", async () => {
      api.register.mockRejectedValueOnce(unconfirmed());
      const { w, submit } = await invited({
        passkeys: false,
        passkeyPages: {
          signInUrl: "https://login.example.com/account/login",
          registrationUrl: "https://login.example.com/account/register",
        },
      });
      api.startEmailRegistration.mockRejectedValue(
        Object.assign(new Error("no"), { reason: "FEATURE_NOT_CONFIGURED" }),
      );

      await expect(submit()).rejects.toThrow("cannot be confirmed");
      await flushPromises();

      expect(
        w.find('[data-test="own-registration-page"]').attributes("href"),
      ).toBe("https://login.example.com/account/register?invite=ABCD1234");
    });

    // Any other refusal stays a refusal: no code is mailed for it.
    it("mails no code for another refusal", async () => {
      api.register.mockRejectedValueOnce(new Error("taken"));
      const { submit } = await invited();
      await expect(submit()).rejects.toThrow("taken");
      expect(api.startEmailRegistration).not.toHaveBeenCalled();
    });
  });
});
