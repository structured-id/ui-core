import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import {
  AnomalyEvent,
  AnomalyEventLog,
} from "@structured-id/proto/sid/v1/admin/security";
import { AnomalyEventId, ProfileId } from "@structured-id/ids";

const rpc = vi.hoisted(() => ({ getAnomalyEventLog: vi.fn() }));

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
    getAnomalyEventLog = rpc.getAnomalyEventLog;
  },
}));

vi.mock("quasar", () => ({
  useQuasar: () => ({ notify: vi.fn() }),
  QBadge: { template: "<span />" },
}));

import SecurityPoliciesPage from "./SecurityPoliciesPage.vue";
import { useSecurityPoliciesStore } from "#admin/stores/securityPolicies";
import { quasarStubs } from "#admin/test-utils/quasar-stubs";

const EVENT_ONE = "0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d9e";
const EVENT_TWO = "0192f3a4-7c1f-7b2a-9d4e-3f5a6b7c8d9e";
const PROFILE = "0192f3a4-7c20-7b2a-9d4e-3f5a6b7c8d9e";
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
      AnomalyEvent.create({
        id: { value: AnomalyEventId.parse(EVENT_ONE).toBytes() },
        ruleId: "country_restriction",
        ipAddress: { value: Uint8Array.of(203, 0, 113, 7) },
        description: "country 'DE' is in the block list",
        riskScore: 80,
      }),
    ]);
    expect(page.find(DB_IP).text()).toBe("IP Geolocation by DB-IP");
    expect(page.text()).toContain("203.0.113.7");
  });

  // The log as the server's bytes carry it: identifiers are 16-byte messages.
  // Each row is keyed by its own event, not by one key they all share, and
  // names its account in the text form, or none.
  it("keys and names the events of a decoded log", async () => {
    const wire = AnomalyEventLog.toBinary({
      events: [
        AnomalyEvent.create({
          id: { value: AnomalyEventId.parse(EVENT_ONE).toBytes() },
          ruleId: "impossible_travel",
          profileId: { value: ProfileId.parse(PROFILE).toBytes() },
        }),
        AnomalyEvent.create({
          id: { value: AnomalyEventId.parse(EVENT_TWO).toBytes() },
          ruleId: "country_restriction",
        }),
      ],
      nextPageToken: "",
    });
    rpc.getAnomalyEventLog.mockResolvedValue({
      response: AnomalyEventLog.fromBinary(wire),
    });
    const page = await pageWith([]);
    await useSecurityPoliciesStore().fetchAnomalyEventLog();
    await flushPromises();

    const table = page
      .findAllComponents({ name: "QTable" })
      .find((t) => t.props("rows")?.length === 2)!;
    const key = table.props("rowKey") as (event: AnomalyEvent) => string;
    expect(table.props("rows").map(key)).toEqual([EVENT_ONE, EVENT_TWO]);
    const [named, unnamed] = table.findAll("tr");
    expect(named!.text()).toContain(PROFILE);
    expect(unnamed!.text()).toContain("—");
  });

  it("credits nothing while no event is shown", async () => {
    const page = await pageWith([]);
    expect(page.text()).toContain("No anomaly events recorded.");
    expect(page.find(DB_IP).exists()).toBe(false);
  });
});
