import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import type { AnomalyEvent } from "@structured-id/proto/sid/v1/admin/security";

vi.mock("@structured-id/ui-core", async (original) => ({
  ...(await original<typeof import("@structured-id/ui-core")>()),
  getAccountTransport: () => ({}),
  Timestamp: {
    toDate: (ts: { seconds: bigint }) => new Date(Number(ts.seconds) * 1000),
  },
}));

vi.mock("@structured-id/proto/sid/v1/admin/security.client", () => ({
  SecurityServiceClient: class {
    getSecurityPolicy = vi.fn().mockResolvedValue({ response: null });
    listApplicationOverrides = vi
      .fn()
      .mockResolvedValue({ response: { overrides: [] } });
  },
}));

vi.mock("quasar", () => ({
  useQuasar: () => ({ notify: vi.fn() }),
  QBadge: { template: "<span />" },
}));

import SecurityPoliciesPage from "./SecurityPoliciesPage.vue";
import { useSecurityPoliciesStore } from "#admin/stores/securityPolicies";
import { quasarStubs } from "#admin/test-utils/quasar-stubs";

const DB_IP = 'a[href="https://db-ip.com"]';

/** The page showing `events` in the anomaly log. */
async function pageWith(events: AnomalyEvent[]) {
  const pinia = createPinia();
  setActivePinia(pinia);
  useSecurityPoliciesStore().anomalyEvents = events;
  const wrapper = mount(SecurityPoliciesPage, {
    global: {
      plugins: [pinia],
      stubs: { ...quasarStubs, QOptionGroup: true },
    },
  });
  await flushPromises();
  return wrapper;
}

describe("SecurityPoliciesPage", () => {
  beforeEach(() => vi.clearAllMocks());

  // An event names the country the DB-IP database gave for its address, and
  // the database's licence asks the page showing it to link back.
  it("credits DB-IP under the anomaly events", async () => {
    const page = await pageWith([
      {
        id: "event-1",
        ruleId: "country_restriction",
        profileId: "",
        ipAddress: { value: Uint8Array.of(203, 0, 113, 7) },
        description: "country 'DE' is in the block list",
        riskScore: 80,
      } as AnomalyEvent,
    ]);
    expect(page.find(DB_IP).text()).toBe("IP Geolocation by DB-IP");
    expect(page.text()).toContain("203.0.113.7");
  });

  it("credits nothing while no event is shown", async () => {
    const page = await pageWith([]);
    expect(page.text()).toContain("No anomaly events recorded.");
    expect(page.find(DB_IP).exists()).toBe(false);
  });
});
