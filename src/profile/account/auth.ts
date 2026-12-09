import { createAuth, type ZkppClientLoader } from "../composables/useAuth";

/**
 * The password client the account application's ceremonies run on, chosen
 * by the application: each delivery supplies its own (the public client,
 * or a licensed one it registers).
 */
let loader: ZkppClientLoader | undefined;
let ceremonies: ReturnType<typeof createAuth> | undefined;

/** Run the account application's password ceremonies on `load`'s client. */
export function configureAccountAuth(load: ZkppClientLoader): void {
  loader = load;
  ceremonies = undefined;
}

/**
 * The password ceremonies on the configured client: one instance per page
 * load, so the client loads once and is reused by each operation.
 */
export function useAccountAuth(): ReturnType<typeof createAuth> {
  if (!loader) {
    throw new Error(
      "account password client not configured. Call configureAccountAuth() at boot.",
    );
  }
  ceremonies ??= createAuth(loader);
  return ceremonies;
}
