/**
 * The passkey of a sign-in whose page cannot run its ceremony: an application
 * may serve these pages at an origin the installation admits no passkey at.
 * The installation's own page takes the sign-in over with the request it was
 * made for; nothing is asked of the user here first.
 */
import { computed, watch } from "vue";
import { useRoute, type LocationQuery } from "vue-router";
import { useSignInOffer } from "../index";
import { signInAddress, signInEntryOf } from "../signInEntry";

/**
 * The installation's page at `url`, continuing what this page was opened
 * with: the sign-in, its issuer's route and federated entry included, and an
 * invitation (`invite`).
 */
export function passkeyPageAddress(url: string, query: LocationQuery): string {
  const address = new URL(signInAddress(url, signInEntryOf(query)));
  const { invite } = query;
  if (typeof invite === "string" && invite) {
    address.searchParams.set("invite", invite);
  }
  return address.href;
}

/**
 * Where the passkey of a begun sign-in is used. `needed` says the sign-in
 * may take one; only then the installation is asked. Until it answered
 * nothing is known and no step is shown; `failed` with `load` lets the user
 * ask again.
 */
export function usePasskeyPlace(needed: () => boolean) {
  const route = useRoute();
  const { offer, failed, load } = useSignInOffer();
  watch(
    needed,
    (now) => {
      if (now && !offer.value) void load();
    },
    { immediate: true },
  );
  return {
    /** The answer a page needs before it shows its step is there. */
    known: computed(() => !needed() || offer.value !== null),
    failed,
    load,
    /** The ceremony runs on this page. */
    here: computed(() => !!offer.value?.passkey),
    /** The address of the page that runs it instead; null when none does. */
    elsewhere: computed(() =>
      offer.value && !offer.value.passkey && offer.value.passkeyPages
        ? passkeyPageAddress(offer.value.passkeyPages.signInUrl, route.query)
        : null,
    ),
  };
}
