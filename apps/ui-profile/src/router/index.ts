import { defineRouter } from "#q-app";
import { createRouter } from "vue-router";
import { reloadOnStaleChunk } from "@structured-id/ui-core";
import {
  accountHistory,
  accountRoutes,
} from "@structured-id/ui-core/profile/account";

export default defineRouter(function () {
  const router = createRouter({
    scrollBehavior: () => ({ left: 0, top: 0 }),
    routes: accountRoutes(),
    history: accountHistory(),
  });
  reloadOnStaleChunk(router);
  return router;
});
