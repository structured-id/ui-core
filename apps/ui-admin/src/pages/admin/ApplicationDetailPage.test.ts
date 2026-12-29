import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const mocks = vi.hoisted(() => ({
  listApplications: vi.fn().mockResolvedValue({
    response: { applications: [] },
  }),
  getApplication: vi.fn(),
  updateClientRole: vi.fn(),
  updateApplication: vi.fn(),
}));

vi.mock("@structured-id/ui-core", () => ({
  getAccountTransport: () => ({}),
}));

vi.mock("@structured-id/proto/sid/v1/projects/projects.client", () => ({
  ProjectServiceClient: class {
    listApplications = mocks.listApplications;
    getApplication = mocks.getApplication;
    updateClientRole = mocks.updateClientRole;
    updateApplication = mocks.updateApplication;
  },
}));

vi.mock("quasar", () => ({
  useQuasar: () => ({ notify: vi.fn() }),
  copyToClipboard: vi.fn(),
}));

import { createRouter, createMemoryHistory } from "vue-router";
import { ApplicationId } from "@structured-id/ids";
import { ApplicationType } from "@structured-id/proto/sid/v1/projects/projects";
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

  describe("who operates the application", () => {
    const id = "01a23f46-a678-74db-ae88-a2943bdba611";

    async function mountWith(over: Record<string, unknown> = {}) {
      const stored = {
        id: ApplicationId.parse(id).toWire(),
        name: "Notes",
        operatedByOrganization: false,
        ...over,
      };
      mocks.getApplication.mockResolvedValue({ response: stored });
      mocks.updateApplication.mockImplementation(async ({ id: _, ...req }) => ({
        response: { ...stored, ...req },
      }));
      const wrapper = await mountAt(`/admin/applications/${id}`);
      await flushPromises();
      return wrapper;
    }

    const toggle = (wrapper: Awaited<ReturnType<typeof mountAt>>) =>
      wrapper
        .findAllComponents(quasarStubs.QToggle)
        .find((t) => t.attributes("data-test") === "operated")!;

    const save = (wrapper: Awaited<ReturnType<typeof mountAt>>) =>
      wrapper
        .findAll("button")
        .find((button) => button.text() === "Save Changes")!;

    // What is tested: a declaration and its withdrawal are sent alone, and
    // the page shows what the server stored.
    // Bug prevented: saving one General field repeating the other's older
    // value over a change made meanwhile, or a withdrawal (false) left out
    // as if nothing changed.
    it.each([
      [false, true],
      [true, false],
    ])("saves a change from %s to %s alone", async (from, to) => {
      const wrapper = await mountWith({ operatedByOrganization: from });
      expect(toggle(wrapper).props("modelValue")).toBe(from);
      await toggle(wrapper).vm.$emit("update:modelValue", to);
      await save(wrapper).trigger("click");
      await flushPromises();
      expect(mocks.updateApplication).toHaveBeenCalledTimes(1);
      const sent = mocks.updateApplication.mock.calls[0]![0];
      expect(sent.operatedByOrganization).toBe(to);
      expect(sent).not.toHaveProperty("name");
      expect(toggle(wrapper).props("modelValue")).toBe(to);
    });

    // What is tested: a new name leaves the declaration out of the request.
    it("saves a name without the declaration", async () => {
      const wrapper = await mountWith({ operatedByOrganization: true });
      await wrapper
        .findAllComponents(quasarStubs.QInput)[0]!
        .vm.$emit("update:modelValue", "Notebook");
      await save(wrapper).trigger("click");
      await flushPromises();
      const sent = mocks.updateApplication.mock.calls[0]![0];
      expect(sent.name).toBe("Notebook");
      expect(sent).not.toHaveProperty("operatedByOrganization");
    });
  });

  describe("back-channel logout retries", () => {
    const APP_PATH = "/admin/applications/01a23f46-a678-74db-ae88-a2943bdba611";

    function application(retries: number) {
      return {
        id: { value: new Uint8Array(16) },
        name: "Notes",
        client: {
          clientId: "sid_notes",
          type: ApplicationType.WEB,
          redirectUris: ["https://notes.sid.example.com/callback"],
          grantTypes: ["authorization_code"],
          allowedScopes: ["openid"],
          responseTypes: [],
          contacts: [],
          issuer: "https://sid.example.com",
          tokenEndpointAuthMethod: 0,
          backchannelLogoutRetries: retries,
        },
      };
    }

    async function mountWith(retries: number) {
      mocks.getApplication.mockResolvedValue({
        response: application(retries),
      });
      mocks.updateClientRole.mockImplementation(async (req) => ({
        response: application(req.backchannelLogoutRetries ?? retries),
      }));
      const wrapper = await mountAt(APP_PATH);
      await flushPromises();
      return wrapper;
    }

    const field = (wrapper: Awaited<ReturnType<typeof mountAt>>) =>
      wrapper
        .findAllComponents(quasarStubs.QInput)
        .find((input) => input.attributes("data-test") === "logout-retries")!;

    const save = (wrapper: Awaited<ReturnType<typeof mountAt>>) =>
      wrapper
        .findAll("button")
        .find((button) => button.text() === "Save Protocol")!;

    // What is tested: the Protocol section shows the budget the server stored
    // for the client, not a default.
    it("shows the stored budget", async () => {
      const wrapper = await mountWith(3);
      expect(field(wrapper).props("modelValue")).toBe(3);
    });

    // What is tested: a changed budget is sent with the protocol settings,
    // and the stored value it answers is shown.
    it("saves a changed budget", async () => {
      const wrapper = await mountWith(3);
      await field(wrapper).vm.$emit("update:modelValue", 7);
      await save(wrapper).trigger("click");
      await flushPromises();
      expect(mocks.updateClientRole).toHaveBeenCalledTimes(1);
      expect(mocks.updateClientRole.mock.calls[0]![0]).toMatchObject({
        clientId: "sid_notes",
        backchannelLogoutRetries: 7,
      });
      expect(field(wrapper).props("modelValue")).toBe(7);
    });

    // Regression guard: an unchanged budget must not be resent, or saving
    // redirect URIs would also rewrite a budget changed meanwhile elsewhere.
    it("leaves an unchanged budget out", async () => {
      const wrapper = await mountWith(3);
      await save(wrapper).trigger("click");
      await flushPromises();
      expect(mocks.updateClientRole).toHaveBeenCalledTimes(1);
      expect(
        mocks.updateClientRole.mock.calls[0]![0].backchannelLogoutRetries,
      ).toBeUndefined();
    });

    // What is tested: a budget outside 0..2147483646 or not whole is never
    // sent; the server would refuse it on its field.
    it.each([-1, 2.5, 2147483647, ""])("does not save %s", async (value) => {
      const wrapper = await mountWith(3);
      await field(wrapper).vm.$emit("update:modelValue", value);
      await save(wrapper).trigger("click");
      await flushPromises();
      expect(mocks.updateClientRole).not.toHaveBeenCalled();
    });
  });

  describe("back-channel logout endpoint", () => {
    const APP_PATH = "/admin/applications/01a23f46-a678-74db-ae88-a2943bdba611";

    type Endpoint = { uri?: string; sessionRequired: boolean };

    function application({ uri, sessionRequired }: Endpoint) {
      return {
        id: { value: new Uint8Array(16) },
        name: "Notes",
        client: {
          clientId: "sid_notes",
          type: ApplicationType.WEB,
          redirectUris: ["https://notes.sid.example.com/callback"],
          grantTypes: ["authorization_code"],
          allowedScopes: ["openid"],
          responseTypes: [],
          contacts: [],
          issuer: "https://sid.example.com",
          tokenEndpointAuthMethod: 0,
          backchannelLogoutRetries: 5,
          backchannelLogoutUri: uri,
          backchannelLogoutSessionRequired: sessionRequired,
        },
      };
    }

    async function mountWith(stored: Endpoint) {
      mocks.getApplication.mockResolvedValue({
        response: application(stored),
      });
      mocks.updateClientRole.mockImplementation(async (req) => ({
        response: application(
          req.backchannelLogout
            ? {
                uri: req.backchannelLogout.uri || undefined,
                sessionRequired: req.backchannelLogout.sessionRequired,
              }
            : stored,
        ),
      }));
      const wrapper = await mountAt(APP_PATH);
      await flushPromises();
      return wrapper;
    }

    const uriField = (wrapper: Awaited<ReturnType<typeof mountAt>>) =>
      wrapper
        .findAllComponents(quasarStubs.QInput)
        .find((input) => input.attributes("data-test") === "logout-uri")!;

    const sessionToggle = (wrapper: Awaited<ReturnType<typeof mountAt>>) =>
      wrapper
        .findAllComponents(quasarStubs.QToggle)
        .find(
          (toggle) =>
            toggle.attributes("data-test") === "logout-session-required",
        )!;

    const save = (wrapper: Awaited<ReturnType<typeof mountAt>>) =>
      wrapper
        .findAll("button")
        .find((button) => button.text() === "Save Protocol")!;

    const sent = () => mocks.updateClientRole.mock.calls[0]![0];

    // What is tested: the Protocol section shows the endpoint and session
    // flag the server stored for the client.
    it("shows the stored endpoint", async () => {
      const wrapper = await mountWith({
        uri: "https://notes.sid.example.com/logout",
        sessionRequired: true,
      });
      expect(uriField(wrapper).props("modelValue")).toBe(
        "https://notes.sid.example.com/logout",
      );
      expect(sessionToggle(wrapper).props("modelValue")).toBe(true);
    });

    // What is tested: a new endpoint is sent whole with its session flag,
    // and the stored value it answers is shown.
    // Bug prevented: a client whose logout endpoint could not be
    // registered, so its users' sign-outs never reached it.
    it("registers an endpoint", async () => {
      const wrapper = await mountWith({ sessionRequired: false });
      await uriField(wrapper).vm.$emit(
        "update:modelValue",
        "https://notes.sid.example.com/logout?tenant=a",
      );
      await sessionToggle(wrapper).vm.$emit("update:modelValue", true);
      await save(wrapper).trigger("click");
      await flushPromises();
      expect(mocks.updateClientRole).toHaveBeenCalledTimes(1);
      expect(sent()).toMatchObject({
        clientId: "sid_notes",
        backchannelLogout: {
          uri: "https://notes.sid.example.com/logout?tenant=a",
          sessionRequired: true,
        },
      });
      expect(uriField(wrapper).props("modelValue")).toBe(
        "https://notes.sid.example.com/logout?tenant=a",
      );
    });

    // What is tested: clearing the field removes the endpoint, sent as an
    // empty URI without a session flag.
    it("removes the endpoint", async () => {
      const wrapper = await mountWith({
        uri: "https://notes.sid.example.com/logout",
        sessionRequired: true,
      });
      await uriField(wrapper).vm.$emit("update:modelValue", null);
      await save(wrapper).trigger("click");
      await flushPromises();
      expect(sent().backchannelLogout).toEqual({
        uri: "",
        sessionRequired: false,
      });
      expect(uriField(wrapper).props("modelValue")).toBe("");
    });

    // Regression guard: an unchanged endpoint is not resent, or saving
    // redirect URIs would also rewrite an endpoint changed meanwhile.
    it("leaves an unchanged endpoint out", async () => {
      const wrapper = await mountWith({
        uri: "https://notes.sid.example.com/logout",
        sessionRequired: false,
      });
      await save(wrapper).trigger("click");
      await flushPromises();
      expect(mocks.updateClientRole).toHaveBeenCalledTimes(1);
      expect(sent().backchannelLogout).toBeUndefined();
    });

    // What is tested: an endpoint the server would refuse on its field is
    // never sent: plain http, a fragment, credentials, a relative path.
    it.each([
      "http://notes.sid.example.com/logout",
      "https://notes.sid.example.com/logout#top",
      "https://rp:secret@notes.sid.example.com/logout",
      "/logout",
    ])("does not save %s", async (value) => {
      const wrapper = await mountWith({ sessionRequired: false });
      await uriField(wrapper).vm.$emit("update:modelValue", value);
      await save(wrapper).trigger("click");
      await flushPromises();
      expect(mocks.updateClientRole).not.toHaveBeenCalled();
    });
  });
});
