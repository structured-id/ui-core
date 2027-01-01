import { createAuth, type ZkppClientLoader } from "../composables/useAuth";
import type { MailedLinkTarget } from "../composables/useAuthApi";

/**
 * The dialogs the account pages show: an operation's outcome, a confirmation
 * before an irreversible one, and a value to enter. The application supplies
 * them from its own UI framework.
 */
export interface AccountDialogs {
  /** A short note of an operation's outcome. */
  notify(kind: "positive" | "negative", message: string): void;
  /** Whether the user confirms an operation that cannot be undone. */
  confirm(request: { title: string; message: string }): Promise<boolean>;
  /** The value the user enters starting from `value`; null when cancelled. */
  prompt(request: { title: string; value: string }): Promise<string | null>;
}

/** What each delivery of the account application supplies at start. */
export interface AccountConfig {
  /** The password client the ceremonies run on: the public one, or a licensed one. */
  passwordClient: ZkppClientLoader;
  dialogs: AccountDialogs;
  /**
   * The OAuth client of the application whose frontend serves these pages:
   * a reset started here before any authorization request opens the
   * application's own registered page. Unset for the installation's pages.
   */
  clientId?: string;
}

let config: AccountConfig | undefined;
let ceremonies: ReturnType<typeof createAuth> | undefined;

/** Configure the account application before its pages run. */
export function configureAccount(next: AccountConfig): void {
  config = next;
  ceremonies = undefined;
}

function configured(): AccountConfig {
  if (!config) {
    throw new Error(
      "account application not configured. Call configureAccount() at boot.",
    );
  }
  return config;
}

/**
 * The password ceremonies on the configured client: one instance per page
 * load, so the client loads once and is reused by each operation.
 */
export function useAccountAuth(): ReturnType<typeof createAuth> {
  ceremonies ??= createAuth(configured().passwordClient);
  return ceremonies;
}

/** The configured dialogs. */
export function useAccountDialogs(): AccountDialogs {
  return configured().dialogs;
}

/**
 * Whose page a link mailed from these pages opens: the application of the
 * authorization request `rd` the page was opened for, or, without one, the
 * application that serves the pages.
 */
export function mailedLinkTarget(rd: unknown): MailedLinkTarget {
  return typeof rd === "string" && rd
    ? { continuation: rd }
    : { clientId: configured().clientId };
}

/** The part of a Quasar dialog these dialogs use. */
interface QuasarDialogChain {
  onOk(fn: (value?: unknown) => void): QuasarDialogChain;
  onCancel(fn: () => void): QuasarDialogChain;
}

/**
 * The account dialogs over Quasar's Notify and Dialog plugins, given as
 * `{ notify: Notify.create, dialog: Dialog.create }`. Typed by the calls it
 * makes, so this package needs no Quasar of its own.
 */
export function quasarAccountDialogs(quasar: {
  notify(options: { type: string; message: string }): unknown;
  dialog(options: Record<string, unknown>): QuasarDialogChain;
}): AccountDialogs {
  return {
    notify: (kind, message) => void quasar.notify({ type: kind, message }),
    confirm: ({ title, message }) =>
      new Promise((resolve) => {
        quasar
          .dialog({ title, message, cancel: true, persistent: true })
          .onOk(() => resolve(true))
          .onCancel(() => resolve(false));
      }),
    prompt: ({ title, value }) =>
      new Promise((resolve) => {
        quasar
          .dialog({
            title,
            prompt: { model: value, type: "text" },
            cancel: true,
          })
          .onOk((entered) => resolve(String(entered)))
          .onCancel(() => resolve(null));
      }),
  };
}
