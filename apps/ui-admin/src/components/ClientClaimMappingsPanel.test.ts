import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { OAuthClient } from "@structured-id/proto/sid/v1/projects/projects";

const store = vi.hoisted(() => ({ updateClientRole: vi.fn() }));
vi.mock("#admin/stores/applications", () => ({
  useApplicationsStore: () => store,
}));
const quasar = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock("quasar", () => ({ useQuasar: () => quasar }));
vi.mock("@structured-id/ui-core", () => ({
  refusalMessage: (e: unknown, fallback: string) =>
    e instanceof Error ? e.message : fallback,
}));

import ClientClaimMappingsPanel from "./ClientClaimMappingsPanel.vue";
import { quasarStubs } from "#admin/test-utils/quasar-stubs";

const stubs = {
  ...quasarStubs,
  QInput: {
    props: ["modelValue", "readonly"],
    emits: ["update:modelValue"],
    template:
      "<input :value='modelValue' :readonly='readonly' @input=\"$emit('update:modelValue', $event.target.value)\" />",
  },
  QSelect: {
    props: ["modelValue"],
    emits: ["update:modelValue"],
    template:
      "<input :value='modelValue' @input=\"$emit('update:modelValue', $event.target.value)\" />",
  },
  QBtn: {
    props: ["label", "disable"],
    emits: ["click"],
    template:
      '<button :disabled="disable" @click="$emit(\'click\')">{{ label }}</button>',
  },
};

const client = (over: Partial<OAuthClient> = {}) =>
  ({
    clientId: "sid_notes",
    name: "Notes",
    claimMappings: [{ source: "literal(acme-corp)", target: "org_name" }],
    ...over,
  }) as OAuthClient;

function shown(of: OAuthClient = client(), readonly = false) {
  return mount(ClientClaimMappingsPanel, {
    props: { client: of, readonly },
    global: { stubs },
  });
}

beforeEach(() => vi.clearAllMocks());

