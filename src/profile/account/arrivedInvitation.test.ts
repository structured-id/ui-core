import { beforeEach, describe, expect, it, vi } from "vitest";

const site = vi.hoisted(() => ({ prefix: "" }));
vi.mock("./surfaces", () => ({ accountSitePrefix: () => site.prefix }));

import {
  arrivedInvitation,
  forgetInvitation,
  invitationReference,
  keepInvitation,
} from "./arrivedInvitation";

const REFERENCE = "AaLWU5txdOi7PVQQh5m7dQ";
const RD = "https://sid.example.com/oauth2/authorize?request_uri=first";
const OTHER = "https://sid.example.com/oauth2/authorize?request_uri=other";

beforeEach(() => {
  sessionStorage.clear();
  site.prefix = "";
});

describe("invitationReference", () => {
  // Only what a notice's link carries (16 bytes in base64url) is one.
  // Bug prevented: any text of the address sent on to the installation.
  it.each([
    undefined,
    null,
    "",
    "short",
    `${REFERENCE}A`,
    "AaLWU5txdOi7PVQQh5m7d/",
  ])("takes %s for none", (value) =>
    expect(invitationReference(value)).toBeNull(),
  );

  it("takes the reference of a notice", () => {
    expect(invitationReference(REFERENCE)).toBe(REFERENCE);
  });
});

describe("arrivedInvitation", () => {
  // The sign-in the invitation started names it, also once its page is
  // loaded again.
  it("belongs to the first sign-in after the arrival", () => {
    keepInvitation(REFERENCE);
    expect(arrivedInvitation(RD)).toBe(REFERENCE);
    expect(arrivedInvitation(RD)).toBe(REFERENCE);
  });

  // Bug prevented: a later sign-in to another application naming an old
  // invitation in place of its own.
  it("does not follow the user into another sign-in", () => {
    keepInvitation(REFERENCE);
    arrivedInvitation(RD);
    expect(arrivedInvitation(OTHER)).toBeNull();
    expect(arrivedInvitation(RD)).toBeNull();
  });

  it("waits for a sign-in that has a request", () => {
    keepInvitation(REFERENCE);
    expect(arrivedInvitation(undefined)).toBeNull();
    expect(arrivedInvitation(RD)).toBe(REFERENCE);
  });

  it("is gone once the user is signed in", () => {
    keepInvitation(REFERENCE);
    forgetInvitation();
    expect(arrivedInvitation(RD)).toBeNull();
  });

  // Two installations may share a host, each under its own path.
  it("stays with its installation", () => {
    keepInvitation(REFERENCE);
    site.prefix = "/i/aaaa";
    expect(arrivedInvitation(RD)).toBeNull();
  });

  it("reads nothing from a damaged entry", () => {
    sessionStorage.setItem("sid.invitation:", "{");
    expect(arrivedInvitation(RD)).toBeNull();
  });
});
