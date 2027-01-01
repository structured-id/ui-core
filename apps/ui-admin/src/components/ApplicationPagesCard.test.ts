import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import type { ComponentPublicInstance } from "vue";
import { ApplicationId } from "@structured-id/ids";
import {
  Application,
  ApplicationPages,
} from "@structured-id/proto/sid/v1/projects/projects";

const updateApplication = vi.hoisted(() => vi.fn());
vi.mock("@structured-id/proto/sid/v1/projects/projects.client", () => ({
  ProjectServiceClient: class {
    updateApplication = updateApplication;
  },
}));
vi.mock("@structured-id/ui-core", () => ({ getAccountTransport: () => ({}) }));
vi.mock("quasar", () => ({ useQuasar: () => ({ notify: vi.fn() }) }));

import ApplicationPagesCard from "./ApplicationPagesCard.vue";
import { quasarStubs } from "#admin/test-utils/quasar-stubs";

const field = (name: string) => ({
  name,
  props: ["modelValue", "label", "hint", "rules"],
  emits: ["update:modelValue"],
  template: "<div />",
});
const stubs = {
  ...quasarStubs,
  QForm: {
    name: "QForm",
    emits: ["submit"],
    template: "<form><slot /></form>",
  },
  QInput: field("QInput"),
  QToggle: field("QToggle"),
  QBtn: {
    props: ["label", "disable", "loading"],
    template: "<button :disabled='disable'>{{ label }}</button>",
  },
};

const FRONTEND = "https://app.example.net/notes";

function mountCard(pages?: Partial<ApplicationPages>) {
  const application = Application.create({
    id: ApplicationId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d01").toWire(),
    name: "Notes",
    pages: pages && ApplicationPages.create(pages),
  });
  return mount(ApplicationPagesCard, {
    props: { application },
    global: { stubs },
  });
}
type Card = ReturnType<typeof mountCard>;
type Field = VueWrapper<ComponentPublicInstance<Record<string, unknown>>>;

const input = (w: Card, id: string) =>
  w.findComponent(`[data-test="${id}"]`) as Field;
async function enter(w: Card, id: string, value: unknown) {
  input(w, id).vm.$emit("update:modelValue", value);
  await flushPromises();
}
const disabled = (w: Card) =>
  w.find('[data-test="save-pages"]').attributes("disabled") !== undefined;

/** What the card sends when saved. */
async function saved(w: Card) {
  updateApplication.mockResolvedValue({ response: w.props("application") });
  w.findComponent({ name: "QForm" }).vm.$emit("submit");
  await flushPromises();
  return updateApplication.mock.lastCall![0];
}

describe("ApplicationPagesCard", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  // What is tested: a frontend that mounts the standard account pages is
  // registered without typing their paths, and each full address is shown
  // with the frontend's own prefix.
  it("registers the standard pages of a frontend", async () => {
    const w = mountCard();
    await enter(w, "frontend-url", FRONTEND);
    await w.find('[data-test="standard-pages"]').trigger("click");
    expect(input(w, "passwordResetPath").props("hint")).toBe(
      `${FRONTEND}/account/reset/new`,
    );

    expect(await saved(w)).toMatchObject({
      pages: {
        frontendUrl: FRONTEND,
        signInPath: "/account/login",
        registrationPath: "/account/register",
        passwordResetPath: "/account/reset/new",
        invitationPath: "/account/register",
        magicLinkPath: "/account/verify",
        returnPath: "",
      },
      endPreviousPages: false,
    });
  });

  // What is tested: an action without a page says what happens to each kind
  // of request, and paths are not accepted without the frontend they belong
  // to. Bug prevented: a link on the installation's page promised to an
  // integration whose own request is refused and mails nothing.
  it("says what happens to an action without a page", async () => {
    const w = mountCard({ frontendUrl: FRONTEND, signInPath: "/sign-in" });
    expect(input(w, "signInPath").props("hint")).toBe(`${FRONTEND}/sign-in`);
    for (const link of ["passwordResetPath", "magicLinkPath"]) {
      const hint = input(w, link).props("hint");
      expect(hint).toContain("its own requests are refused");
      expect(hint).toContain("sign-in page still mails a link");
    }

    await enter(w, "frontend-url", "");
    const [rule] = input(w, "frontend-url").props("rules") as ((
      v: string,
    ) => unknown)[];
    expect(rule!("")).not.toBe(true);
  });

  // What is tested: removing every page is sent as empty pages.
  // Bug prevented: absent pages sent, which change nothing.
  it("removes all pages", async () => {
    const w = mountCard({ frontendUrl: FRONTEND, signInPath: "/sign-in" });
    expect(disabled(w)).toBe(true);
    await w.find('[data-test="remove-pages"]').trigger("click");
    expect(disabled(w)).toBe(false);
    expect((await saved(w)).pages).toEqual(ApplicationPages.create());
  });

  // What is tested: withdrawing the former addresses is a change of its own
  // and leaves the registered pages as they are.
  it("ends the former addresses without changing the pages", async () => {
    const w = mountCard({ frontendUrl: FRONTEND, signInPath: "/sign-in" });
    await enter(w, "end-previous", true);
    const sent = await saved(w);
    expect(sent.endPreviousPages).toBe(true);
    expect(sent.pages).toBeUndefined();
  });

  // What is tested: another section's save answers the same pages, and what
  // is being entered here stays.
  it("keeps the entries across another section's save", async () => {
    const pages = { frontendUrl: FRONTEND, signInPath: "/sign-in" };
    const w = mountCard(pages);
    await enter(w, "signInPath", "/login");
    await w.setProps({
      application: {
        ...w.props("application"),
        name: "Renamed",
        pages: ApplicationPages.create(pages),
      },
    });
    expect(input(w, "signInPath").props("modelValue")).toBe("/login");
  });
});
