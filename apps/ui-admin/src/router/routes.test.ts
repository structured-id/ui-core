import { describe, expect, it } from "vitest";
import {
  createMemoryHistory,
  createRouter,
  type RouteRecordRaw,
} from "vue-router";
import ceRoutes, { adminRoutes, consolePages } from "./routes";
import { consoleNav } from "#admin/navigation";

describe("adminRoutes", () => {
  // An extended console adds its pages beside the CE pages under the same
  // layout, and its menu entries after the CE entries, instead of copying
  // the CE route table.
  it("adds extension pages and menu entries to the console", () => {
    const eePage = {
      path: "ldap",
      name: "admin-ldap",
      component: () => Promise.resolve({}),
    };
    const eeNav = { to: "/ldap", icon: "sym_o_lan", label: "LDAP" };

    const [layout] = adminRoutes({ pages: [eePage], nav: [eeNav] });

    // Relative to the console's base, wherever the installation serves it.
    expect(layout.path).toBe("/");
    expect(layout.children).toEqual([...consolePages, eePage]);
    expect(layout.meta?.nav).toEqual([...consoleNav, eeNav]);
  });

  // Without an extension the console is exactly the CE console.
  it("is the CE console without an extension", () => {
    const [layout] = adminRoutes();
    expect(layout.children).toEqual(consolePages);
    expect(layout.meta?.nav).toEqual(consoleNav);
  });

  // A page shown without the console's session (signed out, unavailable,
  // no sign-in offered, not found) renders inside a layout of its own: a
  // Quasar page outside any layout renders nothing. The console's start page
  // stays the dashboard. Bug prevented: a blank screen after signing out of
  // a hosted site's console.
  it("gives every public page a layout", () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: adminRoutes(),
    });
    for (const [path, name] of [
      ["/signed-out", "signed-out"],
      ["/unavailable", "console-unavailable"],
      ["/no-sign-in", "console-no-sign-in"],
      ["/no/such/page", "not-found"],
    ]) {
      const route = router.resolve(path);
      expect(route.name, path).toBe(name);
      expect(route.matched.length, path).toBe(2);
      expect(route.matched[0].name, path).toBe("public-layout");
      expect(route.meta.public, path).toBe(true);
    }
    expect(router.resolve("/").name).toBe("admin-dashboard");
  });

  // Regression: routes and menu entries carried `/admin`, so the console
  // could be served nowhere else. None names a placement now.
  it("names no placement in any route or menu entry", () => {
    const paths = [
      ...adminRoutes().map((r) => r.path),
      ...consolePages.map((r) => r.path),
      ...consoleNav.map((n) => n.to),
    ];
    // `/admin-roles` is a page, not the prefix.
    expect(paths.filter((p) => /^\/admin(\/|$)/.test(p))).toEqual([]);
  });
});

describe("the site summary's routes", () => {
  /** The props the Settings page gets at `path` in a router over `routes`. */
  async function settingsProps(routes: RouteRecordRaw[], path: string) {
    const router = createRouter({ history: createMemoryHistory(), routes });
    await router.push(path);
    const route = router.currentRoute.value;
    expect(route.name).toBe("admin-settings");
    const record = route.matched.find((r) => r.name === "admin-settings");
    const props = record?.props.default;
    if (typeof props !== "function") throw new Error("Settings takes props");
    return props(route);
  }

  // The CE console, built as its own application builds it, says its
  // installation serves a Community organization. An extended console built
  // as it builds its router (pages and menu entries, nothing else) names no
  // kind: the shared table gives it none, whatever its edition.
  it("names the organization's kind only where the application says it", async () => {
    expect(await settingsProps(ceRoutes, "/settings")).toEqual({
      section: undefined,
      organizationKind: "Community",
      loginSections: [],
    });
    const extended = adminRoutes({
      pages: [
        {
          path: "ldap",
          name: "admin-ldap",
          component: () => Promise.resolve({}),
        },
      ],
      nav: [{ to: "/ldap", icon: "sym_o_lan", label: "LDAP" }],
    });
    expect(await settingsProps(extended, "/settings")).toEqual({
      section: undefined,
      organizationKind: undefined,
      loginSections: [],
    });
  });

  // An extended console shows the settings of its own services in the Login
  // section of the same Settings page; the CE console adds none.
  it("gives Settings the application's own login sections", async () => {
    const section = { name: "OwnLoginSetting", render: () => null };
    const extended = adminRoutes({ loginSections: [section] });
    const props = await settingsProps(extended, "/settings?tab=login");
    expect(props.section).toBe("login");
    expect(props.loginSections).toEqual([section]);
    expect((await settingsProps(ceRoutes, "/settings")).loginSections).toEqual(
      [],
    );
  });

  // The Organization entry opens the summary's section of Settings, in the
  // console's own base; Settings opens the section its address names.
  it("opens the Organization entry as a section of Settings", async () => {
    expect(await settingsProps(ceRoutes, "/organization")).toEqual({
      section: "organization",
      organizationKind: "Community",
      loginSections: [],
    });
    expect((await settingsProps(ceRoutes, "/settings?tab=keys")).section).toBe(
      "keys",
    );
  });
});

describe("consoleBase", () => {
  // The shell's <base href> the UI host writes from the installation's
  // console address decides the base; one build serves every placement.
  it.each([
    ["/admin/", "/admin/"],
    ["/console", "/console/"],
    ["https://admin.sid.example.com/", "/"],
  ])("reads %s as %s", async (href, expected) => {
    const base = document.createElement("base");
    base.setAttribute("href", href);
    document.head.append(base);
    const { consoleBase } = await import("#admin/base");
    expect(consoleBase()).toBe(expected);
    base.remove();
  });

  it("is the root without a <base>", async () => {
    const { consoleBase } = await import("#admin/base");
    expect(consoleBase()).toBe("/");
  });
});
