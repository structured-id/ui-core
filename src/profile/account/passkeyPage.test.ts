import { describe, expect, it, vi } from "vitest";

vi.mock("../index", () => ({ useSignInOffer: vi.fn() }));

import { passkeyPageAddress } from "./passkeyPage";

const PAGE = "https://login.example.com/account/register";
const RD =
  "https://login.example.com/oauth2/authorize?client_id=a&request_uri=urn%3Ax";

describe("passkeyPageAddress", () => {
  // What is tested: the installation's page gets the whole sign-in, with the
  // route and federated entry its issuer named, and the invitation.
  // Bug prevented: a root-addressed issuer on a shared page losing its
  // route, so that page read the request at another issuer's address.
  it("continues the sign-in and the invitation", () => {
    const address = new URL(
      passkeyPageAddress(PAGE, {
        rd: RD,
        route: "/i/0123abcd",
        federated: "1",
        invite: "ABCD1234",
        lang: "en",
      }),
    );
    expect(address.origin + address.pathname).toBe(PAGE);
    expect(Object.fromEntries(address.searchParams)).toEqual({
      rd: RD,
      route: "/i/0123abcd",
      federated: "1",
      invite: "ABCD1234",
    });
  });

  // What is tested: a route that is no issuer route is not passed on, and an
  // invitation needs no request.
  it("passes on nothing else", () => {
    expect(
      passkeyPageAddress(PAGE, { rd: RD, route: "https://evil.example.net" }),
    ).toBe(`${PAGE}?rd=${encodeURIComponent(RD)}`);
    expect(passkeyPageAddress(PAGE, { invite: "ABCD1234" })).toBe(
      `${PAGE}?invite=ABCD1234`,
    );
    expect(passkeyPageAddress(PAGE, {})).toBe(PAGE);
  });
});
