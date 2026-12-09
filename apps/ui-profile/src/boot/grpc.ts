import { defineBoot } from "#q-app";
import { loadZkppClient } from "@structured-id/opaque";
import {
  configureAccountAuth,
  startAccountSurfaces,
} from "@structured-id/ui-core/profile";

/**
 * The account pages' surfaces under the installation's path, and the public
 * password client their ceremonies run on.
 */
export default defineBoot(() => {
  startAccountSurfaces();
  configureAccountAuth(() => loadZkppClient());
});
