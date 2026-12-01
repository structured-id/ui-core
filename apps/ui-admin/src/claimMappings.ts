/**
 * A client's claim mappings as the application page edits them: one row per
 * mapping, read from and written to the wire form of the client role calls.
 * The server holds every saved list to the same rules and is the authority;
 * what is checked here only spares a round trip.
 */
import type {
  ClaimMapping,
  ClaimTransform,
} from "@structured-id/proto/sid/v1/common/claims";

/**
 * The token fields SID produces: identity and routing, validity, session and
 * token identity, authentication evidence, key and delegation binding,
 * effective authorization and the protocol's own fields. A mapping never
 * writes one, whether or not a given token carries it.
 */
export const SYSTEM_TOKEN_FIELDS: readonly string[] = [
  "iss",
  "sub",
  "aud",
  "exp",
  "nbf",
  "iat",
  "jti",
  "auth_time",
  "acr",
  "amr",
  "scope",
  "roles",
  "sid",
  "pid",
  "cnf",
  "act",
  "azp",
  "client_id",
  "credential_kind",
  "nonce",
  "at_hash",
  "c_hash",
  "s_hash",
  "https://structured.id/claims/binding-presentation",
];

/** Where a mapping takes its value from. */
export type SourceKind = "literal" | "attribute" | "holder";

/**
 * The holder's fields a mapping may read: each is taken only from the value
 * the holder approved for this application.
 */
export const HOLDER_FIELDS: readonly { value: string; label: string }[] = [
  { value: "email", label: "Email" },
  { value: "email_verified", label: "Email verified" },
  { value: "phone_number", label: "Phone number" },
  { value: "phone_number_verified", label: "Phone number verified" },
  { value: "username", label: "Username" },
  { value: "name", label: "Display name" },
  { value: "given_name", label: "Given name" },
  { value: "family_name", label: "Family name" },
  { value: "middle_name", label: "Middle name" },
];

/** The built-in transforms; the set is closed. */
export type TransformKind =
  | "none"
  | "uppercase"
  | "lowercase"
  | "namesOnly"
  | "idsOnly"
  | "flatten"
  | "prefix"
  | "join";

export const TRANSFORMS: readonly { value: TransformKind; label: string }[] = [
  { value: "none", label: "As it is" },
  { value: "uppercase", label: "Upper case" },
  { value: "lowercase", label: "Lower case" },
  { value: "prefix", label: "Add a prefix" },
  { value: "join", label: "Join a list" },
  { value: "namesOnly", label: "Names of a list" },
  { value: "idsOnly", label: "Ids of a list" },
  { value: "flatten", label: "Flatten nested lists" },
];

/** One mapping as its row holds it. */
export interface MappingRow {
  /** The claim name the value is added under. */
  target: string;
  source: SourceKind;
  /** The text, the attribute's key or the holder's field, by `source`. */
  value: string;
  transform: TransformKind;
  /** The prefix or the separator of a transform that takes one. */
  argument: string;
  /** The scope the claim is conditional on; empty always adds it. */
  scope: string;
  /**
   * A source or condition of a form this page does not edit: kept and sent
   * back exactly as stored, never rewritten.
   */
  raw?: { source?: string; when?: string };
}

/** A row for a new mapping. */
export function emptyRow(): MappingRow {
  return {
    target: "",
    source: "literal",
    value: "",
    transform: "none",
    argument: "",
    scope: "",
  };
}

const LITERAL = /^literal\((.*)\)$/s;
const ATTRIBUTE = "profile.metadata.";
const HOLDER = "profile.";
const SCOPE = "scope:";

/** The row of a stored mapping. */
export function rowOf(mapping: ClaimMapping): MappingRow {
  const row: MappingRow = { ...emptyRow(), target: mapping.target };
  const literal = LITERAL.exec(mapping.source);
  if (literal) {
    row.source = "literal";
    row.value = literal[1] ?? "";
  } else if (mapping.source.startsWith(ATTRIBUTE)) {
    row.source = "attribute";
    row.value = mapping.source.slice(ATTRIBUTE.length);
  } else if (
    mapping.source.startsWith(HOLDER) &&
    HOLDER_FIELDS.some(
      (field) => field.value === mapping.source.slice(HOLDER.length),
    )
  ) {
    row.source = "holder";
    row.value = mapping.source.slice(HOLDER.length);
  } else {
    row.raw = { source: mapping.source };
  }
  const kind = mapping.transform?.kind;
  if (kind?.oneofKind === "prefix") {
    row.transform = "prefix";
    row.argument = kind.prefix;
  } else if (kind?.oneofKind === "join") {
    row.transform = "join";
    row.argument = kind.join;
  } else if (kind?.oneofKind) {
    row.transform = kind.oneofKind;
  }
  if (mapping.when !== undefined) {
    if (mapping.when.startsWith(SCOPE)) {
      row.scope = mapping.when.slice(SCOPE.length);
    } else {
      row.raw = { ...row.raw, when: mapping.when };
    }
  }
  return row;
}

function transformOf(row: MappingRow): ClaimTransform | undefined {
  switch (row.transform) {
    case "none":
      return undefined;
    case "prefix":
      return { kind: { oneofKind: "prefix", prefix: row.argument } };
    case "join":
      return { kind: { oneofKind: "join", join: row.argument } };
    case "uppercase":
      return { kind: { oneofKind: "uppercase", uppercase: {} } };
    case "lowercase":
      return { kind: { oneofKind: "lowercase", lowercase: {} } };
    case "namesOnly":
      return { kind: { oneofKind: "namesOnly", namesOnly: {} } };
    case "idsOnly":
      return { kind: { oneofKind: "idsOnly", idsOnly: {} } };
    case "flatten":
      return { kind: { oneofKind: "flatten", flatten: {} } };
  }
}

/** The mapping `row` asks for, as the client role calls carry it. */
export function mappingOf(row: MappingRow): ClaimMapping {
  const value = row.value.trim();
  const source =
    row.raw?.source ??
    (row.source === "literal"
      ? `literal(${row.value})`
      : row.source === "attribute"
        ? `${ATTRIBUTE}${value}`
        : `${HOLDER}${value}`);
  const scope = row.scope.trim();
  const when = row.raw?.when ?? (scope ? `${SCOPE}${scope}` : undefined);
  return {
    source,
    target: row.target.trim(),
    transform: transformOf(row),
    ...(when !== undefined ? { when } : {}),
  };
}

/**
 * Why `rows` cannot be saved, in the words shown beside the list; null when
 * nothing found here stands in the way.
 */
export function problemOf(rows: readonly MappingRow[]): string | null {
  const named = new Set<string>();
  for (const row of rows) {
    const target = row.target.trim();
    if (!target) return "Every mapping needs a claim name.";
    if (SYSTEM_TOKEN_FIELDS.includes(target)) {
      return `"${target}" is a field SID produces and cannot be mapped.`;
    }
    if (named.has(target)) {
      return `"${target}" is mapped twice: a claim has one source.`;
    }
    named.add(target);
    if (!row.raw?.source && row.source !== "literal" && !row.value.trim()) {
      return `The mapping to "${target}" needs its source.`;
    }
    if (row.transform === "prefix" && !row.argument) {
      return `The mapping to "${target}" needs the prefix to add.`;
    }
  }
  return null;
}
