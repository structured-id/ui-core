// How the console names a user record and its source. Bugs prevented:
// nameless external records that rendered as identical "—" rows, an own
// Corporate Profile shown as an external account, and an unknown source
// shown as Personal.
import { describe, it, expect } from "vitest";
import {
  Profile,
  ProfileType,
} from "@structured-id/proto/sid/v1/identity/identity";
import { ProfileId } from "@structured-id/ids";
import { NO_DATA, profileLabel, profileSource } from "#admin/profileLabel";

const FIRST = ProfileId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d30");
const SECOND = ProfileId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d31");
const ORG = { value: Uint8Array.from({ length: 16 }, (_, i) => i + 1) };

function record(overrides: Partial<Profile>): Profile {
  return Profile.create({ id: FIRST.toWire(), ...overrides });
}

describe("profileLabel", () => {
  it("prefers the name, then the user name, then the email", () => {
    expect(
      profileLabel(record({ formattedName: "Alice", username: "alice" })),
    ).toBe("Alice");
    expect(
      profileLabel(record({ username: "alice", email: "a@sid.example.com" })),
    ).toBe("alice");
    expect(profileLabel(record({ email: "a@sid.example.com" }))).toBe(
      "a@sid.example.com",
    );
  });

  // Two records with nothing to show are told apart by their record ids.
  it("names a record without a name by its distinct record id", () => {
    const first = profileLabel(record({ profileType: ProfileType.FEDERATED }));
    const second = profileLabel(
      record({ id: SECOND.toWire(), profileType: ProfileType.FEDERATED }),
    );
    expect(first).toBe(`Record ${FIRST.toString()}`);
    expect(second).not.toBe(first);
  });
});

describe("profileSource", () => {
  it("shows a Personal source", () => {
    const p = record({
      profileType: ProfileType.FEDERATED,
      federatedSource: { origin: { oneofKind: "personal", personal: {} } },
    });
    expect(profileSource(p)).toBe("External: Personal Profile");
  });

  it("shows a Corporate source by its local label, else by its organization", () => {
    const labelled = record({
      profileType: ProfileType.FEDERATED,
      federatedSource: {
        origin: { oneofKind: "corporateOrg", corporateOrg: ORG },
        localSourceName: "Acme branch",
      },
    });
    expect(profileSource(labelled)).toBe("External: Acme branch");
    const unlabelled = record({
      profileType: ProfileType.FEDERATED,
      federatedSource: {
        origin: { oneofKind: "corporateOrg", corporateOrg: ORG },
      },
    });
    expect(profileSource(unlabelled)).toBe(
      "External: organization 01020304-0506-0708-090a-0b0c0d0e0f10",
    );
  });

  // Absence of a reported source is not a Personal source.
  it("shows an external record without a reported source as unknown", () => {
    expect(profileSource(record({ profileType: ProfileType.FEDERATED }))).toBe(
      "External: source unknown",
    );
  });

  it("shows the installation's own profiles by their type", () => {
    expect(profileSource(record({ profileType: ProfileType.CORPORATE }))).toBe(
      "Own: Corporate",
    );
    expect(profileSource(record({ profileType: ProfileType.PERSONAL }))).toBe(
      "Own: Personal",
    );
  });

  // Only an explicit PERSONAL type is Personal: an unspecified or unknown
  // type claims no ownership.
  it("shows an unspecified or unknown type without claiming ownership", () => {
    expect(
      profileSource(record({ profileType: ProfileType.UNSPECIFIED })),
    ).toBe("Type unknown");
    expect(profileSource(record({ profileType: 99 as ProfileType }))).toBe(
      "Type unknown",
    );
  });

  it("has a fixed text for an unrecorded value", () => {
    expect(NO_DATA).toBe("No data");
  });
});
