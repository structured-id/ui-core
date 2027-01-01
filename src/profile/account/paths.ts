/**
 * The paths, under the frontend that mounts `accountRoutes`, of the pages an
 * application can register as its own: a console offers them for a frontend
 * that serves the standard pages.
 *
 * Import: `@structured-id/ui-core/profile/account/paths`
 */
export const ACCOUNT_PATHS = {
  signIn: "/account/login",
  registration: "/account/register",
  passwordReset: "/account/reset/new",
  /** The registration page takes the invite the link carries. */
  invitation: "/account/register",
  magicLink: "/account/verify",
} as const;
