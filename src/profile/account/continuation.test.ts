import { describe, expect, it } from "vitest";
import { withContinuation } from "./continuation";

describe("withContinuation", () => {
  // Regression: moving between sign-in and registration dropped `rd`, so a
  // registration started from an application's authorization request ended
  // in the account pages instead of back at that request.
  it("carries the authorization continuation to the next page", () => {
    const rd =
      "https://sid.example.com/oauth2/authorize?client_id=a&request_uri=urn%3Ax";
    expect(withContinuation("/account/register", { rd })).toBe(
      `/account/register?rd=${encodeURIComponent(rd)}`,
    );
  });

  // What is tested: a shared page is told which issuer it serves by the route
  // beside the request; the next page gets it too.
  // Bug prevented: a registration opened from a sign-in reading the request
  // at the shared host's root, another issuer's address.
  it("carries the issuer's route and federated entry with it", () => {
    const rd = "https://sid.example.com/oauth2/authorize?client_id=a";
    expect(
      withContinuation("/account/register", {
        rd,
        route: "/i/0123abcd",
        federated: "1",
        lang: "en",
      }),
    ).toBe(
      `/account/register?rd=${encodeURIComponent(rd)}&route=%2Fi%2F0123abcd&federated=1`,
    );
  });

  // Without a continuation the link stays bare; the page that follows it
  // validates any `rd` again before using it.
  it("leaves the link bare without one", () => {
    expect(withContinuation("/account/login", {})).toBe("/account/login");
    expect(withContinuation("/account/login", { rd: ["a", "b"] })).toBe(
      "/account/login",
    );
  });
});
