import type { IpAddress } from "@structured-id/proto/sid/v1/common/types";
import {
  IpAddressError,
  ipAddressText,
  optionalIpAddress,
} from "@structured-id/proto/ip";

/**
 * The text a recorded address is shown as (dotted IPv4, RFC 5952 IPv6);
 * undefined when none was recorded, `unreadable` for a value that is not an
 * address.
 */
export function formatAddress(
  address: IpAddress | undefined,
  unreadable = "Unreadable address",
): string | undefined {
  try {
    const read = optionalIpAddress(address);
    return read && ipAddressText(read);
  } catch (e) {
    if (e instanceof IpAddressError) return unreadable;
    throw e;
  }
}
