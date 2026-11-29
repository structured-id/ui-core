import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const ORGANIZATION = "0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d9e";

/** The 16 bytes of a UUID text, as an answer carries an identifier. */
function bytes(uuid: string): Uint8Array {
  const hex = uuid.replaceAll("-", "");
  return Uint8Array.from({ length: 16 }, (_, i) =>
    Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16),
  );
}

function summary(siteName: string) {
  return {
    siteName,
    version: "1.2.3",
    primaryDomain: "id.sid.example.com",
    adminContact: "",
    edition: "CE",
    organizationId: { value: bytes(ORGANIZATION) },
    stats: {
      totalUsers: 1234n,
      activeSessions: 5n,
      applicationsCount: 3n,
      externalUsers: 2n,
    },
  };
}

const siteMocks = vi.hoisted(() => ({
  getSiteInfo: vi.fn(),
  updateSiteName: vi.fn(),
}));
const quasarMocks = vi.hoisted(() => ({
  copyToClipboard: vi.fn().mockResolvedValue(undefined),
  notify: vi.fn(),
}));

vi.mock("@structured-id/ui-core", () => ({
  getAccountTransport: () => ({}),
}));

vi.mock("@structured-id/proto/sid/v1/admin/organizations.client", () => ({
  SiteServiceClient: class {
    getSiteInfo = siteMocks.getSiteInfo;
    updateSiteName = siteMocks.updateSiteName;
  },
}));

vi.mock("quasar", () => ({
  copyToClipboard: quasarMocks.copyToClipboard,
  useQuasar: () => ({ notify: quasarMocks.notify }),
}));

import SiteSummary from "./SiteSummary.vue";
import { quasarStubs } from "#admin/test-utils/quasar-stubs";

function mountSummary(organizationKind?: string) {
  return mount(SiteSummary, {
    props: { organizationKind },
    global: {
      plugins: [createPinia()],
      stubs: {
        ...quasarStubs,
        // An input the test types into.
        QInput: {
          template:
            '<input class="q-input" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
          props: ["modelValue"],
          emits: ["update:modelValue"],
        },
        QSkeleton: { template: '<span class="q-skeleton" />' },
        QSpace: { template: "<span />" },
      },
    },
  });
}

describe("SiteSummary", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    siteMocks.getSiteInfo.mockResolvedValue({ response: summary("") });
  });

  // The section shows what the installation answers: its organization's
  // identifier as text and its domain, the software's edition and version,
  // the counts, and "Not set" for a name and a contact it does not have.
  it("shows the installation's summary", async () => {
    const wrapper = mountSummary("Community");
    await flushPromises();

    expect(wrapper.get('[data-test="organization-id"]').text()).toBe(
      ORGANIZATION,
    );
    expect(wrapper.get('[data-test="organization-domain"]').text()).toBe(
      "id.sid.example.com",
    );
    expect(wrapper.get('[data-test="site-edition"]').text()).toBe("CE");
    expect(wrapper.get('[data-test="site-name"]').text()).toBe("Not set");
    expect(wrapper.get('[data-test="site-admin-contact"]').text()).toBe(
      "Not set",
    );
    expect(wrapper.text()).toContain("1.2.3");
    expect(wrapper.text()).toContain("1,234");
  });

  // The organization's kind comes from the composition and is shown apart
  // from the edition; a composition that names none shows none, whatever
  // the edition says.
  it("shows the organization's kind only when the composition names it", async () => {
    const named = mountSummary("Community");
    await flushPromises();
    expect(named.get('[data-test="organization-kind"]').text()).toBe(
      "Community",
    );
    expect(named.get('[data-test="site-edition"]').text()).toBe("CE");

    const unnamed = mountSummary();
    await flushPromises();
    expect(unnamed.find('[data-test="organization-kind"]').exists()).toBe(
      false,
    );
    expect(unnamed.get('[data-test="site-edition"]').text()).toBe("CE");
  });

  // Until the summary arrives its values are skeletons in their places, not
  // empty values that look like answers.
  it("shows skeletons until the summary is read", async () => {
    siteMocks.getSiteInfo.mockReturnValue(new Promise(() => {}));
    const wrapper = mountSummary("Community");
    await flushPromises();
    expect(wrapper.find('[data-test="organization-id"]').exists()).toBe(false);
    expect(wrapper.findAll(".q-skeleton").length).toBeGreaterThan(0);
  });

  // A saved name is shown as the installation answers it when read again,
  // not as it was typed.
  it("shows a saved name as it is read again", async () => {
    siteMocks.updateSiteName.mockResolvedValue({
      response: summary("Typed name"),
    });
    const wrapper = mountSummary("Community");
    await flushPromises();
    siteMocks.getSiteInfo.mockResolvedValue({
      response: summary("Example site"),
    });

    await wrapper.get('[data-test="edit-site-name"]').trigger("click");
    await wrapper
      .get('[data-test="site-name-input"]')
      .setValue(" Example site ");
    await wrapper.get('[data-test="save-site-name"]').trigger("click");
    await flushPromises();

    expect(siteMocks.updateSiteName).toHaveBeenCalledWith({
      siteName: " Example site ",
    });
    expect(siteMocks.getSiteInfo).toHaveBeenCalledTimes(2);
    expect(wrapper.get('[data-test="site-name"]').text()).toBe("Example site");
  });

  // A refused rename keeps the name shown and tells why.
  it("keeps the name when the rename is refused", async () => {
    siteMocks.updateSiteName.mockRejectedValue(new Error("not a label"));
    const wrapper = mountSummary("Community");
    await flushPromises();

    await wrapper.get('[data-test="edit-site-name"]').trigger("click");
    await wrapper.get('[data-test="save-site-name"]').trigger("click");
    await flushPromises();

    expect(siteMocks.getSiteInfo).toHaveBeenCalledOnce();
    expect(wrapper.get('[data-test="site-name"]').text()).toBe("Not set");
    expect(wrapper.text()).toContain("not a label");
  });

  // The identifier is copied as the text shown.
  it("copies the organization identifier", async () => {
    const wrapper = mountSummary("Community");
    await flushPromises();
    await wrapper.get('[data-test="copy-organization-id"]').trigger("click");
    await flushPromises();
    expect(quasarMocks.copyToClipboard).toHaveBeenCalledWith(ORGANIZATION);
  });
});
