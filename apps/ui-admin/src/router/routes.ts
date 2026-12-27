import { markRaw, type Component } from "vue";
import type { RouteLocationNormalized, RouteRecordRaw } from "vue-router";
import { composeConsole, type ConsoleSection } from "#admin/composition";

type Page = () => Promise<unknown>;

/** A console page, by its path relative to the console's base. */
function page(path: string, name: string, component: Page, title?: string) {
  return {
    path,
    name,
    component,
    meta: title ? { title } : {},
  } as RouteRecordRaw;
}

/** The CE console's sections, in the order its menu lists them. */
export const consoleSections: ConsoleSection[] = [
  {
    icon: "sym_o_dashboard",
    label: "Dashboard",
    pages: [
      page(
        "",
        "admin-dashboard",
        () => import("#admin/pages/admin/DashboardPage.vue"),
      ),
    ],
  },
  {
    icon: "sym_o_apps",
    label: "Applications",
    pages: [
      page(
        "applications",
        "admin-applications",
        () => import("#admin/pages/admin/ApplicationsPage.vue"),
        "Applications",
      ),
      page(
        "applications/create",
        "admin-application-create",
        () => import("#admin/pages/admin/ApplicationCreatePage.vue"),
        "Create Application",
      ),
      page(
        "applications/:id",
        "admin-application-detail",
        () => import("#admin/pages/admin/ApplicationDetailPage.vue"),
        "Application Detail",
      ),
    ],
  },
  {
    icon: "sym_o_group",
    label: "Users",
    pages: [
      page(
        "users",
        "admin-users",
        () => import("#admin/pages/admin/UsersPage.vue"),
        "Users",
      ),
      page(
        "users/:userId",
        "admin-user-detail",
        () => import("#admin/pages/admin/UserDetailPage.vue"),
        "User Detail",
      ),
    ],
  },
  {
    icon: "sym_o_assignment_ind",
    label: "Access Overview",
    pages: [
      page(
        "access-overview",
        "admin-access-overview",
        () => import("#admin/pages/admin/AccessOverviewPage.vue"),
        "Access Overview",
      ),
    ],
  },
  {
    icon: "sym_o_admin_panel_settings",
    label: "Roles & Permissions",
    pages: [
      page(
        "roles",
        "admin-roles",
        () => import("#admin/pages/admin/RolesPage.vue"),
        "Roles & Permissions",
      ),
      page(
        "roles/:roleId",
        "admin-role-detail",
        () => import("#admin/pages/admin/RoleDetailPage.vue"),
        "Role Detail",
      ),
    ],
  },
  {
    icon: "sym_o_schema",
    label: "Profile Schema",
    pages: [
      page(
        "profile-schema",
        "admin-profile-schema",
        () => import("#admin/pages/admin/ProfileSchemaPage.vue"),
        "User Profile Schema",
      ),
    ],
  },
  {
    icon: "sym_o_workspaces",
    label: "Groups",
    pages: [
      page(
        "groups",
        "admin-groups",
        () => import("#admin/pages/admin/GroupsPage.vue"),
        "Groups",
      ),
      page(
        "groups/:groupId",
        "admin-group-detail",
        () => import("#admin/pages/admin/GroupDetailPage.vue"),
        "Group Detail",
      ),
    ],
  },
  {
    icon: "sym_o_devices",
    label: "Sessions",
    pages: [
      page(
        "sessions",
        "admin-sessions",
        () => import("#admin/pages/admin/SessionsPage.vue"),
        "Sessions",
      ),
    ],
  },
  {
    icon: "sym_o_phone_android",
    label: "Devices",
    pages: [
      page(
        "devices",
        "admin-devices",
        () => import("#admin/pages/admin/DevicesPage.vue"),
        "Devices",
      ),
    ],
  },
  {
    icon: "sym_o_login",
    label: "Identity Providers",
    pages: [
      page(
        "identity-providers",
        "admin-identity-providers",
        () => import("#admin/pages/admin/IdentityProvidersPage.vue"),
        "Identity Providers",
      ),
      page(
        "identity-providers/:providerId",
        "admin-identity-provider-detail",
        () => import("#admin/pages/admin/IdentityProviderDetailPage.vue"),
        "Provider Detail",
      ),
    ],
  },
  {
    icon: "sym_o_smart_toy",
    label: "Service Accounts",
    pages: [
      page(
        "service-accounts",
        "admin-service-accounts",
        () => import("#admin/pages/admin/ServiceAccountsPage.vue"),
        "Service Accounts",
      ),
      page(
        "service-accounts/:machineUserId",
        "admin-service-account-detail",
        () => import("#admin/pages/admin/ServiceAccountDetailPage.vue"),
        "Service Account Detail",
      ),
    ],
  },
  {
    icon: "sym_o_account_tree",
    label: "Auth Flows",
    pages: [
      page(
        "flows",
        "admin-flows",
        () => import("#admin/pages/admin/FlowsPage.vue"),
        "Authentication Flows",
      ),
      page(
        "flows/:flowId",
        "admin-flow-detail",
        () => import("#admin/pages/admin/FlowDetailPage.vue"),
        "Flow Detail",
      ),
    ],
  },
  {
    icon: "sym_o_verified_user",
    label: "Scopes & Claims",
    pages: [
      page(
        "scopes",
        "admin-scopes",
        () => import("#admin/pages/admin/ScopesPage.vue"),
        "Scopes & Claims",
      ),
      page(
        "scopes/:scopeId",
        "admin-scope-detail",
        () => import("#admin/pages/admin/ScopeDetailPage.vue"),
        "Scope Detail",
      ),
    ],
  },
  {
    icon: "sym_o_sync",
    label: "SCIM Provisioning",
    pages: [
      page(
        "scim",
        "admin-scim",
        () => import("#admin/pages/admin/ScimPage.vue"),
        "SCIM Provisioning",
      ),
    ],
  },
  {
    icon: "sym_o_palette",
    label: "Branding",
    pages: [
      page(
        "branding",
        "admin-branding",
        () => import("#admin/pages/admin/BrandingPage.vue"),
        "Branding Editor",
      ),
    ],
  },
  {
    icon: "sym_o_api",
    label: "Headless API",
    pages: [
      page(
        "headless-api",
        "admin-headless-api",
        () => import("#admin/pages/admin/HeadlessApiPage.vue"),
        "Headless API Reference",
      ),
    ],
  },
  {
    icon: "sym_o_mail",
    label: "Notification Templates",
    pages: [
      page(
        "notification-templates",
        "admin-notification-templates",
        () => import("#admin/pages/admin/NotificationTemplatesPage.vue"),
        "Notification Templates",
      ),
    ],
  },
  {
    icon: "sym_o_webhook",
    label: "Webhooks & Events",
    pages: [
      page(
        "webhooks",
        "admin-webhooks",
        () => import("#admin/pages/admin/WebhooksPage.vue"),
        "Webhooks & Events",
      ),
    ],
  },
  {
    icon: "sym_o_shield_person",
    label: "Admin Roles",
    pages: [
      page(
        "admin-roles",
        "admin-admin-roles",
        () => import("#admin/pages/admin/AdminRolesPage.vue"),
        "Admin Roles & Delegation",
      ),
    ],
  },
  {
    icon: "sym_o_how_to_reg",
    label: "Enrollment Policy",
    pages: [
      page(
        "enrollment",
        "admin-enrollment",
        () => import("#admin/pages/admin/EnrollmentPolicyPage.vue"),
        "Enrollment Policy",
      ),
    ],
  },
  {
    icon: "sym_o_security",
    label: "Security Policies",
    pages: [
      page(
        "security",
        "admin-security-policies",
        () => import("#admin/pages/admin/SecurityPoliciesPage.vue"),
        "Security Policies",
      ),
    ],
  },
  {
    icon: "sym_o_move_down",
    label: "Blueprints & Migration",
    pages: [
      page(
        "migration",
        "admin-migration",
        () => import("#admin/pages/admin/MigrationPage.vue"),
        "Blueprints & Migration",
      ),
    ],
  },
  {
    icon: "sym_o_manufacturing",
    label: "Instance Operations",
    pages: [
      page(
        "operations",
        "admin-operations",
        () => import("#admin/pages/admin/InstanceOperationsPage.vue"),
        "Instance Operations",
      ),
    ],
  },
  {
    icon: "sym_o_domain",
    label: "Organization",
    pages: [
      // The site summary is a section of Settings; its own entry opens it
      // there, relative to the console's base like every other route.
      {
        path: "organization",
        name: "admin-organization",
        redirect: { name: "admin-settings", query: { tab: "organization" } },
      },
    ],
  },
  {
    icon: "sym_o_analytics",
    label: "Analytics",
    pages: [
      page(
        "analytics",
        "admin-analytics",
        () => import("#admin/pages/admin/AnalyticsDashboardPage.vue"),
        "Analytics",
      ),
    ],
  },
  {
    icon: "sym_o_history",
    label: "Events & Audit",
    pages: [
      page(
        "events",
        "admin-events",
        () => import("#admin/pages/admin/EventsPage.vue"),
        "Events & Audit",
      ),
    ],
  },
  {
    icon: "sym_o_settings",
    label: "Settings",
    pages: [
      {
        ...page(
          "settings",
          "admin-settings",
          () => import("#admin/pages/admin/SettingsPage.vue"),
          "Settings",
        ),
        // The section to open, and the kind of organization the composing
        // application says its installation serves (see `adminRoutes`): this
        // table names none, so a console that says nothing shows nothing.
        props: (route: RouteLocationNormalized) => ({
          section:
            typeof route.query.tab === "string" ? route.query.tab : undefined,
          organizationKind:
            typeof route.meta.organizationKind === "string"
              ? route.meta.organizationKind
              : undefined,
          loginSections: Array.isArray(route.meta.loginSections)
            ? (route.meta.loginSections as Component[])
            : [],
        }),
      } as RouteRecordRaw,
    ],
  },
];

