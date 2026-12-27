import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter } from "vue-router";
import {
  composeConsole,
  ConsoleLayout,
  type ConsoleSection,
} from "#admin/composition";
import { quasarStubs } from "#admin/test-utils/quasar-stubs";

const page = { template: "<p>page</p>" };

/** A console of its own: two headings, one section with a detail page. */
const sections: ConsoleSection[] = [
  {
    group: "Catalog",
    icon: "sym_o_dns",
    label: "Sites",
    pages: [
      { path: "", component: page },
      { path: "sites/:id", component: page },
    ],
  },
  {
    group: "Security",
    icon: "sym_o_key",
    label: "Keys",
    pages: [{ path: "keys", component: page }],
  },
  {
    group: "Catalog",
    icon: "sym_o_domain",
    label: "Owners",
    pages: [{ path: "owners", component: page }],
  },
];

const pass = { template: "<div><slot /></div>" };

async function mountConsole(props: Record<string, unknown> = {}) {
  const { pages, nav } = composeConsole(sections);
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      // The layout itself is mounted below; its outlet shows this record.
      { path: "/", component: page, meta: { nav }, children: pages },
    ],
  });
  await router.push("/sites/one");
  const signOut = vi.fn();
  const wrapper = mount(ConsoleLayout, {
    props: { title: "Own console", onSignOut: signOut, ...props },
    slots: { toolbar: "<b>closed network</b>" },
    global: {
      plugins: [router],
      directives: { ripple: {} },
      stubs: {
        ...quasarStubs,
        QLayout: pass,
        QHeader: pass,
        QToolbar: pass,
        QToolbarTitle: pass,
        QSpace: true,
        QMenu: pass,
        QDrawer: pass,
        QPageContainer: pass,
        QBtn: pass,
        QItem: {
          props: ["to", "href"],
          template: '<a :data-to="to" :href="href"><slot /></a>',
        },
      },
    },
  });
  return { wrapper, signOut };
}

describe("composeConsole", () => {
  // Routes and menu come from the same selection: a section left out is in
  // neither, and each heading lists its own entries once.
  it("builds the routes and the menu of the sections selected", () => {
    const all = composeConsole(sections);
    expect(all.pages.map((p) => p.path)).toEqual([
      "",
      "sites/:id",
      "keys",
      "owners",
    ]);
    expect(
      all.nav.map((g) => [g.label, g.links.map((l) => `${l.label} ${l.to}`)]),
    ).toEqual([
      ["Catalog", ["Sites /", "Owners /owners"]],
      ["Security", ["Keys /keys"]],
    ]);

    const without = composeConsole(sections.slice(0, 1));
    expect(without.pages.map((p) => p.path)).toEqual(["", "sites/:id"]);
    expect(without.nav).toHaveLength(1);
  });
});

describe("ConsoleLayout", () => {
  // The menu is the one the console's route was built with, shown on a
  // detail page too, beside the application's own toolbar content.
  it("shows the console's title, menu and toolbar", async () => {
    const { wrapper } = await mountConsole();
    expect(wrapper.text()).toContain("Own console");
    expect(wrapper.text()).toContain("closed network");
    expect(
      wrapper
        .findAll('[data-test="console-nav"]')
        .map((a) => a.attributes("data-to")),
    ).toEqual(["/", "/owners", "/keys"]);
  });

  // The layout ends no session itself. Bug prevented: signing out of one
  // console ending the session of the installation whose layout it shares.
  it("leaves signing out to the application", async () => {
    const { wrapper, signOut } = await mountConsole();
    await wrapper.get('[data-test="console-sign-out"]').trigger("click");
    expect(signOut).toHaveBeenCalledOnce();
  });

  // The user and the account pages are the application's; without account
  // pages no entry leads anywhere.
  it("shows the user and account pages the application names", async () => {
    const { wrapper } = await mountConsole();
    expect(wrapper.text()).toContain("Administrator");
    expect(wrapper.find('[data-test="console-account"]').exists()).toBe(false);

    await wrapper.setProps({
      userName: "Alice",
      userEmail: "alice@example.com",
      accountUrl: "https://sid.example.com/account",
    });
    expect(wrapper.text()).toContain("Alice");
    expect(wrapper.text()).toContain("alice@example.com");
    expect(
      wrapper.get('[data-test="console-account"]').attributes("href"),
    ).toBe("https://sid.example.com/account");
  });
});
