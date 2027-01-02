// The user's received invitations: each opens at the inviting site or is
// dismissed, and the user chooses how the next ones reach them.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { InviteId } from "@structured-id/ids";

const api = vi.hoisted(() => ({
  listReceivedInvitations: vi.fn(),
  dismissReceivedInvitation: vi.fn(),
  invitationChannels: vi.fn(),
  setInvitationChannels: vi.fn(),
  browserPush: vi.fn(),
  turnOnPush: vi.fn(),
  turnOffPush: vi.fn(),
}));

vi.mock("../../index", () => ({
  ...api,
  invitationText: (i: { applicationName: string }) =>
    `Invited to ${i.applicationName}`,
}));
vi.mock("../../../index", () => ({
  refusalMessage: (_e: unknown, fallback: string) => fallback,
  formatDate: () => "Jan 5, 2027",
}));

import InvitationsPage from "./InvitationsPage.vue";

const slot = { template: "<div><slot /></div>" };
const QToggle = {
  props: ["modelValue", "disable"],
  emits: ["update:modelValue"],
  template:
    "<button :data-on='String(modelValue)' :disabled='disable' @click=\"$emit('update:modelValue', !modelValue)\" />",
};

const KEY = new Uint8Array([4]);

function invitation(n: number, openUrl: string, siteName = "Recipes") {
  return {
    id: InviteId.parse(`0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d2${n}`),
    siteName,
    applicationName: `App ${n}`,
    openUrl,
    expiresAt: new Date(),
  };
}

const FIRST = invitation(
  1,
  "https://recipes.example.com/register?invitation=a",
);
const SECOND = invitation(2, "javascript:alert(1)");

async function page() {
  const w = mount(InvitationsPage, {
    global: {
      stubs: {
        QPage: slot,
        QList: slot,
        QItem: slot,
        QItemSection: slot,
        QItemLabel: slot,
        QBanner: {
          template: "<div class='banner'><slot /><slot name='action' /></div>",
        },
        QSkeleton: true,
        QToggle,
        QBtn: {
          props: ["label"],
          emits: ["click"],
          template: "<button @click=\"$emit('click')\">{{ label }}</button>",
        },
      },
    },
  });
  await flushPromises();
  return w;
}

type Page = Awaited<ReturnType<typeof page>>;
const toggle = (w: Page, name: string) => w.get(`[data-test="${name}"]`);
const on = (w: Page, name: string) =>
  toggle(w, name).attributes("data-on") === "true";

beforeEach(() => {
  vi.resetAllMocks();
  api.listReceivedInvitations.mockResolvedValue([FIRST, SECOND]);
  api.invitationChannels.mockResolvedValue(["web_push", "email"]);
  api.setInvitationChannels.mockImplementation(async (c: string[]) => c);
  api.browserPush.mockResolvedValue({ key: KEY, on: false });
});

describe("InvitationsPage", () => {
  // The address comes from another site: only an https one is offered.
  it("lists the invitations and opens only an https address", async () => {
    const w = await page();
    const rows = w.findAll('[data-test="invitation"]');
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain("Invited to App 1");
    expect(rows[0].text()).toContain("Recipes, until Jan 5, 2027");
    expect(rows[0].get('[data-test="open"]').attributes("href")).toBe(
      FIRST.openUrl,
    );
    expect(rows[1].find('[data-test="open"]').exists()).toBe(false);
  });

  it("takes a dismissed invitation off the list", async () => {
    api.dismissReceivedInvitation
      .mockRejectedValueOnce(new Error("UNAVAILABLE"))
      .mockResolvedValue(undefined);
    const w = await page();
    const dismiss = () =>
      w.findAll("button").find((b) => b.text() === "Dismiss")!;

    await dismiss().trigger("click");
    await flushPromises();
    expect(w.findAll('[data-test="invitation"]')).toHaveLength(2);
    expect(w.get(".banner").text()).toContain("not dismissed");

    await dismiss().trigger("click");
    await flushPromises();
    expect(api.dismissReceivedInvitation).toHaveBeenLastCalledWith(FIRST.id);
    expect(w.findAll('[data-test="invitation"]')).toHaveLength(1);
    expect(w.text()).toContain("Invited to App 2");
  });

  // An outage is not an empty list.
  it("says the list could not be read", async () => {
    api.listReceivedInvitations.mockRejectedValue(new Error("UNAVAILABLE"));
    const w = await page();
    expect(w.find('[data-test="no-invitations"]').exists()).toBe(false);
    expect(w.get(".banner").text()).toContain("cannot be loaded");
  });

  // One channel changed leaves the others as they are, those this page does
  // not show included; a refused change shows the choice still in force.
  it("changes one channel and keeps the others", async () => {
    api.invitationChannels.mockResolvedValue(["app_push", "email"]);
    const w = await page();
    expect(on(w, "web_push")).toBe(false);

    await toggle(w, "web_push").trigger("click");
    await flushPromises();
    expect(api.setInvitationChannels).toHaveBeenLastCalledWith([
      "app_push",
      "email",
      "web_push",
    ]);
    expect(on(w, "web_push")).toBe(true);

    api.setInvitationChannels.mockRejectedValue(new Error("UNAVAILABLE"));
    await toggle(w, "email").trigger("click");
    await flushPromises();
    expect(on(w, "email")).toBe(true);
    expect(w.get(".banner").text()).toContain("not saved");
  });

  it("turns notifications in this browser on and off", async () => {
    api.turnOnPush.mockResolvedValue(true);
    const w = await page();
    await toggle(w, "push").trigger("click");
    await flushPromises();
    expect(api.turnOnPush).toHaveBeenCalledWith(KEY);
    expect(on(w, "push")).toBe(true);

    await toggle(w, "push").trigger("click");
    await flushPromises();
    expect(api.turnOffPush).toHaveBeenCalledTimes(1);
    expect(on(w, "push")).toBe(false);
  });

  it("stays off when the browser does not permit notifications", async () => {
    api.turnOnPush.mockResolvedValue(false);
    const w = await page();
    await toggle(w, "push").trigger("click");
    await flushPromises();
    expect(on(w, "push")).toBe(false);
    expect(w.get(".banner").text()).toContain("does not permit");
  });

  it("offers no push where none can be had", async () => {
    api.browserPush.mockResolvedValue({ key: new Uint8Array(), on: false });
    const w = await page();
    expect(toggle(w, "push").attributes("disabled")).toBeDefined();
    expect(w.text()).toContain("Not available in this browser");
  });
});
