import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import SidPasskeyRegistration from "./SidPasskeyRegistration.vue";

const api = vi.hoisted(() => ({
  startEmailRegistration: vi.fn(),
  resendEmailRegistration: vi.fn(),
  verifyEmailRegistration: vi.fn(),
  passkeyRegistrationStart: vi.fn(),
  passkeyRegistrationFinish: vi.fn(),
}));
vi.mock("../composables/useAuthApi", () => api);
// The sign-in with the passkey just created.
const passkeyCeremony = vi.hoisted(() => vi.fn());
vi.mock("../composables/usePasskeySignIn", () => ({ passkeyCeremony }));

const createPasskey = vi.hoisted(() => vi.fn());
vi.mock("../../index", () => ({
  createPasskey,
  PasskeyError: class PasskeyError extends Error {},
  refusalMessage: (e: unknown, fallback: string) =>
    e instanceof Error ? e.message : fallback,
}));

const CODE_SESSION = { id: "code-session" };

const stubs = {
  "q-card": { template: "<div><slot /></div>" },
  "q-card-section": { template: "<div><slot /></div>" },
  "q-banner": { template: '<div class="banner"><slot /></div>' },
  "q-form": {
    emits: ["submit"],
    template: "<form @submit.prevent=\"$emit('submit')\"><slot /></form>",
  },
  "q-input": {
    props: ["modelValue", "label"],
    emits: ["update:modelValue"],
    template:
      '<input :aria-label="label" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  "q-btn": {
    props: ["label", "type"],
    emits: ["click"],
    template:
      "<button :type=\"type || 'button'\" @click=\"$emit('click')\">{{ label }}</button>",
  },
};

function mountForm(props: Partial<{ claimRequired: boolean }> = {}) {
  return mount(SidPasskeyRegistration, {
    props: { claimRequired: false, inviteRequired: false, ...props },
    global: { stubs },
  });
}

async function fill(w: VueWrapper, label: string, value: string) {
  await w.find(`input[aria-label="${label}"]`).setValue(value);
}

async function submit(w: VueWrapper) {
  await w.find("form").trigger("submit");
  await flushPromises();
}

async function click(w: VueWrapper, label: string) {
  const button = w.findAll("button").find((b) => b.text() === label);
  await button!.trigger("click");
  await flushPromises();
}

describe("SidPasskeyRegistration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.startEmailRegistration.mockResolvedValue({
      otpSessionId: CODE_SESSION,
      maskedTarget: "a****@example.com",
      expiresInSeconds: 600,
      codeLength: 6,
    });
    api.verifyEmailRegistration.mockResolvedValue({ expiresIn: 600n });
    api.passkeyRegistrationStart.mockResolvedValue({
      challenge: new Uint8Array([1]),
      options: new Uint8Array([2]),
    });
    createPasskey.mockResolvedValue(new Uint8Array([3]));
    api.passkeyRegistrationFinish.mockResolvedValue({ credentialId: {} });
    passkeyCeremony.mockResolvedValue({ sessionId: {}, pending: null });
  });

  // The whole path: address, code, passkey, then a sign-in with the new key,
  // since the registration itself opens no session.
  it("registers with a code and a passkey, then signs in with it", async () => {
    const w = mountForm();
    await fill(w, "Email", " alice@example.com ");
    await submit(w);
    expect(api.startEmailRegistration).toHaveBeenCalledWith(
      "alice@example.com",
      { claimToken: undefined, inviteCode: undefined },
    );
    expect(w.text()).toContain("a****@example.com");

    await fill(w, "Code", "123456");
    await submit(w);
    expect(api.verifyEmailRegistration).toHaveBeenCalledWith(
      CODE_SESSION,
      "123456",
    );

    await fill(w, "Passkey name (optional)", "Laptop");
    await click(w, "Create passkey");
    expect(createPasskey).toHaveBeenCalledWith(new Uint8Array([2]));
    expect(api.passkeyRegistrationFinish).toHaveBeenCalledWith(
      new Uint8Array([3]),
      "Laptop",
    );
    expect(passkeyCeremony).toHaveBeenCalledTimes(1);
    expect(w.emitted("success")).toHaveLength(1);
  });

  // An unclaimed installation: the claim token goes with the start, so the
  // account becomes its administrator when it commits.
  it("sends the claim token while the installation is unclaimed", async () => {
    const w = mountForm({ claimRequired: true });
    await fill(w, "Email", "admin@example.com");
    await fill(w, "Claim token", "sidclaim_x");
    await submit(w);
    expect(api.startEmailRegistration).toHaveBeenCalledWith(
      "admin@example.com",
      { claimToken: "sidclaim_x", inviteCode: undefined },
    );
  });

  // A refused start (a held address) is named and stays on the address.
  it("shows a refused start and stays on the address", async () => {
    api.startEmailRegistration.mockRejectedValue(
      new Error("This email address is already registered."),
    );
    const w = mountForm();
    await fill(w, "Email", "taken@example.com");
    await submit(w);
    expect(w.find(".banner").text()).toBe(
      "This email address is already registered.",
    );
    expect(w.find('input[aria-label="Code"]').exists()).toBe(false);
  });

  // A failed finish keeps the passkey step: the same finish can be tried
  // again, and nothing is signed in.
  it("stays on the passkey step when the finish fails", async () => {
    api.passkeyRegistrationFinish.mockRejectedValue(new Error("Try again"));
    const w = mountForm();
    await fill(w, "Email", "alice@example.com");
    await submit(w);
    await fill(w, "Code", "123456");
    await submit(w);
    await click(w, "Create passkey");
    expect(w.find(".banner").text()).toBe("Try again");
    expect(passkeyCeremony).not.toHaveBeenCalled();
    expect(w.findAll("button").some((b) => b.text() === "Create passkey")).toBe(
      true,
    );
  });

  // The account exists even when the sign-in with its passkey does not
  // complete: the page is told so, not that the registration failed.
  it("reports a registered account whose sign-in did not complete", async () => {
    passkeyCeremony.mockRejectedValue(new Error("cancelled"));
    const w = mountForm();
    await fill(w, "Email", "alice@example.com");
    await submit(w);
    await fill(w, "Code", "123456");
    await submit(w);
    await click(w, "Create passkey");
    expect(w.emitted("registered")).toHaveLength(1);
    expect(w.emitted("success")).toBeUndefined();
  });

  it("resends the code of its code session", async () => {
    const w = mountForm();
    await fill(w, "Email", "alice@example.com");
    await submit(w);
    await click(w, "Send a new code");
    expect(api.resendEmailRegistration).toHaveBeenCalledWith(CODE_SESSION);
  });
});
