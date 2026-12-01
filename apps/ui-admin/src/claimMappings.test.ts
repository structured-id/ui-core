import { describe, expect, it } from "vitest";
import type { ClaimMapping } from "@structured-id/proto/sid/v1/common/claims";
import {
  SYSTEM_TOKEN_FIELDS,
  emptyRow,
  mappingOf,
  problemOf,
  rowOf,
  type MappingRow,
} from "./claimMappings";

const row = (over: Partial<MappingRow>): MappingRow => ({
  ...emptyRow(),
  ...over,
});

describe("claim mappings", () => {
  // What is tested: every form the client role calls carry reads into a row
  // and is written back as it was stored, so opening and saving a list
  // changes nothing in it.
  // Bug prevented: a transform or a condition lost, or a source rewritten,
  // by a save that only meant to change another mapping.
  it("writes back what it read", () => {
    const stored: ClaimMapping[] = [
      { source: "literal(acme-corp)", target: "org_name" },
      {
        source: "profile.metadata.department",
        target: "department",
        transform: { kind: { oneofKind: "uppercase", uppercase: {} } },
        when: "scope:hr",
      },
      {
        source: "profile.email",
        target: "contact",
        transform: { kind: { oneofKind: "prefix", prefix: "mailto:" } },
      },
      {
        source: "profile.metadata.teams",
        target: "teams",
        transform: { kind: { oneofKind: "join", join: "" } },
      },
      {
        source: "profile.metadata.groups",
        target: "groups",
        transform: { kind: { oneofKind: "namesOnly", namesOnly: {} } },
      },
    ];
    expect(stored.map((mapping) => mappingOf(rowOf(mapping)))).toEqual(stored);
    expect(rowOf(stored[1]!)).toMatchObject({
      source: "attribute",
      value: "department",
      transform: "uppercase",
      scope: "hr",
    });
    expect(rowOf(stored[2]!)).toMatchObject({
      source: "holder",
      value: "email",
      transform: "prefix",
      argument: "mailto:",
    });
  });

  // What is tested: a source or a condition of a form this page does not
  // edit is kept exactly as stored.
  // Bug prevented: an unknown form silently replaced by an empty text
  // mapping when the list is saved.
  it("keeps a form it does not edit", () => {
    const stored: ClaimMapping = {
      source: "profile.custom_field",
      target: "custom",
      when: "role:admin",
    };
    const read = rowOf(stored);
    expect(read.raw).toEqual({
      source: "profile.custom_field",
      when: "role:admin",
    });
    expect(mappingOf(read)).toEqual(stored);
  });

  // What is tested: a row is written with its text as entered, an empty
  // scope as no condition and no transform as none.
  it("writes a new row", () => {
    expect(
      mappingOf(row({ target: " tier ", source: "literal", value: " gold " })),
    ).toEqual({
      source: "literal( gold )",
      target: "tier",
      transform: undefined,
    });
    expect(
      mappingOf(
        row({
          target: "unit",
          source: "attribute",
          value: " cost_center ",
          scope: " hr ",
        }),
      ),
    ).toEqual({
      source: "profile.metadata.cost_center",
      target: "unit",
      transform: undefined,
      when: "scope:hr",
    });
  });

  // What is tested: what cannot be saved is told before the call: a name
  // SID produces, a name used twice, a missing name or source, a prefix
  // transform without its prefix.
  // Bug prevented: a field the issuer owns offered as a destination.
  it("tells what cannot be saved", () => {
    expect(problemOf([])).toBeNull();
    expect(problemOf([row({ target: "org_name", value: "acme" })])).toBeNull();
    for (const field of SYSTEM_TOKEN_FIELDS) {
      expect(problemOf([row({ target: field, value: "x" })])).toContain(
        "SID produces",
      );
    }
    expect(problemOf([row({ target: " ", value: "x" })])).toContain(
      "claim name",
    );
    expect(
      problemOf([
        row({ target: "tier", value: "a" }),
        row({ target: "tier", value: "b" }),
      ]),
    ).toContain("twice");
    expect(
      problemOf([row({ target: "unit", source: "attribute", value: "" })]),
    ).toContain("source");
    expect(
      problemOf([row({ target: "role", value: "admin", transform: "prefix" })]),
    ).toContain("prefix");
    // Fixed text may be empty, and so may a separator.
    expect(
      problemOf([
        row({ target: "blank", source: "literal", value: "" }),
        row({
          target: "joined",
          source: "attribute",
          value: "teams",
          transform: "join",
        }),
      ]),
    ).toBeNull();
  });
});
