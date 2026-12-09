import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { AdministratorClaim } from "@structured-id/proto/sid/v1/admin/enrollment";

const mocks = vi.hoisted(() => ({
  getInstanceStatus: vi.fn(),
  createInstallationWork: vi.fn(),
}));

vi.mock("@structured-id/ui-core", () => ({ getAccountTransport: () => ({}) }));

vi.mock("@structured-id/proto/sid/v1/admin/enrollment.client", () => ({
  EnrollmentServiceClient: class {
    getInstanceStatus = mocks.getInstanceStatus;
  },
}));

vi.mock("@structured-id/proto/sid/v1/admin/admin.client", () => ({
  AdminServiceClient: class {
    createInstallationWork = mocks.createInstallationWork;
  },
}));

import { useInstallationWorkStore } from "./installationWork";

describe("the installation's local Work", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  // Only a centrally managed installation offers the step: a self-managed
  // one makes its first administrator by its claim. Bug prevented: the
  // step offered where the installation refuses it.
  it("is offered only by a centrally managed installation", async () => {
    const store = useInstallationWorkStore();
    for (const [claim, offered] of [
      [AdministratorClaim.UNAVAILABLE, true],
      [AdministratorClaim.CLAIMED, false],
      [AdministratorClaim.OPEN, false],
    ] as const) {
      mocks.getInstanceStatus.mockResolvedValueOnce({ response: { claim } });
      await store.fetchOffered();
      expect(store.offered).toBe(offered);
    }
  });

  // The step answers the enrollment context it opened for this
  // administrator, or none (the Work is another administrator's, or its
  // password is set); either way the step answered.
  it("keeps the context the step opened, or none", async () => {
    const store = useInstallationWorkStore();
    mocks.createInstallationWork.mockResolvedValueOnce({
      response: { enrollment: { expiresIn: 900n, browserCsrf: "csrf-w" } },
    });
    await store.create();
    expect(mocks.createInstallationWork).toHaveBeenCalledWith({});
    expect(store.enrollment).toEqual({
      expiresIn: 900n,
      browserCsrf: "csrf-w",
    });
    expect(store.answered).toBe(true);

    mocks.createInstallationWork.mockResolvedValueOnce({ response: {} });
    await store.create();
    expect(store.enrollment).toBeNull();
    expect(store.answered).toBe(true);
  });

  // A refused step leaves no context and says why.
  it("reports a refused step", async () => {
    const store = useInstallationWorkStore();
    mocks.createInstallationWork.mockRejectedValueOnce(new Error("denied"));
    await store.create();
    expect(store.enrollment).toBeNull();
    expect(store.answered).toBe(false);
    expect(store.error).toBe("denied");
    expect(store.busy).toBe(false);
  });
});
