import { describe, expect, it } from "vitest";
import { formatAddress } from "./address";

const ip = (...octets: number[]) => ({ value: Uint8Array.from(octets) });

describe("formatAddress", () => {
  it("shows both families as text", () => {
    expect(formatAddress(ip(203, 0, 113, 7))).toBe("203.0.113.7");
    expect(formatAddress(ip(...new Array<number>(15).fill(0), 1))).toBe("::1");
  });

  // Bug prevented: an unknown address shown as the zero address, or the zero
  // address hidden as unknown.
  it("keeps an absent address apart from the zero one", () => {
    expect(formatAddress(undefined)).toBeUndefined();
    expect(formatAddress(ip(0, 0, 0, 0))).toBe("0.0.0.0");
  });

  // Bug prevented: one malformed value breaking the whole list.
  it("names a value that is not an address", () => {
    expect(formatAddress(ip())).toBe("Unreadable address");
    expect(formatAddress(ip(1, 2, 3, 4, 5), "?")).toBe("?");
  });
});
