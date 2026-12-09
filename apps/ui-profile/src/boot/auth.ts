import { defineBoot } from "#q-app";
import { guardAccountSession } from "@structured-id/ui-core/profile/account";

/** The account session, read at start; self-service pages need it. */
export default defineBoot(async ({ router }) => {
  await guardAccountSession(router);
});
