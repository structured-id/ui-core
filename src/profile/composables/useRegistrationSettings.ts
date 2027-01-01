/**
 * What an ordinary registration admits, as the installation publishes it for
 * its pages: the principal types a new account may register with and the
 * shortest username among them. The registration form shows a field only for
 * what is admitted; the installation enforces the same whatever the page
 * shows.
 *
 * The settings have no assumed value: a page that got no answer shows that,
 * never a form with values of its own.
 */
import type { PasskeyPages } from "@structured-id/proto/sid/v1/ui/public_settings";
import { PublicUiSettingsServiceClient } from "@structured-id/proto/sid/v1/ui/public_settings.client";
import { PrincipalType } from "@structured-id/proto/sid/v1/identity/identity";
import { getTransport } from "../../index";
import type { AcceptedPrincipalType } from "../../quasar/principalInputTexts";
import { PASSKEY_METHOD } from "./signInMethods";

/** What an ordinary registration admits. */
export interface RegistrationSettings {
  /**
   * A visitor may start a registration on their own. Closed where the
   * installation takes none, and where only an invitation admits: an
   * invitation is its own entry.
   */
  open: boolean;
  /** The types a new account may register with; none where nobody may. */
  principalTypes: AcceptedPrincipalType[];
  /** The shortest username admitted; none where no username registers. */
  usernameMinLength: number | undefined;
  /**
   * A passkey can be made on this page, so a registration can end in one
   * here: the installation admits the page's origin.
   */
  passkeys: boolean;
  /** The installation's own pages that make one, where this page does not. */
  passkeyPages?: PasskeyPages;
}

/** The name of a published type, for the types a page has a field for. */
function fieldOf(type: PrincipalType): AcceptedPrincipalType | undefined {
  switch (type) {
    case PrincipalType.EMAIL:
      return "email";
    case PrincipalType.PHONE:
      return "phone";
    case PrincipalType.USERNAME:
      return "username";
    default:
      // A type newer than this page: it has no field for it.
      return undefined;
  }
}

/** The registration settings the installation publishes. */
export async function readRegistrationSettings(): Promise<RegistrationSettings> {
  const client = new PublicUiSettingsServiceClient(getTransport());
  const { response } = await client.getPublicUiSettings({});
  const principalTypes: AcceptedPrincipalType[] = [];
  for (const type of response.registrationPrincipalTypes) {
    const field = fieldOf(type);
    if (field && !principalTypes.includes(field)) principalTypes.push(field);
  }
  return {
    open: response.registrationOpen,
    principalTypes,
    usernameMinLength: principalTypes.includes("username")
      ? response.registrationUsernameMinLength
      : undefined,
    passkeys: response.signInMethods.includes(PASSKEY_METHOD),
    passkeyPages: response.passkeyPages,
  };
}
