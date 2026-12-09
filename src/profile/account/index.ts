/**
 * The installation account application: its pages, layout and routes, the
 * password client its ceremonies run on and the surfaces it calls. Every
 * delivery of the installation's Profile application builds from these,
 * adding its own self-service pages; none copies them.
 */
export { accountRoutes, type AccountPage, type AccountTab } from "./routes";
export { configureAccountAuth, useAccountAuth } from "./auth";
export {
  accountHistory,
  accountSitePrefix,
  guardAccountSession,
  startAccountSurfaces,
} from "./surfaces";
export { withContinuation } from "./continuation";
