// The account's security page adds a passkey to the signed-in account: the
// registration is started at the installation, the device creates the
// passkey, the registration is finished and the list is read again. A
// ceremony the user cancels finishes nothing and reports no success; a
// refusal of the installation is shown. Bug prevented: a page that lists and
// removes passkeys but offers no way to add one, or that reports a passkey
// the installation never stored.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import {
  CredentialType,
  ProfileType,
} from "@structured-id/proto/sid/v1/identity/identity";

const api = vi.hoisted(() => ({
  fetchCredentials: vi.fn(),
  fetchPrincipals: vi.fn(),
  fetchCurrentProfile: vi.fn(),
  readOffer: vi.fn(),
  webAuthnRegistrationStart: vi.fn(),
  webAuthnRegistrationFinish: vi.fn(),
  createPasskey: vi.fn(),
  notify: vi.fn(),
}));

const PasskeyError = vi.hoisted(
  () =>
    class PasskeyError extends Error {
      constructor(readonly failure: string) {
        super(failure);
      }
    },
);

// The ceremony and what decides whether it is offered are the real ones, over
// the installation's calls.
vi.mock("../../composables/useAuthApi", () => ({
  webAuthnRegistrationStart: api.webAuthnRegistrationStart,
  webAuthnRegistrationFinish: api.webAuthnRegistrationFinish,
}));
vi.mock("../../composables/useIdentityApi", () => ({
  fetchCurrentProfile: api.fetchCurrentProfile,
}));
vi.mock("../../composables/useSignInOffer", () => ({
  signInOfferApi: () => ({ read: api.readOffer }),
}));

vi.mock("../../index", async () => ({
  ...(await vi.importActual<object>(
    "../../composables/usePasskeyRegistration",
  )),
  SecuritySettings: {
    name: "SecuritySettings",
    props: ["credentials"],
    template: "<div><slot name='actions' /></div>",
  },
  WrongCurrentPasswordError: class extends Error {},
  fetchCredentials: api.fetchCredentials,
  fetchPrincipals: api.fetchPrincipals,
  revokeCredential: vi.fn(),
  updateCredentialLabel: vi.fn(),
  useSecurityLevel: () => ({
    securityLabel: { value: "" },
    securityColor: { value: "" },
    securityProgress: { value: 0 },
    factorCount: { value: 0 },
    categories: { value: new Set() },
    recoverabilityLabel: { value: "" },
    recoverabilityColor: { value: "" },
    recoverabilityProgress: { value: 0 },
    recoveryMethods: { value: [] },
  }),
}));

vi.mock("../../../index", () => ({
  PasskeyError,
  createPasskey: api.createPasskey,
  refusalMessage: (_e: unknown, fallback: string) => fallback,
}));

vi.mock("../config", () => ({
  useAccountAuth: () => ({ changePassword: vi.fn(), prewarm: vi.fn() }),
  useAccountDialogs: () => ({
    notify: api.notify,
    confirm: vi.fn(),
    prompt: vi.fn(),
  }),
}));

import SecurityPage from "./SecurityPage.vue";

const passthrough = { template: "<div><slot /></div>" };

async function mountPage() {
  const page = mount(SecurityPage, {
    global: {
      stubs: {
        QPage: passthrough,
        QCard: passthrough,
        QCardSection: passthrough,
        QForm: passthrough,
        QInput: true,
        QLinearProgress: true,
        QBtn: {
          props: ["label"],
          emits: ["click"],
          template: "<button @click=\"$emit('click')\">{{ label }}</button>",
        },
      },
    },
  });
  await flushPromises();
  return page;
}

const OPTIONS = new Uint8Array([1]);
const CREATED = new Uint8Array([2]);

