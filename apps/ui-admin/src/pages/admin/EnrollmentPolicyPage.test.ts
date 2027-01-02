import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import type { ComponentPublicInstance } from "vue";

// The page's only boundary is the enrollment client.
const mocks = vi.hoisted(() => ({
  getEnrollmentPolicy: vi.fn(),
  updateEnrollmentPolicy: vi.fn(),
  listInvites: vi.fn().mockResolvedValue({
    response: { invites: [], nextPageToken: "", totalCount: 0 },
  }),
  getRegistrationStats: vi.fn().mockResolvedValue({ response: {} }),
  createInvite: vi.fn(),
  bulkCreateInvites: vi.fn(),
  listProjects: vi.fn(),
  listApplications: vi.fn(),
  copyToClipboard: vi.fn().mockResolvedValue(undefined),
  notify: vi.fn(),
}));

vi.mock("@structured-id/proto/sid/v1/projects/projects.client", () => ({
  ProjectServiceClient: class {
    listProjects = mocks.listProjects;
    listApplications = mocks.listApplications;
  },
}));

vi.mock("@structured-id/ui-core", () => ({ getAccountTransport: () => ({}) }));

vi.mock("@structured-id/proto/sid/v1/admin/enrollment.client", () => ({
  EnrollmentServiceClient: class {
    getEnrollmentPolicy = mocks.getEnrollmentPolicy;
    updateEnrollmentPolicy = mocks.updateEnrollmentPolicy;
    listInvites = mocks.listInvites;
    getRegistrationStats = mocks.getRegistrationStats;
    createInvite = mocks.createInvite;
    bulkCreateInvites = mocks.bulkCreateInvites;
  },
}));

vi.mock("quasar", () => ({
  useQuasar: () => ({ notify: mocks.notify, dialog: vi.fn() }),
  copyToClipboard: mocks.copyToClipboard,
}));

import { ApplicationId, InviteId, ProjectId } from "@structured-id/ids";
import { Application } from "@structured-id/proto/sid/v1/projects/projects";
import { Invite } from "@structured-id/proto/sid/v1/admin/enrollment";
import InviteTargetSelect from "#admin/components/InviteTargetSelect.vue";
import EnrollmentPolicyPage from "./EnrollmentPolicyPage.vue";
import { EnrollmentMode } from "#admin/stores/enrollment";
import { quasarStubs } from "#admin/test-utils/quasar-stubs";

/** The policy as the installation stores it: the invite defaults are kept in every mode. */
function stored(mode: EnrollmentMode) {
  return {
    mode,
    invite: { defaultMaxUses: 5, defaultExpiryHours: 24 },
    allowedDomains: [],
    trackSource: true,
  };
}

/** The registration mode choice: a test picks a mode by emitting it. */
const ModeChoice = {
  template: "<div />",
  props: ["modelValue", "options"],
  emits: ["update:modelValue"],
};

/** A button that, as Quasar's, drops a press while it is loading or disabled. */
const Button = {
  template:
    "<button @click=\"loading || disable || $emit('click')\">{{ label }}</button>",
  props: ["label", "loading", "disable"],
  emits: ["click"],
};

/** An answer the test gives when it chooses. */
function held<T>() {
  let give!: (response: T) => void;
  let refuse!: (error: Error) => void;
  const answer = new Promise<{ response: T }>((resolve, reject) => {
    give = (response) => resolve({ response });
    refuse = reject;
  });
  return { answer, give, refuse };
}

async function mountPage() {
  const page = mount(EnrollmentPolicyPage, {
    global: {
      plugins: [createPinia()],
      stubs: {
        ...quasarStubs,
        QBtn: Button,
        QOptionGroup: ModeChoice,
        QTabs: { template: "<div><slot /></div>" },
        QTab: { template: "<div />" },
        QSpace: { template: "<div />" },
        QBtnToggle: { template: "<div />", props: ["modelValue", "options"] },
        QAvatar: { template: "<div><slot /></div>" },
        QExpansionItem: { template: "<div><slot /></div>" },
      },
      directives: { "close-popup": () => {} },
    },
  });
  await flushPromises();
  return page;
}

