import type { RouteRecordRaw, RouteRecordSingleView } from "vue-router";
import { ACCOUNT_PATHS } from "./paths";

/** A self-service page of the account, shown as a tab of its layout. */
export interface AccountPage {
  /** The page's path under `/account` (`""` for the account's own page). */
  path: string;
  /** The route's name, unique in the application. */
  name: string;
  /** The tab's label. */
  label: string;
  component: RouteRecordSingleView["component"];
}

/** A tab of the account layout, as the layout reads it from its route. */
export interface AccountTab {
  name: string;
  label: string;
  exact: boolean;
}

/** A public ceremony page: no account session needed. */
function ceremony(
  path: string,
  name: string,
  component: RouteRecordSingleView["component"],
): RouteRecordRaw {
  return { path, name, component, meta: { public: true } };
}

/** The self-service pages every installation account offers. */
const SELF_SERVICE: AccountPage[] = [
  {
    path: "",
    name: "profile",
    label: "Profile",
    component: () => import("./pages/ProfilePage.vue"),
  },
  {
    path: "security",
    name: "security",
    label: "Security",
    component: () => import("./pages/SecurityPage.vue"),
  },
  {
    path: "sessions",
    name: "sessions",
    label: "Sessions",
    component: () => import("./pages/SessionsPage.vue"),
  },
  {
    path: "consents",
    name: "consents",
    label: "Connected apps",
    component: () => import("./pages/ConsentsPage.vue"),
  },
  {
    path: "invitations",
    name: "invitations",
    label: "Invitations",
    component: () => import("./pages/InvitationsPage.vue"),
  },
];

/**
 * The installation account application's routes, under the router's base:
 * its public ceremony pages (the issuer sends a browser to `/account/login`
 * and `/account/consent`, mailed links open `/account/verify` and
 * `/account/reset/new`) and its self-service pages under the account layout,
 * which need the account session. An edition adds its own self-service pages
 * after the common ones as `pages`.
 */
export function accountRoutes(pages: AccountPage[] = []): RouteRecordRaw[] {
  const selfService = [...SELF_SERVICE, ...pages];
  const accountTabs: AccountTab[] = selfService.map((page) => ({
    name: page.name,
    label: page.label,
    exact: page.path === "",
  }));
  return [
    ceremony(
      ACCOUNT_PATHS.signIn,
      "login",
      () => import("./pages/LoginPage.vue"),
    ),
    ceremony("/account/login/mfa", "mfa", () => import("./pages/MfaPage.vue")),
    ceremony(
      "/account/login/step-up",
      "step-up",
      () => import("./pages/StepUpPage.vue"),
    ),
    ceremony(
      "/account/login/return",
      "sign-in-return",
      () => import("./pages/SignInReturnPage.vue"),
    ),
    ceremony(
      ACCOUNT_PATHS.registration,
      "register",
      () => import("./pages/RegisterPage.vue"),
    ),
    ceremony(
      "/account/consent",
      "consent",
      () => import("./pages/ConsentPage.vue"),
    ),
    ceremony(
      ACCOUNT_PATHS.magicLink,
      "verify",
      () => import("./pages/MagicLinkPage.vue"),
    ),
    ceremony(
      "/account/reset",
      "reset",
      () => import("./pages/ResetRequestPage.vue"),
    ),
    ceremony(
      ACCOUNT_PATHS.passwordReset,
      "reset-new",
      () => import("./pages/ResetNewPage.vue"),
    ),
    {
      path: "/account",
      component: () => import("./layouts/AccountLayout.vue"),
      meta: { accountTabs },
      children: selfService.map(({ path, name, component }) => ({
        path,
        name,
        component,
      })),
    },
    {
      path: "/:catchAll(.*)*",
      name: "not-found",
      meta: { public: true },
      component: () => import("./pages/ErrorNotFound.vue"),
    },
  ];
}
