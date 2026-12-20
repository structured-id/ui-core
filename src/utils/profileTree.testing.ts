/**
 * The shared vector `fixtures/profile_tree_v2.json` as tests use it: its
 * root and the opening of each of its fields with the path built from its
 * leaves.
 */
import vector from "./fixtures/profile_tree_v2.json";
import type { FieldInclusion, FieldOpening } from "./profileTree";

export function bytes(hex: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
}

/** The vector's leaves and root. */
export const VECTOR_LEAVES = vector.leaves.map(bytes);
export const VECTOR_ROOT = bytes(vector.root);

async function node(...parts: Uint8Array[]): Promise<Uint8Array<ArrayBuffer>> {
  const input = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    input.set(part, at);
    at += part.length;
  }
  return new Uint8Array(await crypto.subtle.digest("SHA-256", input));
}

/** The sibling hashes of the vector's leaf `index` up to its root. */
export async function vectorPath(
  index: number,
): Promise<Uint8Array<ArrayBuffer>[]> {
  let level = await Promise.all(
    VECTOR_LEAVES.map((leaf) => node(Uint8Array.of(0), leaf)),
  );
  const siblings: Uint8Array<ArrayBuffer>[] = [];
  let at = index;
  while (level.length > 1) {
    siblings.push(level[at ^ 1]);
    const next: Uint8Array<ArrayBuffer>[] = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(await node(Uint8Array.of(1), level[i], level[i + 1]));
    }
    level = next;
    at >>= 1;
  }
  return siblings;
}

/** The opening of the vector's field `name` at its root. */
export async function vectorOpening(name: string): Promise<FieldOpening> {
  const field = vector.fields.find((f) => f.name === name);
  if (!field) throw new Error(`the vector has no field ${name}`);
  return {
    name: field.name,
    schemaVersion: vector.schema_version,
    value: new TextEncoder().encode(field.value),
    salt: bytes(field.salt),
    leafIndex: field.leaf_index,
    siblings: await vectorPath(field.leaf_index),
  };
}

/**
 * The place of the vector's field `name` at its root, without its value or
 * salt: its leaf is the commitment.
 */
export async function vectorInclusion(name: string): Promise<FieldInclusion> {
  const field = vector.fields.find((f) => f.name === name);
  if (!field) throw new Error(`the vector has no field ${name}`);
  return {
    name: field.name,
    schemaVersion: vector.schema_version,
    commitment: VECTOR_LEAVES[field.leaf_index],
    leafIndex: field.leaf_index,
    siblings: await vectorPath(field.leaf_index),
  };
}
