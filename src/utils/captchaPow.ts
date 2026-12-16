/**
 * SID's own CAPTCHA: a proof of work the browser solves without a third
 * party. The issuer's challenge identifier starts with a hex prefix; a
 * solution is a nonce such that SHA-256 of the prefix followed by the nonce,
 * both as text, has at least `difficulty` leading zero bits.
 */
import { sha256 } from "@noble/hashes/sha2.js";

/** Hashes tried between handing the page back to the browser. */
const BATCH = 4096;

/** The number of leading zero bits of `digest`. */
export function leadingZeroBits(digest: Uint8Array): number {
  let bits = 0;
  for (const byte of digest) {
    if (byte === 0) {
      bits += 8;
      continue;
    }
    return bits + Math.clz32(byte) - 24;
  }
  return bits;
}

/**
 * A nonce solving the SID proof of work `challengeId` asks with
 * `difficulty`. The work runs in batches and yields between them, so the page
 * stays responsive; `signal` abandons it.
 */
export async function solveSidPow(
  challengeId: string,
  difficulty: number,
  signal?: AbortSignal,
): Promise<string> {
  const prefix = challengeId.split(":")[0];
  if (!prefix) throw new Error("The CAPTCHA challenge names no prefix");
  const encoder = new TextEncoder();
  for (let nonce = 0; ;) {
    signal?.throwIfAborted();
    for (const end = nonce + BATCH; nonce < end; nonce++) {
      const digest = sha256(encoder.encode(prefix + nonce));
      if (leadingZeroBits(digest) >= difficulty) return String(nonce);
    }
    await new Promise((resume) => setTimeout(resume, 0));
  }
}
