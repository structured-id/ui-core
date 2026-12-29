import { getCurrentScope, onScopeDispose } from "vue";

/**
 * Call `reset` when the browser shows this page again as it was left, on
 * Back from where a sign-in sent it (HTML Standard, the `pageshow` event's
 * `persisted`): what the page marked as leaving did not end here. Listens as
 * long as the calling scope lives.
 */
export function onPageRestored(reset: () => void): void {
  const shown = (event: PageTransitionEvent) => {
    if (event.persisted) reset();
  };
  window.addEventListener("pageshow", shown);
  if (getCurrentScope()) {
    onScopeDispose(() => window.removeEventListener("pageshow", shown));
  }
}
