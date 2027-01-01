import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { ProjectId } from "@structured-id/ids";

const mocks = vi.hoisted(() => ({
  listApplications: vi.fn(),
  listProjects: vi.fn(),
}));

vi.mock("@structured-id/ui-core", () => ({ getAccountTransport: () => ({}) }));

vi.mock("@structured-id/proto/sid/v1/projects/projects.client", () => ({
  ProjectServiceClient: class {
    listApplications = mocks.listApplications;
    listProjects = mocks.listProjects;
  },
}));

import { useApplicationsStore } from "./applications";

describe("applications store", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  // Regression: only the first page was kept, and the list page searches
  // and pages locally, so applications past it could not be administered.
  it("reads every page of the project's applications", async () => {
    mocks.listApplications
      .mockResolvedValueOnce({
        response: { applications: [{ name: "a" }], nextPageToken: "t1" },
      })
      .mockResolvedValueOnce({
        response: { applications: [{ name: "b" }], nextPageToken: "" },
      });
    const store = useApplicationsStore();

    await store.fetchApplications(ProjectId.system());

    expect(
      mocks.listApplications.mock.calls.map((c) => c[0].pageToken),
    ).toEqual(["", "t1"]);
    expect(store.applications.map((a) => a.name)).toEqual(["a", "b"]);
  });

  // An invite may be for an application of any project of the installation.
  // Bug prevented: only the system project's first hundred offered, with an
  // application of another project left to the installation's own page.
  it("reads the invite targets of every project to the end", async () => {
    const SYSTEM = ProjectId.system().toWire();
    const PARTNERS = ProjectId.parse(
      "0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d02",
    ).toWire();
    const pages = { frontendUrl: "https://a.example", invitationPath: "/join" };
    mocks.listProjects
      .mockResolvedValueOnce({
        response: {
          projects: [{ id: SYSTEM, name: "System", isSystem: true }],
          nextPageToken: "p1",
        },
      })
      .mockResolvedValueOnce({
        response: {
          projects: [{ id: PARTNERS, name: "Partners", isSystem: false }],
          nextPageToken: "",
        },
      });
    mocks.listApplications.mockImplementation(({ projectId, pageToken }) =>
      Promise.resolve({
        response:
          projectId === SYSTEM
            ? {
                applications: [{ id: 1, name: "Shop", pages }],
                nextPageToken: "",
              }
            : pageToken
              ? {
                  applications: [{ id: 3, name: "Shop", pages }],
                  nextPageToken: "",
                }
              : {
                  applications: [{ id: 2, name: "Bare" }],
                  nextPageToken: "a1",
                },
      }),
    );

    expect(await useApplicationsStore().readInviteTargets()).toEqual([
      { id: 1, label: "Shop" },
      { id: 3, label: "Shop (Partners)" },
    ]);
  });
});
