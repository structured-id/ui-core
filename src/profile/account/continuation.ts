import type { LocationQuery } from "vue-router";
import { signInAddress, signInEntryOf } from "../signInEntry";

/** The page a live session steps up on for the request it waits for. */
export const STEP_UP_PATH = "/account/login/step-up";

/**
 * `path` carrying the sign-in the page belongs to: its authorization
 * continuation (`rd`) with the issuer's route and federated entry, so moving
 * between sign-in and registration still returns to the request the issuer
 * sent the browser for. The page that follows the link validates it again.
 */
export function withContinuation(path: string, query: LocationQuery): string {
  return signInAddress(path, signInEntryOf(query));
}
