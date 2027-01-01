# @structured-id/ui-admin

The administration console of a StructuredID installation: users, roles, applications, sign-in settings, sessions and audit events.

It comes in two forms:

- **The ready console.** The StructuredID image serves it at `/admin`; there is nothing to install or build.
- **This package.** The console's TypeScript and Vue sources, for an application that adds its own sections to the console or builds a console of its own.

## Install

```bash
npm install @structured-id/ui-admin @structured-id/ui-core vue vue-router pinia quasar @quasar/extras
```

The package has no build of its own: your Vite or Quasar build compiles it. A plain Vite application also needs `@vitejs/plugin-vue` and `@quasar/vite-plugin`.

Vite's development server pre-bundles installed packages, which these sources are not made for; leave both to your own build:

```js
// vite.config.js
optimizeDeps: { exclude: ["@structured-id/ui-core", "@structured-id/ui-admin"] },
```

## Extend the console

`@structured-id/ui-admin` gives the whole console. `adminRoutes` returns its routes with your sections after the standard ones, in the menu and the router alike.

```ts
import { createApp, defineComponent, h } from "vue";
import { createPinia } from "pinia";
import { RouterView, createRouter, createWebHistory } from "vue-router";
import { Dialog, Loading, LocalStorage, Notify, QPage, Quasar } from "quasar";
import iconSet from "quasar/icon-set/material-symbols-outlined";
import "@quasar/extras/material-symbols-outlined/material-symbols-outlined.css";
import "quasar/dist/quasar.css";
import {
  adminRoutes,
  consoleBase,
  guardConsole,
  setupConsoleTransports,
  type ConsoleSection,
} from "@structured-id/ui-admin";

const ReportsPage = defineComponent({
  render: () => h(QPage, { padding: true }, () => "Reports"),
});

const reports: ConsoleSection = {
  icon: "sym_o_bar_chart",
  label: "Reports",
  pages: [{ path: "reports", name: "reports", component: ReportsPage }],
};

const router = createRouter({
  history: createWebHistory(consoleBase()),
  routes: adminRoutes({ sections: [reports] }),
});

const app = createApp({ render: () => h(RouterView) });
app.use(createPinia());
app.use(Quasar, {
  iconSet,
  plugins: { Dialog, Loading, LocalStorage, Notify },
});

// The installation's address first, then its session, then the pages.
await setupConsoleTransports();
await guardConsole(router);
app.use(router).mount("#app");
```

What the host of the page provides:

- `config.json` beside the console, naming the installation: `{ "installationUrl": "https://id.example.com" }`. Without it the console shows itself unavailable. An optional `signInUrl` replaces the installation's own sign-in page.
- `<base href="/admin/">` in the page when the console is not at the root of its host; `consoleBase` reads it.

A user without a session is sent to the installation's sign-in and comes back to the same page. The console keeps no token: the browser session belongs to the installation, which decides every call by the user's current permissions.

The console's password steps run the public client of `@structured-id/opaque`; `setPasswordClient` selects another implementation of the same interface before the application mounts.

## Build your own console

`@structured-id/ui-admin/composition` holds only the layout and the menu, without the console's pages, API clients or session. Your application owns its session and hands the layout what to show.

```ts
import { defineComponent, h } from "vue";
import type { RouteRecordRaw } from "vue-router";
import { QPage } from "quasar";
import {
  ConsoleLayout,
  composeConsole,
} from "@structured-id/ui-admin/composition";

const JobsPage = defineComponent({
  render: () => h(QPage, { padding: true }, () => "Jobs"),
});

const { pages, nav } = composeConsole([
  {
    icon: "sym_o_schedule",
    label: "Jobs",
    group: "Operations",
    pages: [{ path: "", name: "jobs", component: JobsPage }],
  },
]);

export const routes: RouteRecordRaw[] = [
  {
    path: "/",
    component: ConsoleLayout,
    // The layout reads its menu from here.
    meta: { nav },
    props: {
      title: "Operations",
      userName: "Alice",
      onSignOut: () => window.location.assign("/sign-out"),
    },
    children: pages,
  },
];
```

## License

AGPL-3.0-only, see [LICENSE](LICENSE).
