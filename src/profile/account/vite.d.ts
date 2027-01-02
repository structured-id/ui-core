import type { Plugin } from "vite";

/**
 * Serves the account pages' push worker as `push-worker.js` at the
 * application's base, in its build and its dev server. The pages register it
 * there, so the base is the pages' mount.
 */
export function accountPushWorker(): Plugin;
