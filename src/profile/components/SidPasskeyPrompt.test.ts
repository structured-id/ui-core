import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { PasskeyPromptMode } from "@structured-id/proto/sid/v1/identity/identity";

const api = vi.hoisted(() => ({
  state: vi.fn(),
  dismiss: vi.fn(),
  start: vi.fn(),
  finish: vi.fn(),
  createPasskey: vi.fn(),
}));

vi.mock("../composables/useIdentityApi", () => ({
  fetchPasskeyPromptState: api.state,
  dismissPasskeyPrompt: api.dismiss,
  fetchCurrentProfile: vi.fn(),
}));
vi.mock("../composables/useAuthApi", () => ({
  webAuthnRegistrationStart: api.start,
  webAuthnRegistrationFinish: api.finish,
}));
vi.mock("../../index", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createPasskey: api.createPasskey,
}));

import { PasskeyError } from "../../index";
import SidPasskeyPrompt from "./SidPasskeyPrompt.vue";

const passthrough = { template: "<div><slot /></div>" };
const stubs = {
  QBanner: {
    template: "<div><slot name='avatar' /><slot /><slot name='action' /></div>",
  },
  QDialog: {
    name: "QDialog",
    props: ["modelValue"],
    template: "<div v-if='modelValue'><slot /></div>",
  },
  QCard: passthrough,
  QCardSection: passthrough,
  QCardActions: passthrough,
  QIcon: true,
  QBtn: {
    props: ["label", "loading", "disable"],
    emits: ["click"],
    template:
      "<button :disabled='disable' @click=\"$emit('click')\">{{ label }}</button>",
  },
};

const PROMPT = '[data-test="passkey-prompt"]';
const ADD = '[data-test="passkey-prompt-add"]';
const DISMISS = '[data-test="passkey-prompt-dismiss"]';

/** The installation decides `decision` in `mode`. */
function decides(decision: string, mode = PasskeyPromptMode.ENCOURAGED) {
  api.state.mockResolvedValue({ decision, mode });
}

async function shown(props: { suspended?: boolean } = {}) {
  const w = mount(SidPasskeyPrompt, { props, global: { stubs } });
  await flushPromises();
  return w;
}

describe("SidPasskeyPrompt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("PublicKeyCredential", class {});
    api.dismiss.mockResolvedValue(undefined);
    api.start.mockResolvedValue({ options: new Uint8Array([1]) });
    api.createPasskey.mockResolvedValue(new Uint8Array([2]));
    api.finish.mockResolvedValue({});
    decides("banner");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // What is tested: the prompt takes the form the installation decided.
  // Bug prevented: a rule of the page's own, prompting an account that has a
  // passkey or an installation without them.
  it("is shown as the installation decides", async () => {
    let w = await shown();
    expect(w.find(PROMPT).exists()).toBe(true);
    expect(w.text()).toContain("Not now");

    decides("modal");
    w = await shown();
    expect(w.findComponent({ name: "QDialog" }).find(PROMPT).exists()).toBe(
      true,
    );
    expect(w.text()).toContain("Remind me later");

    decides("none", PasskeyPromptMode.NONE);
    w = await shown();
    expect(w.find(PROMPT).exists()).toBe(false);
  });

  // What is tested: without an answer, or a browser that can create one,
  // nothing is prompted.
  // Bug prevented: a page broken by an optional prompt, or a button that can
  // only fail.
  it("prompts nothing without an answer or browser support", async () => {
    api.state.mockRejectedValueOnce(new Error("unreachable"));
    expect((await shown()).find(PROMPT).exists()).toBe(false);

    vi.stubGlobal("PublicKeyCredential", undefined);
    api.state.mockClear();
    expect((await shown()).find(PROMPT).exists()).toBe(false);
    expect(api.state).not.toHaveBeenCalled();
  });

  // What is tested: putting it off closes it at once and records one
  // dismissal, also when recording fails.
  // Bug prevented: a dialog the user cannot close while the installation is
  // unreachable.
  it("closes at once when put off", async () => {
    decides("modal");
    api.dismiss.mockRejectedValue(new Error("unreachable"));
    const w = await shown();
    await w.get(DISMISS).trigger("click");
    expect(w.find(PROMPT).exists()).toBe(false);
    await flushPromises();
    expect(api.dismiss).toHaveBeenCalledOnce();
    expect(w.find(PROMPT).exists()).toBe(false);
  });

  // What is tested: a finished registration reports the passkey and closes
  // the prompt without counting a dismissal.
  it("closes once the passkey is registered", async () => {
    const w = await shown();
    await w.get(ADD).trigger("click");
    await flushPromises();
    expect(api.createPasskey).toHaveBeenCalledWith(new Uint8Array([1]), {});
    expect(api.finish).toHaveBeenCalledExactlyOnceWith(
      new Uint8Array([2]),
      undefined,
    );
    expect(w.emitted("added")).toHaveLength(1);
    expect(w.find(PROMPT).exists()).toBe(false);
    expect(api.dismiss).not.toHaveBeenCalled();
  });

  // What is tested: a cancelled ceremony adds nothing, says so, counts no
  // dismissal and can be tried again.
  // Bug prevented: a cancelled device dialog taken for a passkey, or for the
  // user's refusal of the prompt.
  it("stays when the user cancels on the device", async () => {
    api.createPasskey.mockRejectedValueOnce(
      new PasskeyError("cancelled", "cancelled"),
    );
    const w = await shown();
    await w.get(ADD).trigger("click");
    await flushPromises();
    expect(api.finish).not.toHaveBeenCalled();
    expect(w.emitted("added")).toBeUndefined();
    expect(api.dismiss).not.toHaveBeenCalled();
    expect(w.get('[data-test="passkey-prompt-error"]').text()).toBe(
      "No passkey was added: the request was cancelled or timed out",
    );

    await w.get(ADD).trigger("click");
    await flushPromises();
    expect(w.emitted("added")).toHaveLength(1);
  });

  // What is tested: a passkey the policy requires cannot be put off, and is
  // never asked for by a dialog nobody can close.
  it("offers no way to put a required passkey off", async () => {
    decides("modal", PasskeyPromptMode.REQUIRED);
    const w = await shown();
    expect(w.findComponent({ name: "QDialog" }).exists()).toBe(false);
    expect(w.find(ADD).exists()).toBe(true);
    expect(w.find(DISMISS).exists()).toBe(false);
  });

  // What is tested: beside a page that adds passkeys itself nothing is
  // prompted, and leaving that page asks the installation anew.
  // Bug prevented: a prompt for a passkey the user just added there.
  it("asks again after a page that adds passkeys itself", async () => {
    const w = await shown();
    await w.setProps({ suspended: true });
    expect(w.find(PROMPT).exists()).toBe(false);
    decides("none");
    await w.setProps({ suspended: false });
    await flushPromises();
    expect(api.state).toHaveBeenCalledTimes(2);
    expect(w.find(PROMPT).exists()).toBe(false);
  });
});
