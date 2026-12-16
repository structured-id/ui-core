import { describe, expect, it } from "vitest";
import { sha256 } from "@noble/hashes/sha2.js";
import { leadingZeroBits, solveSidPow } from "./captchaPow";

/** The issuer's check: SHA-256 of the prefix and the nonce as text. */
function meets(prefix: string, nonce: string, difficulty: number): boolean {
  const digest = sha256(new TextEncoder().encode(prefix + nonce));
  return leadingZeroBits(digest) >= difficulty;
}

describe("SID proof of work", () => {
  // The nonce found meets the challenge's difficulty for the prefix the
  // challenge names (its first field), as the issuer checks it.
  it("finds a nonce meeting the difficulty of the challenge", async () => {
    const challenge = "00112233445566778899aabbccddeeff:12:1797000000:sig";
    const nonce = await solveSidPow(challenge, 12);
    expect(meets("00112233445566778899aabbccddeeff", nonce, 12)).toBe(true);
  });

  // Counting stops at the first set bit, across byte boundaries.
  it("counts leading zero bits", () => {
    expect(leadingZeroBits(new Uint8Array([0, 0x1f, 0xff]))).toBe(11);
    expect(leadingZeroBits(new Uint8Array([0x80]))).toBe(0);
    expect(leadingZeroBits(new Uint8Array([0, 0]))).toBe(16);
  });

  // A challenge without its prefix cannot be solved; it is refused rather
  // than worked on forever.
  it("refuses a challenge without a prefix", async () => {
    await expect(solveSidPow("", 4)).rejects.toThrow();
  });

  // The work gives the page back while it runs, and can be abandoned.
  it("stops when the page abandons it", async () => {
    const abandoned = new AbortController();
    abandoned.abort();
    await expect(
      solveSidPow("aa:40:1:sig", 40, abandoned.signal),
    ).rejects.toThrow();
  });
});