type Page = Awaited<ReturnType<typeof mountPage>>;

async function press(page: Page, label: string) {
  const button = page
    .findAll("button")
    .find((candidate) => candidate.text() === label);
  expect(button, `the ${label} button`).toBeDefined();
  await button!.trigger("click");
  await flushPromises();
}

const save = (page: Page) => press(page, "Save Policy");

describe("EnrollmentPolicyPage", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    mocks.listProjects.mockResolvedValue({
      response: {
        projects: [
          {
            id: ProjectId.parse(
              "0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d02",
            ).toWire(),
            name: "Partners",
            isSystem: false,
          },
        ],
        nextPageToken: "",
      },
    });
    mocks.listApplications.mockResolvedValue({
      response: { applications: [], nextPageToken: "" },
    });
  });

  // The installation refuses a policy without its invite defaults (they are
  // kept across modes, never read as a default). The page sent them only in
  // invite-only mode, so no other mode could be saved from the console.
  it.each([
    ["open", EnrollmentMode.OPEN],
    ["admin-only", EnrollmentMode.ADMIN_ONLY],
    ["invite-only", EnrollmentMode.INVITE_ONLY],
  ])("saves a %s policy with its invite defaults", async (_name, mode) => {
    mocks.getEnrollmentPolicy.mockResolvedValue({ response: stored(mode) });
    mocks.updateEnrollmentPolicy.mockResolvedValue({ response: stored(mode) });
    const page = await mountPage();

    await save(page);

    expect(mocks.updateEnrollmentPolicy).toHaveBeenCalledTimes(1);
    const sent = mocks.updateEnrollmentPolicy.mock.calls[0][0].policy;
    expect(sent.mode).toBe(mode);
    expect(sent.invite).toEqual({ defaultMaxUses: 5, defaultExpiryHours: 24 });
  });

  // The invites and the statistics are read after the policy. Bug prevented:
  // the form, already holding the policy, dropped a press of Save until both
  // answered, and said nothing.
  it("saves while the page's other lists are still being read", async () => {
    const policy = stored(EnrollmentMode.INVITE_ONLY);
    mocks.getEnrollmentPolicy.mockResolvedValue({ response: policy });
    mocks.updateEnrollmentPolicy.mockResolvedValue({ response: policy });
    mocks.listInvites.mockReturnValueOnce(held().answer);
    mocks.getRegistrationStats.mockReturnValueOnce(held().answer);
    const page = await mountPage();

    await save(page);

    expect(mocks.updateEnrollmentPolicy).toHaveBeenCalledTimes(1);
    expect(mocks.notify).toHaveBeenCalledWith({
      type: "positive",
      message: "Enrollment policy saved",
    });
  });

  // Bug prevented: a list answering during the write freed the button, and a
  // second press sent the policy again.
  it("sends one update at a time, whatever else answers meanwhile", async () => {
    const policy = stored(EnrollmentMode.INVITE_ONLY);
    mocks.getEnrollmentPolicy.mockResolvedValue({ response: policy });
    const invites = held();
    const stats = held();
    mocks.listInvites.mockReturnValueOnce(invites.answer);
    mocks.getRegistrationStats.mockReturnValueOnce(stats.answer);
    const first = held();
    mocks.updateEnrollmentPolicy.mockReturnValueOnce(first.answer);
    const page = await mountPage();

    await save(page);
    expect(mocks.updateEnrollmentPolicy).toHaveBeenCalledTimes(1);
    invites.give({ invites: [], nextPageToken: "", totalCount: 0 });
    stats.give({});
    await flushPromises();
    await save(page);
    expect(mocks.updateEnrollmentPolicy).toHaveBeenCalledTimes(1);

    // A refused write says so, claims nothing and can be tried again.
    first.refuse(new Error("unavailable"));
    await flushPromises();
    expect(page.text()).toContain("unavailable");
    expect(mocks.notify).not.toHaveBeenCalled();
    mocks.updateEnrollmentPolicy.mockResolvedValueOnce({ response: policy });
    await save(page);
    expect(mocks.updateEnrollmentPolicy).toHaveBeenCalledTimes(2);
    expect(mocks.notify).toHaveBeenCalledTimes(1);
  });

  // The invite's link is the installation's answer: the page it opens may be
  // on another host than the console, an application's own included.
  // Bug prevented: the link built from the console's own address, which
  // serves no registration page.
  it("copies the link the installation issued, for the application chosen", async () => {
    mocks.getEnrollmentPolicy.mockResolvedValue({
      response: stored(EnrollmentMode.INVITE_ONLY),
    });
    const notes = Application.create({
      id: ApplicationId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d01").toWire(),
      name: "Notes",
      pages: {
        frontendUrl: "https://app.example.net",
        invitationPath: "/join",
      },
    });
    mocks.listApplications.mockResolvedValue({
      response: {
        applications: [notes, Application.create({ name: "No pages" })],
        nextPageToken: "",
      },
    });
    const link = "https://app.example.net/join?invite=ABCD1234";
    mocks.createInvite.mockResolvedValue({
      response: Invite.create({
        id: InviteId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d9e").toWire(),
        code: "ABCD1234",
        link,
      }),
    });
    mocks.bulkCreateInvites.mockResolvedValue({ response: { invites: [] } });
    const page = await mountPage();

    // Only an application with an invite page can be chosen, one of any
    // project, for a single invite and for many.
    const target = page
      .findComponent(InviteTargetSelect)
      .findComponent(quasarStubs.QSelect) as VueWrapper<
      ComponentPublicInstance<Record<string, unknown>>
    >;
    expect(target.props("options")).toEqual([
      { id: notes.id, label: "Notes (Partners)" },
    ]);
    target.vm.$emit("update:modelValue", notes.id);
    await press(page, "Generate");
    expect(mocks.bulkCreateInvites.mock.calls[0][0].applicationId).toEqual(
      notes.id,
    );
    await press(page, "Create");
    expect(mocks.createInvite.mock.calls[0][0].applicationId).toEqual(notes.id);

    await page.find('[data-test="copy-link"]').trigger("click");
    expect(mocks.copyToClipboard).toHaveBeenCalledWith(link);
  });

  /** The field `testId` names given `value`, as the administrator types it. */
  async function enter(page: Page, testId: string, value: string) {
    (page.findComponent(`[data-test="${testId}"]`) as VueWrapper).vm.$emit(
      "update:modelValue",
      value,
    );
    await flushPromises();
  }

  // The administrator says in which scope a name is looked up, and the
  // request names that one and no other. Bug prevented: a name of this site
  // sent to the federation, or the reverse.
  it.each([
    ["email", "guest@sid.example.com"],
    ["localUsername", "alice"],
    ["federatedUsername", "alice#acme.sid.example.com"],
  ])("delivers an invite by %s, with its labels", async (kind, address) => {
    mocks.getEnrollmentPolicy.mockResolvedValue({
      response: stored(EnrollmentMode.OPEN),
    });
    mocks.createInvite.mockResolvedValue({
      response: Invite.create({ code: "ABCD1234" }),
    });
    const page = await mountPage();
    await enter(page, "invite-destination", kind);
    await enter(page, "invite-address", ` ${address} `);
    await enter(page, "invite-inviter-name", "Olena");
    await enter(page, "invite-destination-name", "Harvest dinner");
    await press(page, "Create");

    const sent = mocks.createInvite.mock.calls[0][0];
    expect(sent.destination).toEqual({
      to: { oneofKind: kind, [kind]: address },
    });
    expect(sent.display).toEqual({
      inviterName: "Olena",
      destinationName: "Harvest dinner",
    });
    // Whether anyone holds the address is never claimed.
    expect(mocks.notify).toHaveBeenLastCalledWith({
      type: "positive",
      message: "Invite created and accepted for delivery",
    });
  });

  // Without an address there is nobody to deliver to, and one label alone is
  // refused by the installation: neither is sent. An address typed for one
  // kind is not kept for another.
  it("does not send an incomplete delivery", async () => {
    mocks.getEnrollmentPolicy.mockResolvedValue({
      response: stored(EnrollmentMode.OPEN),
    });
    mocks.createInvite.mockResolvedValue({ response: Invite.create({}) });
    const page = await mountPage();
    await enter(page, "invite-destination", "email");
    await press(page, "Create");
    await enter(page, "invite-address", "guest@sid.example.com");
    await enter(page, "invite-destination", "localUsername");
    await press(page, "Create");
    await enter(page, "invite-destination", "nobody");
    await enter(page, "invite-inviter-name", "Olena");
    await press(page, "Create");
    expect(mocks.createInvite).not.toHaveBeenCalled();

    await enter(page, "invite-inviter-name", "");
    await press(page, "Create");
    const sent = mocks.createInvite.mock.calls[0][0];
    expect(sent.destination).toBeUndefined();
    expect(sent.display).toBeUndefined();
  });

  // Bug prevented: a list that could not be read looking like "no
  // application has an invite page", and the invite silently made for the
  // installation's own page.
  it("says when the applications could not be read, and reads them again", async () => {
    mocks.getEnrollmentPolicy.mockResolvedValue({
      response: stored(EnrollmentMode.INVITE_ONLY),
    });
    mocks.listProjects.mockRejectedValueOnce(new Error("unavailable"));
    const page = await mountPage();
    const unread = page.find('[data-test="targets-unread"]');
    expect(unread.text()).toContain("installation's own page");

    await unread.find("button").trigger("click");
    await flushPromises();
    expect(page.find('[data-test="targets-unread"]').exists()).toBe(false);
  });

  // An invite whose page was withdrawn has no link; its code still works.
  it("offers no link for an invite that has none", async () => {
    mocks.getEnrollmentPolicy.mockResolvedValue({
      response: stored(EnrollmentMode.INVITE_ONLY),
    });
    mocks.listInvites.mockResolvedValueOnce({
      response: {
        invites: [
          Invite.create({
            id: InviteId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d9e").toWire(),
            code: "ABCD1234",
          }),
        ],
        nextPageToken: "",
        totalCount: 1,
      },
    });
    const page = await mountPage();
    expect(page.text()).toContain("ABCD1234");
    expect(page.find('[data-test="copy-link"]').exists()).toBe(false);
  });

  // An update replaces the whole policy. While the stored policy was never
  // read the form holds only its own initial values (open, one use, no
  // expiry): saving them would open registration and overwrite the real
  // invite terms. Nothing is sent until a read succeeds; then a mode change
  // keeps the stored terms.
  it("sends nothing until the stored policy is read", async () => {
    mocks.getEnrollmentPolicy.mockRejectedValueOnce(new Error("unavailable"));
    const page = await mountPage();
    expect(page.find('[data-test="policy-unread"]').text()).toContain(
      "unavailable",
    );

    await save(page);
    expect(mocks.updateEnrollmentPolicy).not.toHaveBeenCalled();

    mocks.getEnrollmentPolicy.mockResolvedValue({
      response: stored(EnrollmentMode.INVITE_ONLY),
    });
    mocks.updateEnrollmentPolicy.mockResolvedValue({
      response: stored(EnrollmentMode.ADMIN_ONLY),
    });
    await press(page, "Retry");
    expect(page.find('[data-test="policy-unread"]').exists()).toBe(false);

    page
      .findComponent(ModeChoice)
      .vm.$emit("update:modelValue", EnrollmentMode.ADMIN_ONLY);
    await flushPromises();
    await save(page);

    expect(mocks.updateEnrollmentPolicy).toHaveBeenCalledTimes(1);
    const sent = mocks.updateEnrollmentPolicy.mock.calls[0][0].policy;
    expect(sent.mode).toBe(EnrollmentMode.ADMIN_ONLY);
    expect(sent.invite).toEqual({ defaultMaxUses: 5, defaultExpiryHours: 24 });
  });
});
