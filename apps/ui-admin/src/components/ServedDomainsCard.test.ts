import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { RpcError } from "@protobuf-ts/runtime-rpc";

const rpc = vi.hoisted(() => ({
  getFederationSite: vi.fn(),
  getInstallationAddresses: vi.fn(),
  updateInstallationAddresses: vi.fn(),
}));
vi.mock("@structured-id/proto/sid/v1/federation/site.client", () => ({
  FederationSiteServiceClient: class {
    getFederationSite = rpc.getFederationSite;
  },
}));
vi.mock("@structured-id/proto/sid/v1/admin/settings.client", () => ({
  FeatureServiceClient: class {},
  RealmServiceClient: class {
    getInstallationAddresses = rpc.getInstallationAddresses;
    updateInstallationAddresses = rpc.updateInstallationAddresses;
  },
}));

const notify = vi.hoisted(() => vi.fn());
vi.mock("quasar", () => ({ useQuasar: () => ({ notify }) }));
vi.mock("@structured-id/ui-core", () => ({
  getAccountTransport: () => ({}),
  refusalMessage: (e: unknown, fallback: string) =>
    e instanceof Error ? e.message : fallback,
  rpcRefusal: () => null,
}));

import ServedDomainsCard from "./ServedDomainsCard.vue";
import { useSettingsStore } from "#admin/stores/settings";
import { quasarStubs } from "#admin/test-utils/quasar-stubs";

const ONE = "https://login.sid.example.com";
const TWO = "https://login.sid.example.com/partners";
const site = (mounts: string[]) => ({ response: { site: { mounts } } });
const addresses = (servedDomains: { domain: string; mount: string }[]) => ({
  response: {
    publicUrl: `${ONE}/`,
    publicUrlOverridden: false,
    consoleUrl: `${ONE}/admin/`,
    servedDomains,
  },
});

async function mountCard() {
  const w = mount(ServedDomainsCard, {
    global: {
      stubs: {
        ...quasarStubs,
        QBtn: {
          props: ["label", "disable"],
          template: '<button :disabled="disable">{{ label }}</button>',
        },
      },
    },
  });
  await useSettingsStore().fetchAddresses();
  await flushPromises();
  return w;
}
type Card = Awaited<ReturnType<typeof mountCard>>;

const press = async (w: Card, testId: string) => {
  await w.get(`[data-test="${testId}"]`).trigger("click");
  await flushPromises();
};

/** The fields `testId` names, in order, as the card shows them. */
const fields = (w: Card, testId: string) =>
  w.findAllComponents(`[data-test="${testId}"]`) as VueWrapper[];

async function enter(w: Card, testId: string, row: number, value: string) {
  fields(w, testId)[row]!.vm.$emit("update:modelValue", value);
  await flushPromises();
}

const names = (w: Card) =>
  fields(w, "served-domain-name").map(
    (f) => (f.props() as { modelValue: string }).modelValue,
  );

describe("ServedDomainsCard", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    rpc.getFederationSite.mockResolvedValue(site([ONE, TWO]));
  });

  // The stored list is replaced whole, so the kept domains go with the new
  // one, and nothing else of the addresses is sent. Bug prevented: adding a
  // domain dropping the others, or resetting the public URL.
  it("adds a domain beside the stored ones", async () => {
    const kept = { domain: "acme.sid.example.com", mount: ONE };
    const added = { domain: "partners.sid.example.com", mount: TWO };
    rpc.getInstallationAddresses.mockResolvedValue(addresses([kept]));
    rpc.updateInstallationAddresses.mockResolvedValue(addresses([kept, added]));
    const w = await mountCard();
    expect(names(w)).toEqual([kept.domain]);

    await press(w, "add-served-domain");
    await enter(w, "served-domain-name", 1, " Partners.sid.example.com ");
    // Several addresses: none is chosen for the administrator.
    const save = w.get('[data-test="save-served-domains"]');
    expect(save.attributes("disabled")).toBeDefined();
    await enter(w, "served-domain-mount", 1, TWO);
    await press(w, "save-served-domains");
    expect(rpc.updateInstallationAddresses).toHaveBeenCalledWith({
      servedDomains: { domains: [kept, added] },
    });
    expect(names(w)).toEqual([kept.domain, added.domain]);
  });

  // Removing the last domain sends the present, empty list that removes the
  // stored ones, not an absent one that keeps them.
  it("removes the last domain", async () => {
    rpc.getInstallationAddresses.mockResolvedValue(
      addresses([{ domain: "acme.sid.example.com", mount: ONE }]),
    );
    rpc.updateInstallationAddresses.mockResolvedValue(addresses([]));
    const w = await mountCard();
    await press(w, "remove-served-domain");
    await press(w, "save-served-domains");
    expect(rpc.updateInstallationAddresses).toHaveBeenCalledWith({
      servedDomains: { domains: [] },
    });
  });

  // A refusal is shown with its reason and the edit stays to be corrected.
  it("keeps the edit when the installation refuses it", async () => {
    rpc.getInstallationAddresses.mockResolvedValue(addresses([]));
    rpc.getFederationSite.mockResolvedValue(site([ONE]));
    rpc.updateInstallationAddresses.mockRejectedValue(
      new RpcError("not a whole lowercase domain", "INVALID_ARGUMENT"),
    );
    const w = await mountCard();
    await press(w, "add-served-domain");
    // The single address is chosen at once.
    await enter(w, "served-domain-name", 0, "acme");
    await press(w, "save-served-domains");
    expect(notify).toHaveBeenCalledWith({
      type: "negative",
      message: "not a whole lowercase domain",
    });
    expect(names(w)).toEqual(["acme"]);
  });

  // Another address saved meanwhile answers the same domains: an unsaved
  // edit here is kept.
  it("keeps an unsaved edit when another address is saved", async () => {
    rpc.getInstallationAddresses.mockResolvedValue(addresses([]));
    rpc.updateInstallationAddresses.mockResolvedValue(addresses([]));
    const w = await mountCard();
    await press(w, "add-served-domain");
    await enter(w, "served-domain-name", 0, "acme.sid.example.com");
    await useSettingsStore().updateAddresses({ consoleUrl: "" });
    await flushPromises();
    expect(names(w)).toEqual(["acme.sid.example.com"]);
  });

  // Unread domains are not an empty list: saving would remove the stored ones.
  it("saves nothing before the stored domains were read", async () => {
    rpc.getInstallationAddresses.mockRejectedValue(new Error("unavailable"));
    const w = await mountCard();
    await press(w, "save-served-domains");
    expect(rpc.updateInstallationAddresses).not.toHaveBeenCalled();
  });

  // Nobody looks for users at an installation outside the federation.
  it("offers no domain to an unregistered installation", async () => {
    rpc.getInstallationAddresses.mockResolvedValue(addresses([]));
    rpc.getFederationSite.mockResolvedValue({ response: {} });
    const w = await mountCard();
    expect(w.find('[data-test="served-domains-unregistered"]').exists()).toBe(
      true,
    );
    expect(
      w.get('[data-test="add-served-domain"]').attributes("disabled"),
    ).toBeDefined();
  });
});
