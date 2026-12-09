import { defineBoot } from "#q-app";
import { Dialog, Notify } from "quasar";
import { loadZkppClient } from "@structured-id/opaque";
import {
  configureAccount,
  quasarAccountDialogs,
  startAccountSurfaces,
} from "@structured-id/ui-core/profile/account";

/**
 * The account pages' surfaces under the installation's path, the public
 * password client their ceremonies run on, and Quasar's dialogs.
 */
export default defineBoot(() => {
  startAccountSurfaces();
  configureAccount({
    passwordClient: () => loadZkppClient(),
    dialogs: quasarAccountDialogs({
      notify: Notify.create,
      dialog: Dialog.create,
    }),
  });
});
