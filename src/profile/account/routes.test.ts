import { describe, expect, it } from "vitest";
import { accountRoutes, type AccountTab } from "./routes";
import { accountSitePrefix } from "./surfaces";

const layout = (routes: ReturnType<typeof accountRoutes>) =>
  routes.find((route) => route.path === "/account")!;

describe("the account application's routes", () => {
  // What is tested: every delivery routes the same ceremony and self-service
  // pages, an edition's own pages after the common ones, each a tab of the
  // layout. Bug prevented: an edition copying the common pages to add its
  // own, or adding a page the layout never links.
  it("routes the common pages and an edition's own after them", () => {
    const routes = accountRoutes([
      {
        path: "directory",
        name: "directory",
        label: "Directory",
        component: { template: "<div />" },
      },
    ]);
    expect(routes.map((route) => route.name).filter(Boolean)).toEqual([
      "login",
      "mfa",
      "step-up",
      "sign-in-return",
      "register",
      "consent",
      "verify",
      "reset",
      "reset-new",
      "not-found",
    ]);
    const account = layout(routes);
    expect(account.children!.map((child) => child.name)).toEqual([
      "profile",
      "security",
      "sessions",
      "consents",
      "invitations",
      "directory",
    ]);
    const tabs = account.meta!.accountTabs as AccountTab[];
    expect(tabs.map((tab) => [tab.name, tab.label, tab.exact])).toEqual([
      ["profile", "Profile", true],
      ["security", "Security", false],
      ["sessions", "Sessions", false],
      ["consents", "Connected apps", false],
      ["invitations", "Invitations", false],
      ["directory", "Directory", false],
    ]);
  });

  // What is tested: the ceremony pages need no account session, the
  // self-service pages do.
  // Bug prevented: a sign-in page that first asks for an account session.
  it("needs the account session only on the self-service pages", () => {
    const routes = accountRoutes();
    for (const route of routes.filter((r) => r.path !== "/account")) {
      expect(route.meta?.public, route.path).toBe(true);
    }
    expect(layout(routes).meta?.public).toBeUndefined();
  });
});

describe("the installation's path", () => {
  // What is tested: the pages find their installation's path in the mount
  // the UI host names: the root for an installation on its own origin, its
  // issuer path for one reached through it on a shared host.
  // Bug prevented: a hosted site's account pages calling the shared host's
  // root API, or another site's.
  it("is read from the pages' mount", () => {
    expect(accountSitePrefix("https://sid.example.com/account/")).toBe("");
    expect(
      accountSitePrefix("https://sid.example.com/i/0123abcd/account/sessions"),
    ).toBe("/i/0123abcd");
    // The mount entered without its final slash is the same installation.
    expect(
      accountSitePrefix("https://sid.example.com/i/0123abcd/account"),
    ).toBe("/i/0123abcd");
    expect(accountSitePrefix("https://sid.example.com/account")).toBe("");
    expect(accountSitePrefix("https://sid.example.com/")).toBe("");
  });
});