describe("SecurityPage, adding a passkey", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("PublicKeyCredential", class {});
    api.fetchCredentials.mockResolvedValue([]);
    api.fetchPrincipals.mockResolvedValue([]);
    api.fetchCurrentProfile.mockResolvedValue({
      profileType: ProfileType.PERSONAL,
    });
    api.readOffer.mockResolvedValue({ passkey: true });
    api.webAuthnRegistrationStart.mockResolvedValue({ options: OPTIONS });
    api.webAuthnRegistrationFinish.mockResolvedValue({});
    api.createPasskey.mockResolvedValue(CREATED);
  });

  it("finishes the registration the device completed and reads the list again", async () => {
    const page = await mountPage();
    expect(api.fetchCredentials).toHaveBeenCalledTimes(1);

    await page.get('[data-test="add-passkey"]').trigger("click");
    await flushPromises();

    expect(api.createPasskey).toHaveBeenCalledWith(OPTIONS, {});
    expect(api.webAuthnRegistrationFinish).toHaveBeenCalledWith(
      CREATED,
      undefined,
    );
    expect(api.notify).toHaveBeenCalledWith("positive", "Passkey added");
    expect(api.fetchCredentials).toHaveBeenCalledTimes(2);
    expect(page.find('[data-test="add-passkey-error"]').exists()).toBe(false);
  });

  it("reports no success when the user cancels on the device", async () => {
    api.createPasskey.mockRejectedValue(new PasskeyError("cancelled"));
    const page = await mountPage();

    await page.get('[data-test="add-passkey"]').trigger("click");
    await flushPromises();

    expect(api.webAuthnRegistrationFinish).not.toHaveBeenCalled();
    expect(api.notify).not.toHaveBeenCalled();
    expect(api.fetchCredentials).toHaveBeenCalledTimes(1);
    expect(page.get('[data-test="add-passkey-error"]').text()).toBe(
      "No passkey was added: the request was cancelled or timed out",
    );
  });

  it("shows the installation's refusal and adds nothing", async () => {
    api.webAuthnRegistrationStart.mockRejectedValue(new Error("refused"));
    const page = await mountPage();

    await page.get('[data-test="add-passkey"]').trigger("click");
    await flushPromises();

    expect(api.createPasskey).not.toHaveBeenCalled();
    expect(api.notify).not.toHaveBeenCalled();
    expect(page.get('[data-test="add-passkey-error"]').text()).toBe(
      "The passkey was not added",
    );
  });

  it("offers nothing in a browser without passkeys", async () => {
    vi.unstubAllGlobals();
    vi.stubGlobal("PublicKeyCredential", undefined);
    const page = await mountPage();
    expect(page.find('[data-test="add-passkey"]').exists()).toBe(false);
  });

  // Bug prevented: on an installation without passkey settings (one reached
  // at an IP address) the browser still knows WebAuthn, and the button led to
  // a refusal. The passkeys the account has stay listed for removal.
  it("offers nothing where the installation serves no passkeys", async () => {
    const held = { type: CredentialType.WEBAUTHN };
    api.fetchCredentials.mockResolvedValue([held]);
    api.readOffer.mockResolvedValue({ passkey: false });
    const page = await mountPage();
    expect(page.find('[data-test="add-passkey"]').exists()).toBe(false);
    expect(
      page.findComponent({ name: "SecuritySettings" }).props("credentials"),
    ).toEqual([held]);
  });

  // Bug prevented: a user of another issuer asked to register, here, a key
  // their own issuer would never accept.
  it("offers nothing to an identity of another issuer", async () => {
    api.fetchCurrentProfile.mockResolvedValue({
      profileType: ProfileType.FEDERATED,
    });
    const page = await mountPage();
    expect(page.find('[data-test="add-passkey"]').exists()).toBe(false);
  });

  // Bug prevented: a button shown for an installation that never said it
  // serves passkeys, or its silence taken for a page that cannot be used.
  it("offers nothing until the installation answers", async () => {
    api.readOffer.mockRejectedValue(new Error("unreachable"));
    const page = await mountPage();
    expect(page.find('[data-test="add-passkey"]').exists()).toBe(false);
    expect(
      page.findComponent({ name: "SecuritySettings" }).props("credentials"),
    ).toEqual([]);
  });
});
