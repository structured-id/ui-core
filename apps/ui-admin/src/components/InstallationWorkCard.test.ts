import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { RpcError } from "@protobuf-ts/runtime-rpc";

const mocks = vi.hoisted(() => ({
  createInstallationWork: vi.fn(),
  register: vi.fn(),
}));

vi.mock("@structured-id/ui-core", () => ({ getAccountTransport: () => ({}) }));

vi.mock("@structured-id/ui-core/profile", () => ({
  createAuth: () => ({ register: mocks.register }),
}));

vi.mock("#admin/passwordClient", () => ({ loadPasswordClient: vi.fn() }));

vi.mock("@structured-id/proto/sid/v1/admin/admin.client", () => ({
  AdminServiceClient: class {
    createInstallationWork = mocks.createInstallationWork;
  },
}));

import InstallationWorkCard from "./InstallationWorkCard.vue";
import { quasarStubs } from "#admin/test-utils/quasar-stubs";

function mountCard() {
  return mount(InstallationWorkCard, {
    global: {
      plugins: [createPinia()],
      stubs: {
        ...quasarStubs,
        QInput: {
          template:
            '<input class="q-input" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
          props: ["modelValue"],
          emits: ["update:modelValue"],
        },
        QForm: {
          template:
            "<form @submit.prevent=\"$emit('submit', $event)\"><slot /></form>",
          emits: ["submit"],
        },
        QLinearProgress: { template: "<span />" },
      },
    },
  });
}

/** Take the step and answer it with a context for this administrator. */
async function opened() {
  mocks.createInstallationWork.mockResolvedValueOnce({
    response: { enrollment: { expiresIn: 900n, browserCsrf: "csrf-w" } },
  });
  const wrapper = mountCard();
  await wrapper.get('[data-test="local-account-create"]').trigger("click");
  await flushPromises();
  await wrapper.get('[data-test="local-account-name"]').setValue("local_admin");
  await wrapper
    .get('[data-test="local-account-secret"]')
    .setValue("a long password");
  return wrapper;
}

describe("InstallationWorkCard", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  // The holder sets the first password through the context the step opened,
  // sending its CSRF token; the card then says where the account signs in.
  it("sets the first password through the step's context", async () => {
    mocks.register.mockResolvedValueOnce({});
    const wrapper = await opened();
    await wrapper.get('[data-test="local-account-password"]').trigger("submit");
    await flushPromises();

    expect(mocks.register).toHaveBeenCalledWith(
      "local_admin",
      "a long password",
      { enrollmentCsrf: "csrf-w" },
      expect.any(Function),
    );
    expect(wrapper.find('[data-test="local-account-enrolled"]').exists()).toBe(
      true,
    );
    expect(wrapper.text()).toContain("its own domain");
  });

  // A context that ended before the password was set is not retried: the
  // administrator takes the step again, offered once more, and nothing else
  // is created. Bug prevented: an ended context left on screen, failing every
  // attempt, or the card then reading as if the account existed, with no way
  // to take the step again.
  it("asks to take the step again when its context ended", async () => {
    mocks.register.mockRejectedValueOnce(
      new RpcError("ended", "FAILED_PRECONDITION"),
    );
    const wrapper = await opened();
    await wrapper.get('[data-test="local-account-password"]').trigger("submit");
    await flushPromises();

    expect(wrapper.find('[data-test="local-account-password"]').exists()).toBe(
      false,
    );
    expect(wrapper.text()).toContain("Create the local account again");
    expect(wrapper.find('[data-test="local-account-exists"]').exists()).toBe(
      false,
    );
    expect(wrapper.find('[data-test="local-account-create"]').exists()).toBe(
      true,
    );
  });

  // Another administrator's step, or one after the password is set, opens no
  // context: the card says the account exists and offers no form.
  it("offers no form when the step opened no context", async () => {
    mocks.createInstallationWork.mockResolvedValueOnce({ response: {} });
    const wrapper = mountCard();
    await wrapper.get('[data-test="local-account-create"]').trigger("click");
    await flushPromises();

    expect(wrapper.find('[data-test="local-account-exists"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-test="local-account-password"]').exists()).toBe(
      false,
    );
  });
});
