/**
 * The installation account application: its pages, layout and routes, the
 * password client its ceremonies run on and the surfaces it calls. Every
 * delivery of the installation's Profile application builds from these,
 * adding its own self-service pages; none copies them. The pages render
 * Quasar components and show the dialogs the application configures.
 *
 * Import: `@structured-id/ui-core/profile/account`
 */
export { accountRoutes, type AccountPage, type AccountTab } from "./routes";
export {
  configureAccount,
  quasarAccountDialogs,
  useAccountAuth,
  useAccountDialogs,
  type AccountConfig,
  type AccountDialogs,
} from "./config";
export {
  accountHistory,
  accountSitePrefix,
  guardAccountSession,
  startAccountSurfaces,
} from "./surfaces";
export { withContinuation } from "./continuation";
