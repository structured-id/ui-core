import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const mocks = vi.hoisted(() => ({
  listApplications: vi.fn().mockResolvedValue({
    response: { applications: [] },
  }),
  getApplication: vi.fn(),
  updateClientRole: vi.fn(),
}));

vi.mock("@structured-id/ui-core", () => ({
  getAccountTransport: () => ({}),
}));

vi.mock("@structured-id/proto/sid/v1/projects/projects.client", () => ({
  ProjectServiceClient: class {
    listApplications = mocks.listApplications;
    getApplication = mocks.getApplication;
    updateClientRole = mocks.updateClientRole;
  },
}));

vi.mock("quasar", () => ({
  useQuasar: () => ({ notify: vi.fn() }),
  copyToClipboard: vi.fn(),
}));

import { createRouter, createMemoryHistory } from "vue-router";
import { ApplicationId } from "@structured-id/ids";
import ApplicationDetailPage from "./ApplicationDetailPage.vue";
import { useApplicationsStore } from "#admin/stores/applications";
import { quasarStubs } from "#admin/test-utils/quasar-stubs";

async function mountAt(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: "/admin/applications",
        name: "admin-applications",
        component: { template: "<div />" },
      },
      {
        path: "/admin/applications/:id",
        name: "admin-application-detail",
        component: ApplicationDetailPage,
      },
    ],
  });
  await router.push(path);
  await router.isReady();
  // One store for the page and for the test's own calls.
  const pinia = createPinia();
  setActivePinia(pinia);
  return mount(ApplicationDetailPage, {
    global: {
      plugins: [pinia, router],
      stubs: {
        ...quasarStubs,
        RouterLink: { template: "<a><slot /></a>" },
        ClientAccessPanel: { template: "<div />" },
        ClientClaimMappingsPanel: { template: "<div />" },
        // A scope's box says whether it is ticked and ticks it on change.
        QCheckbox: {
          props: ["modelValue", "val", "label"],
          emits: ["update:modelValue"],
          template:
            "<input type='checkbox' :data-scope='val' :data-on='String(modelValue.includes(val))' @change=\"$emit('update:modelValue', [...modelValue, val])\" />",
        },
      },
      directives: { "close-popup": () => {} },
    },
  });
}

describe("ApplicationDetailPage", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  // Regression: an address whose last part is no application identifier
  // threw out of the page's mount, leaving an empty page and an error in
  // the log.
  // What is tested: the page says the address names no application and
  // asks the server for none.
  it("says an address that names no application", async () => {
    const wrapper = await mountAt("/admin/applications/not-an-identifier");
    await flushPromises();
    expect(wrapper.text()).toContain("This address names no application.");
    expect(mocks.getApplication).not.toHaveBeenCalled();
  });

  // What is tested: a section's unsaved entries survive the save of another
  // section. An administrator ticks a scope and, before saving it, saves
  // the claim mappings: the answer carries the same stored scopes, and the
  // ticked scope stays ticked. Once the stored scopes themselves change,
  // the section follows them.
  // Bug prevented: every answered save refilling all the page's forms from
  // the stored client, silently discarding what was being entered in the
  // other sections.
  it("keeps a section's entries across another section's save", async () => {
    const id = "0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d01";
    const app = (over: Record<string, unknown> = {}) => ({
      id: ApplicationId.parse(id).toWire(),
      name: "Notes",
      client: {
        clientId: "sid_notes",
        name: "Notes",
        active: true,
        redirectUris: ["https://app.sid.example.com/callback"],
        grantTypes: ["authorization_code"],
        allowedScopes: ["openid"],
        responseTypes: ["code"],
        contacts: [],
        claimMappings: [],
        ...over,
      },
    });
    mocks.getApplication.mockResolvedValue({ response: app() });
    const wrapper = await mountAt(`/admin/applications/${id}`);
    await flushPromises();
    // The scope offered on the scopes section alone.
    const scope = () => wrapper.get('[data-scope="offline_access"]');
    expect(scope().attributes("data-on")).toBe("false");
    await scope().trigger("change");
    expect(scope().attributes("data-on")).toBe("true");

    // The claim mappings are saved: the same client, the same scopes.
    mocks.updateClientRole.mockResolvedValue({
      response: app({
        claimMappings: [{ source: "literal(acme-corp)", target: "org_name" }],
      }),
    });
    await useApplicationsStore().updateClientRole({
      clientId: "sid_notes",
      redirectUris: [],
      allowedScopes: [],
      grantTypes: [],
    });
    await flushPromises();
    expect(scope().attributes("data-on")).toBe("true");

    // The stored scopes change: the section shows them.
    mocks.updateClientRole.mockResolvedValue({
      response: app({ allowedScopes: ["openid", "profile"] }),
    });
    await useApplicationsStore().updateClientRole({
      clientId: "sid_notes",
      redirectUris: [],
      allowedScopes: ["openid", "profile"],
      grantTypes: [],
    });
    await flushPromises();
    expect(scope().attributes("data-on")).toBe("false");
  });
});
