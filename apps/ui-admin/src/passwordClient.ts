import { loadZkppClient } from "@structured-id/opaque";
import type { ZkppClientLoader } from "@structured-id/ui-core/profile";

/** The public TypeScript client: what a console without its own runs. */
const publicClient: ZkppClientLoader = () => loadZkppClient();

let loader: ZkppClientLoader = publicClient;

/**
 * Set the client the console's password ceremonies run with. An extended
 * console registers its licensed kernel here before it mounts; the choice is
 * the application's, and the public client stays the default.
 */
export function setPasswordClient(load: ZkppClientLoader) {
  loader = load;
}

/** The client for a ceremony, loaded when the ceremony starts. */
export const loadPasswordClient: ZkppClientLoader = () => loader();
