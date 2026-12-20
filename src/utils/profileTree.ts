/**
 * The check the holder's page makes before it presents a field value to a
 * federation site: the value's opening leads to the root of the Profile
 * version it is presented from. It hashes the same bytes as the owner's tree;
 * the shared vector `fixtures/profile_tree_v2.json` holds both to it.
 *
 * ```text
 * leaf  = SHA-256(ASCII("StructuredID-ProfileField-v1") || 0x00
 *                 || LP(schema_version) || LP(name) || LP(salt) || LP(value))
 * node  = SHA-256(0x00 || leaf)              (RFC 6962 §2.1)
 * inner = SHA-256(0x01 || left || right)
 * ```
 *
 * `LP(x)` is the four-byte big-endian length of `x`, then `x`. Along a path
 * the low bit of the remaining index says which side the current node is on
 * (zero: left).
 */

const FIELD_LABEL = new TextEncoder().encode("StructuredID-ProfileField-v1");

/** The fewest leaves a Profile tree has. */
export const MIN_LEAVES = 16;
/** The depth of the shallowest tree: at least {@link MIN_LEAVES} leaves. */
const MIN_DEPTH = 4;
/** The deepest tree a path is accepted for: a leaf count fits in a U32. */
const MAX_DEPTH = 31;
/** The length of a field's salt and of every hash. */
const HASH_LEN = 32;

/** One field value opened at a root, as the issuer's review gives it. */
export interface FieldOpening {
  name: string;
  schemaVersion: string;
  value: Uint8Array;
  salt: Uint8Array;
  leafIndex: number;
  siblings: Uint8Array[];
}

async function sha256(...parts: Uint8Array[]): Promise<Uint8Array> {
  const length = parts.reduce((n, p) => n + p.length, 0);
  const input = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    input.set(part, at);
    at += part.length;
  }
  return new Uint8Array(await crypto.subtle.digest("SHA-256", input));
}

function lp(x: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + x.length);
  new DataView(out.buffer).setUint32(0, x.length);
  out.set(x, 4);
  return out;
}

function equal(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/**
 * The leaf committing to the field `name` of `schemaVersion` holding `value`
 * (its canonical bytes) under `salt`; none for a salt that is not 32 bytes.
 */
export async function fieldLeaf(
  schemaVersion: string,
  name: string,
  salt: Uint8Array,
  value: Uint8Array,
): Promise<Uint8Array | null> {
  if (salt.length !== HASH_LEN) return null;
  const text = new TextEncoder();
  return sha256(
    FIELD_LABEL,
    Uint8Array.of(0x00),
    lp(text.encode(schemaVersion)),
    lp(text.encode(name)),
    lp(salt),
    lp(value),
  );
}

/** The tree node over `leaf` (RFC 6962 §2.1). */
export function leafNode(leaf: Uint8Array): Promise<Uint8Array> {
  return sha256(Uint8Array.of(0x00), leaf);
}

/** The tree node over `left` and `right` (RFC 6962 §2.1). */
export function innerNode(
  left: Uint8Array,
  right: Uint8Array,
): Promise<Uint8Array> {
  return sha256(Uint8Array.of(0x01), left, right);
}

/**
 * Whether `leaf` is the leaf at `index` of the tree whose root is `root`, by
 * the sibling hashes `siblings` from the leaf up. The path's length is the
 * tree's depth, with `index` inside the tree it states, and every hash is 32
 * bytes.
 */
export async function included(
  root: Uint8Array,
  leaf: Uint8Array,
  index: number,
  siblings: Uint8Array[],
): Promise<boolean> {
  const depth = siblings.length;
  if (depth < MIN_DEPTH || depth > MAX_DEPTH) return false;
  if (!Number.isInteger(index) || index < 0 || index >= 2 ** depth) {
    return false;
  }
  if (leaf.length !== HASH_LEN || siblings.some((s) => s.length !== HASH_LEN)) {
    return false;
  }
  let node = await leafNode(leaf);
  let at = index;
  for (const sibling of siblings) {
    node =
      at % 2 === 0
        ? await innerNode(node, sibling)
        : await innerNode(sibling, node);
    at = Math.floor(at / 2);
  }
  return equal(node, root);
}

/**
 * A field's place at a root without its value or salt, as the issuer's
 * review gives a confirmation that is presented alone: its commitment is the
 * leaf itself.
 */
export interface FieldInclusion {
  name: string;
  schemaVersion: string;
  commitment: Uint8Array;
  leafIndex: number;
  siblings: Uint8Array[];
}

/** Whether `inclusion` places its commitment at `root` by its path. */
export function placedAt(
  root: Uint8Array,
  inclusion: FieldInclusion,
): Promise<boolean> {
  return included(
    root,
    inclusion.commitment,
    inclusion.leafIndex,
    inclusion.siblings,
  );
}

/** Whether `opening` opens its value at `root`: its leaf, computed here, and its path. */
export async function opensAt(
  root: Uint8Array,
  opening: FieldOpening,
): Promise<boolean> {
  const leaf = await fieldLeaf(
    opening.schemaVersion,
    opening.name,
    opening.salt,
    opening.value,
  );
  if (leaf === null) return false;
  return included(root, leaf, opening.leafIndex, opening.siblings);
}
