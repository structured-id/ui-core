import { describe, expect, it } from "vitest";
import vector from "./fixtures/profile_tree_v2.json";
import { fieldLeaf, included, opensAt } from "./profileTree";
import {
  bytes,
  VECTOR_LEAVES,
  VECTOR_ROOT,
  vectorOpening,
  vectorPath,
} from "./profileTree.testing";

function hex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

describe("the Profile tree check", () => {
  // The page commits to a field exactly as the owner's tree does: each field
  // of the shared vector gives the leaf at its index. Bug prevented: the
  // holder's own value refused because the page hashes it differently.
  it("commits to each field of the shared vector as its leaf", async () => {
    for (const field of vector.fields) {
      const leaf = await fieldLeaf(
        vector.schema_version,
        field.name,
        bytes(field.salt),
        new TextEncoder().encode(field.value),
      );
      expect(leaf && hex(leaf)).toBe(vector.leaves[field.leaf_index]);
    }
  });

  // An opening of the vector's value leads to its root; the same opening
  // with another value, name, index, path or salt does not. Bug prevented:
  // the page presenting a value the issuer's version did not commit to.
  it("accepts an opening only as committed", async () => {
    for (const field of vector.fields) {
      const good = await vectorOpening(field.name);
      expect(await opensAt(VECTOR_ROOT, good)).toBe(true);
      const forged = [
        { ...good, value: new TextEncoder().encode("Mallory") },
        { ...good, name: "family_name" },
        { ...good, leafIndex: good.leafIndex + 2 },
        { ...good, siblings: good.siblings.slice(1) },
        { ...good, salt: new Uint8Array(31) },
      ];
      for (const opening of forged) {
        expect(await opensAt(VECTOR_ROOT, opening)).toBe(false);
      }
    }
  });

  // An index outside the tree the path states proves nothing.
  it("refuses an index outside the tree", async () => {
    const siblings = await vectorPath(0);
    expect(await included(VECTOR_ROOT, VECTOR_LEAVES[0], 16, siblings)).toBe(
      false,
    );
    expect(await included(VECTOR_ROOT, VECTOR_LEAVES[0], -1, siblings)).toBe(
      false,
    );
    // A leaf or a sibling that is not a 32-byte hash proves nothing either.
    expect(
      await included(VECTOR_ROOT, VECTOR_LEAVES[0].slice(1), 0, siblings),
    ).toBe(false);
    expect(
      await included(VECTOR_ROOT, VECTOR_LEAVES[0], 0, [
        siblings[0].slice(1),
        ...siblings.slice(1),
      ]),
    ).toBe(false);
  });
});
