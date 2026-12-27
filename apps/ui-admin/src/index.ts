/**
 * The CE administration console as a package: an extended console (EE)
 * builds its router from `adminRoutes`, adding its own sections, and sets up
 * the same transports and session guard. A console with a session of its own
 * takes only the layout and the composition, from
 * `@structured-id/ui-admin/composition`.
 *
 * @example
 * ```ts
 * import { adminRoutes, guardConsole, setupConsoleTransports } from "@structured-id/ui-admin";
 *
 * const routes = adminRoutes({ sections: eeSections });
 * await setupConsoleTransports();
 * await guardConsole(router);
 * ```
 */
export {
  adminRoutes,
  consoleSections,
  type ConsoleExtension,
} from "./router/routes";
export type {
  ConsoleNavGroup,
  ConsoleNavLink,
  ConsoleSection,
} from "./composition";
export { guardConsole, setupConsoleTransports } from "./console";
export { consoleBase } from "./base";
export { setPasswordClient } from "./passwordClient";
