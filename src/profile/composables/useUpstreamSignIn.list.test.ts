import { describe, expect, it, vi } from "vitest";
import { RpcError } from "@protobuf-ts/runtime-rpc";
import { upstreamApi } from "./useUpstreamSignIn";

const listEnabledProviders = vi.fn();

vi.mock("@structured-id/proto/sid/v1/federation/upstream.client", () => ({
  UpstreamServiceClient: class {
    listEnabledProviders = listEnabledProviders;
  },
}));

vi.mock("../../index", () => ({ getTransport: () => ({}) }));

describe("upstreamApi().list", () => {
  // An issuer that serves no upstream sign-in has no such method (a hosted
  // site on the shared host offers only its federated entry): its answer
  // UNIMPLEMENTED (gRPC status 12) says it trusts no provider, so the login
  // page forwards to the federated entry instead of reporting a failed read.
  it("reads an issuer without upstream sign-in as trusting none", async () => {
    listEnabledProviders.mockRejectedValueOnce(
      new RpcError("no such method under an issuer path", "UNIMPLEMENTED"),
    );
    await expect(upstreamApi().list()).resolves.toEqual([]);
  });

  // Any other refusal is a failed read: it says nothing about the providers.
  it("keeps every other refusal a failed read", async () => {
    listEnabledProviders.mockRejectedValueOnce(
      new RpcError("try later", "UNAVAILABLE"),
    );
    await expect(upstreamApi().list()).rejects.toThrow("try later");
  });
});