/** What a composing application adds to the console. */
export interface ConsoleExtension {
  /** Sections after the CE console's, in the menu and the routes alike. */
  sections?: ConsoleSection[];
  /**
   * The kind of organization the application's installation serves, shown
   * with the site summary. The application says it: nothing here derives it
   * from the software's edition, and an application that says nothing shows
   * none.
   */
  organizationKind?: string;
  /**
   * Settings of the application's own services shown in the Login section,
   * each after the console's login settings as a card of its own that reads
   * and saves its setting itself: saving one never changes another.
   */
  loginSections?: Component[];
}

/**
 * The console's routes, relative to its base (the router's history base):
 * the CE sections and any `extension` sections under the console layout,
 * whose menu lists both, plus the signed-out, unavailable and not-found
 * pages in a layout of their own. An extended console (EE) builds its router
 * from this rather than copying the CE route table.
 */
export function adminRoutes(
  extension: ConsoleExtension = {},
): RouteRecordRaw[] {
  const { pages, nav } = composeConsole([
    ...consoleSections,
    ...(extension.sections ?? []),
  ]);
  return [
    {
      path: "/",
      component: () => import("#admin/layouts/AdminLayout.vue"),
      meta: {
        nav,
        ...(extension.organizationKind
          ? { organizationKind: extension.organizationKind }
          : {}),
        // markRaw: a component is rendered, never made reactive.
        loginSections: (extension.loginSections ?? []).map((c) => markRaw(c)),
      },
      children: pages,
    },
    {
      // The pages shown without the console's session, in a layout of
      // their own.
      path: "/",
      name: "public-layout",
      component: () => import("#admin/layouts/PublicLayout.vue"),
      meta: { public: true },
      children: [
        {
          path: "signed-out",
          name: "signed-out",
          component: () => import("#admin/pages/SignedOutPage.vue"),
        },
        {
          path: "unavailable",
          name: "console-unavailable",
          component: () => import("#admin/pages/ConsoleUnavailablePage.vue"),
          props: { reason: "unavailable" },
        },
        {
          path: "no-sign-in",
          name: "console-no-sign-in",
          component: () => import("#admin/pages/ConsoleUnavailablePage.vue"),
          props: { reason: "no-sign-in" },
        },
        {
          path: ":catchAll(.*)*",
          name: "not-found",
          component: () => import("#admin/pages/ErrorNotFound.vue"),
        },
      ],
    },
  ];
}

/**
 * The CE console's own routes: a CE installation serves its Community
 * organization.
 */
export default adminRoutes({ organizationKind: "Community" });
