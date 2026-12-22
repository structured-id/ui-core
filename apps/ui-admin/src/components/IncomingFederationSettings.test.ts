import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import IncomingFederationSettings, {
  type AdmittedSource,
} from "./IncomingFederationSettings.vue";

const ACME = "0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d01";
const ACME_TOO = "0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d02";
const OTHER = "0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d03";

// Stubs that carry values both ways, so typing and clicking reach the form.
const stubs = {
  QToggle: {
    props: ["modelValue", "label"],
    emits: ["update:modelValue"],
    template:
      '<input type="checkbox" class="q-toggle" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)" />',
  },
  QInput: {
    props: ["modelValue", "label", "error", "errorMessage"],
    emits: ["update:modelValue"],
    template:
      '<div><input class="q-input" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" /><span v-if="error" class="q-input-error">{{ errorMessage }}</span><slot name="prepend" /></div>',
  },
  QBtn: {
    props: ["label", "disable"],
    emits: ["click"],
    template:
      '<button class="q-btn" :disabled="disable" @click="$emit(\'click\')">{{ label }}</button>',
  },
  QPopupEdit: {
    props: ["modelValue"],
    emits: ["save"],
    template:
      "<button class=\"popup-save\" @click=\"$emit('save', 'Renamed')\" />",
  },
  QChip: {
    props: ["label"],
    template: '<span class="q-chip">{{ label }}</span>',
  },
  QIcon: { template: "<i />" },
  QList: { template: "<div><slot /></div>" },
  QItem: { template: "<div><slot /></div>" },
  QItemSection: { template: "<div><slot /></div>" },
  QItemLabel: { template: "<div><slot /></div>" },
};

/** The settings form over the given starting values, with its current state. */
function mountForm(start: {
  personal?: boolean;
  foreign?: boolean;
  sources?: AdmittedSource[];
}) {
  const personal = ref(start.personal ?? false);
  const foreign = ref(start.foreign ?? false);
  const sources = ref<AdmittedSource[]>(start.sources ?? []);
  const Host = defineComponent({
    setup: () => () =>
      h(IncomingFederationSettings, {
        personal: personal.value,
        "onUpdate:personal": (v: boolean) => (personal.value = v),
        foreign: foreign.value,
        "onUpdate:foreign": (v: boolean) => (foreign.value = v),
        sources: sources.value,
        "onUpdate:sources": (v: AdmittedSource[]) => (sources.value = v),
      }),
  });
  const wrapper = mount(Host, { global: { stubs } });
  return { wrapper, personal, foreign, sources };
}

describe("IncomingFederationSettings", () => {
  // Federated sign-in is derived from the two kinds, never a third switch.
  // Bug prevented: the indicator showing on while both kinds are off, or a
  // single "enable federation" switch turning both on together.
  it("derives federated sign-in from the two independent toggles", async () => {
    const { wrapper, personal, foreign } = mountForm({});
    const indicator = () =>
      wrapper.get('[data-test="federation-indicator"]').text();
    expect(indicator()).toBe("Off");

    await wrapper.get('[data-test="allow-foreign-corporate"]').setValue(true);
    expect(foreign.value).toBe(true);
    expect(personal.value).toBe(false);
    expect(indicator()).toBe("On");

    await wrapper.get('[data-test="allow-foreign-corporate"]').setValue(false);
    await wrapper.get('[data-test="allow-personal"]').setValue(true);
    expect(personal.value).toBe(true);
    expect(foreign.value).toBe(false);
    expect(indicator()).toBe("On");
  });

  // The source list belongs to the Corporate kind only; an empty list
  // admits none, and the form says so.
  it("shows the source list only with Corporate admitted, and explains an empty one", async () => {
    const off = mountForm({ personal: true });
    expect(off.wrapper.find('[data-test="admitted-sources"]').exists()).toBe(
      false,
    );
    const on = mountForm({ foreign: true });
    expect(on.wrapper.find('[data-test="no-sources"]').exists()).toBe(true);
  });

  // Namesakes are told apart by the organization ID shown under each name.
  it("shows every listed organization with its ID, namesakes included", () => {
    const { wrapper } = mountForm({
      foreign: true,
      sources: [
        { organization: ACME, name: "Acme" },
        { organization: ACME_TOO, name: "Acme" },
      ],
    });
    const rows = wrapper.findAll('[data-test="source-row"]');
    expect(rows.map((r) => r.get('[data-test="source-id"]').text())).toEqual([
      ACME,
      ACME_TOO,
    ]);
  });

  // Search narrows what is shown and never changes what is admitted. Bug
  // prevented: a search with no match clearing the admitted set.
  it("filters by name or ID without changing the list", async () => {
    const { wrapper, sources } = mountForm({
      foreign: true,
      sources: [
        { organization: ACME, name: "Acme" },
        { organization: OTHER, name: "Globex" },
      ],
    });
    const search = wrapper.get('[data-test="source-search"] input');

    await search.setValue("glob");
    expect(wrapper.findAll('[data-test="source-row"]')).toHaveLength(1);
    await search.setValue(ACME.slice(-4));
    expect(
      wrapper.get('[data-test="source-row"] [data-test="source-id"]').text(),
    ).toBe(ACME);
    await search.setValue("nothing like this");
    expect(wrapper.findAll('[data-test="source-row"]')).toHaveLength(0);
    expect(wrapper.find('[data-test="no-match"]').exists()).toBe(true);
    expect(sources.value).toHaveLength(2);
  });

  // An organization is added by its exact ID with a local name; anything
  // else is refused before it reaches the list.
  it("adds an organization by exact ID and refuses a malformed or repeated one", async () => {
    const { wrapper, sources } = mountForm({
      foreign: true,
      sources: [{ organization: ACME, name: "Acme" }],
    });
    const id = wrapper.get('[data-test="new-source-id"] input');
    const name = wrapper.get('[data-test="new-source-name"] input');
    const add = wrapper.get('[data-test="add-source"]');

    await id.setValue("not an id");
    expect(add.attributes("disabled")).toBeDefined();
    expect(wrapper.text()).toContain("Not an organization ID");

    await id.setValue(ACME.toUpperCase());
    expect(add.attributes("disabled")).toBeDefined();
    expect(wrapper.text()).toContain("This organization is already listed");

    await id.setValue(OTHER);
    await name.setValue("  Globex ");
    expect(add.attributes("disabled")).toBeUndefined();
    await add.trigger("click");
    expect(sources.value).toEqual([
      { organization: ACME, name: "Acme" },
      { organization: OTHER, name: "Globex" },
    ]);
  });

  // Renaming changes only the local name; removing drops only that entry.
  it("renames and removes one listed organization", async () => {
    const { wrapper, sources } = mountForm({
      foreign: true,
      sources: [
        { organization: ACME, name: "Acme" },
        { organization: OTHER, name: "Globex" },
      ],
    });
    await wrapper.findAll(".popup-save")[0].trigger("click");
    expect(sources.value[0]).toEqual({ organization: ACME, name: "Renamed" });

    await wrapper.findAll('[data-test="remove-source"]')[1].trigger("click");
    expect(sources.value).toEqual([{ organization: ACME, name: "Renamed" }]);
  });
});