describe("ClientClaimMappingsPanel", () => {
  // What is tested: the stored mappings are listed, and adding one and
  // saving sends the whole list through the client role update, the other
  // lists left out.
  // Bug prevented: a save that sends only the new mapping and drops the
  // ones already stored.
  it("saves the whole list", async () => {
    store.updateClientRole.mockResolvedValue({});
    const view = shown();
    expect(view.findAll('[data-test="claim-mapping"]')).toHaveLength(1);
    expect(
      view.get('[data-test="save-mappings"]').attributes("disabled"),
    ).toBeDefined();

    await view.get('[data-test="add-mapping"]').trigger("click");
    const added = view.findAll('[data-test="claim-mapping"]')[1]!;
    await added.get('[data-test="mapping-target"]').setValue("tier");
    await added.get('[data-test="mapping-value"]').setValue("gold");
    await added.get('[data-test="mapping-scope"]').setValue("openid");
    await view.get('[data-test="save-mappings"]').trigger("click");
    await flushPromises();

    expect(store.updateClientRole).toHaveBeenCalledWith({
      clientId: "sid_notes",
      redirectUris: [],
      allowedScopes: [],
      grantTypes: [],
      claimMappings: {
        mappings: [
          {
            source: "literal(acme-corp)",
            target: "org_name",
            transform: undefined,
          },
          {
            source: "literal(gold)",
            target: "tier",
            transform: undefined,
            when: "scope:openid",
          },
        ],
      },
    });
    expect(quasar.notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: "positive" }),
    );
  });

  // What is tested: while a save is pending the mapping fields cannot be
  // edited, and they can again once it ends.
  // Bug prevented: edits made after the list was sent were not in the
  // request and were overwritten by its answer, under a success message.
  it("locks the fields while a save is pending", async () => {
    let finish!: (v: unknown) => void;
    store.updateClientRole.mockReturnValue(
      new Promise((resolve) => (finish = resolve)),
    );
    const view = shown();
    const target = () =>
      view.get('[data-test="mapping-target"]').attributes("readonly");
    expect(target()).toBeUndefined();
    await view.get('[data-test="mapping-target"]').setValue("org_label");

    await view.get('[data-test="save-mappings"]').trigger("click");

    expect(target()).toBeDefined();
    finish({});
    await flushPromises();
    expect(target()).toBeUndefined();
  });

  // What is tested: removing the last mapping and saving sends an empty
  // list, which clears them.
  it("clears the mappings with an empty list", async () => {
    store.updateClientRole.mockResolvedValue({});
    const view = shown();
    await view.get('[data-test="remove-mapping"]').trigger("click");
    expect(view.find('[data-test="no-claim-mappings"]').exists()).toBe(true);
    await view.get('[data-test="save-mappings"]').trigger("click");
    await flushPromises();
    expect(store.updateClientRole.mock.calls[0]![0].claimMappings).toEqual({
      mappings: [],
    });
  });

  // What is tested: a claim name SID produces is told and cannot be saved.
  // Bug prevented: a field the issuer owns sent as a destination, to be
  // refused only by the server.
  it("does not save a field SID produces", async () => {
    const view = shown();
    await view.get('[data-test="mapping-target"]').setValue("sub");
    expect(view.get('[data-test="mapping-problem"]').text()).toContain(
      "SID produces",
    );
    expect(
      view.get('[data-test="save-mappings"]').attributes("disabled"),
    ).toBeDefined();
    expect(view.get('[data-test="system-fields"]').text()).toContain("sub");
  });

  // What is tested: a save the server refuses shows the refusal and keeps
  // what was entered.
  // Bug prevented: the entered list replaced by the stored one after a
  // refusal, so the correction starts over.
  it("keeps what was entered after a refusal", async () => {
    store.updateClientRole.mockRejectedValue(
      new Error("claim `contact` has more than one producer"),
    );
    const view = shown();
    await view.get('[data-test="mapping-target"]').setValue("contact");
    await view.get('[data-test="save-mappings"]').trigger("click");
    await flushPromises();
    expect(view.get('[data-test="mapping-failure"]').text()).toContain(
      "more than one producer",
    );
    expect(
      (view.get('[data-test="mapping-target"]').element as HTMLInputElement)
        .value,
    ).toBe("contact");
  });

  // What is tested: mappings being edited survive a save of another client
  // setting, which answers the same client with the same stored mappings;
  // they follow the stored ones once those change, and another client's
  // replace them.
  // Bug prevented: saving the scopes on the same tab silently discarding
  // the mappings an administrator was entering.
  it("keeps what is being edited across another setting's save", async () => {
    const view = shown();
    await view.get('[data-test="mapping-target"]').setValue("company");
    const entered = () =>
      (view.get('[data-test="mapping-target"]').element as HTMLInputElement)
        .value;

    await view.setProps({ client: client({ name: "Renamed" }) });
    expect(entered()).toBe("company");

    await view.setProps({
      client: client({
        claimMappings: [{ source: "literal(acme-corp)", target: "stored" }],
      }),
    });
    expect(entered()).toBe("stored");

    await view.get('[data-test="mapping-target"]').setValue("draft");
    await view.setProps({
      client: client({
        clientId: "sid_other",
        claimMappings: [{ source: "literal(acme-corp)", target: "stored" }],
      }),
    });
    expect(entered()).toBe("stored");
  });

  // What is tested: an application SID manages shows its mappings without
  // any way to change them.
  it("only shows the mappings of a managed application", () => {
    const view = shown(client(), true);
    expect(view.findAll('[data-test="claim-mapping"]')).toHaveLength(1);
    expect(view.find('[data-test="add-mapping"]').exists()).toBe(false);
    expect(view.find('[data-test="save-mappings"]').exists()).toBe(false);
    expect(view.find('[data-test="remove-mapping"]').exists()).toBe(false);
  });
});
