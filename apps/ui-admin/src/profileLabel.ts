/**
 * How the console names a user record and its source in the user list and
 * card. A federated record often has no name, user name or email; it is
 * then named by its local record id, so two such rows stay distinguishable.
 */
import type { Profile } from "@structured-id/proto/sid/v1/identity/identity";
import { ProfileType } from "@structured-id/proto/sid/v1/identity/identity";
import { shown } from "#admin/ids";

/** What shows in place of a value the server keeps no record of. */
export const NO_DATA = "No data";

/** The record's name for display and for confirming its deletion. */
export function profileLabel(p: Profile): string {
  return p.formattedName || p.username || p.email || `Record ${shown(p.id)}`;
}

/**
 * Where the record comes from: an external account admitted from a
 * Personal Profile or from a Corporate organization (by the installation's
 * own label, else by the organization's id), or the installation's own
 * profile of its type. An external record whose source the server does not
 * report shows as external of unknown source, never as Personal.
 */
export function profileSource(p: Profile): string {
  const source = p.federatedSource;
  if (source) {
    switch (source.origin.oneofKind) {
      case "personal":
        return "External: Personal Profile";
      case "corporateOrg":
        return `External: ${
          source.localSourceName ||
          `organization ${shown(source.origin.corporateOrg)}`
        }`;
    }
  }
  switch (p.profileType) {
    case ProfileType.FEDERATED:
      return "External: source unknown";
    case ProfileType.PERSONAL:
      return "Own: Personal";
    case ProfileType.CORPORATE:
      return "Own: Corporate";
    default:
      // An unspecified or unknown type says nothing about ownership.
      return "Type unknown";
  }
}
