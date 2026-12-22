import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { RpcError } from "@protobuf-ts/runtime-rpc";

const rpc = vi.hoisted(() => ({
  getFederationSite: vi.fn(),
  signSiteAdmission: vi.fn(),
}));
vi.mock("@structured-id/proto/sid/v1/federation/site.client", () => ({
  FederationSiteServiceClient: class {
    getFederationSite = rpc.getFederationSite;
    signSiteAdmission = rpc.signSiteAdmission;
  },
}));

const quasar = vi.hoisted(() => ({
  notify: vi.fn(),
  copyToClipboard: vi.fn(),
}));
vi.mock("quasar", () => ({
  useQuasar: () => ({ notify: quasar.notify }),
  copyToClipboard: quasar.copyToClipboard,
}));
vi.mock("@structured-id/ui-core", () => ({
  getAccountTransport: () => ({}),
  refusalMessage: (e: unknown, fallback: string) =>
    e instanceof Error ? e.message : fallback,
}));

import SiteAdmissionCard from "./SiteAdmissionCard.vue";
import { quasarStubs } from "#admin/test-utils/quasar-stubs";

const ONE = "https://id.sid.example.com";
const TWO = "https://id.sid.example.com/partners";
const site = (mounts: string[]) => ({
  response: {
    site: {
      organization: { value: new Uint8Array(16) },
      site: "0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d9e",
      mounts,
    },
  },
});
/** A signed admission as the installation answers it: the JWS text's bytes. */
const signed = (mount: string) =>
  `{"payload":"${btoa(JSON.stringify({ mount }))}","signatures":[]}`;
const answer = (mount: string) => ({
  response: { statement: new TextEncoder().encode(signed(mount)) },
});

const stubs = {
  ...quasarStubs,
  QSkeleton: { template: "<i class='skeleton' />" },
  QBtn: {
    props: ["label", "disable", "loading"],
    emits: ["click"],
    template:
      '<button :disabled="disable" @click="$emit(\'click\')">{{ label }}</button>',
  },
  QSelect: {
    props: ["modelValue", "options"],
    emits: ["update:modelValue"],
    template: `<select :value="modelValue"
      @change="$emit('update:modelValue', $event.target.value)">
      <option value=""></option>
      <option v-for="o in options" :key="o" :value="o">{{ o }}</option>
    </select>`,
  },
  QInput: {
    props: ["modelValue", "label"],
    template: '<textarea :aria-label="label" :value="modelValue" />',
  },
};

async function mountCard() {
  const w = mount(SiteAdmissionCard, { global: { stubs } });
  await flushPromises();
  return w;
}

function button(w: ReturnType<typeof mount>, label: string) {
  return w.findAll("button").find((b) => b.text() === label)!;
}

describe("SiteAdmissionCard", () => {
  beforeEach(() => vi.clearAllMocks());

  // A site with one sign-in address names it at once and signs for exactly
  // it; the statement is handed over as the installation signed it, text
  // unchanged. Bug prevented: an admission for an address the administrator
  // never saw, or a re-encoded one the other console cannot read.
  it("signs for the single address and copies the statement as signed", async () => {
    rpc.getFederationSite.mockResolvedValue(site([ONE]));
    rpc.signSiteAdmission.mockResolvedValue(answer(ONE));
    const w = await mountCard();
    expect(w.find('[data-test="site-admission-mount"]').text()).toContain(ONE);
    expect(w.find('[data-test="copy-site-admission"]').exists()).toBe(false);

    await button(w, "Create admission").trigger("click");
    await flushPromises();
    expect(rpc.signSiteAdmission).toHaveBeenCalledWith({ mount: ONE });
    const shown = w.find('[data-test="site-admission-statement"] textarea');
    expect(shown.attributes("aria-label")).toBe(`Signed admission for ${ONE}`);
    expect((shown.element as HTMLTextAreaElement).value).toBe(signed(ONE));

    await button(w, "Copy").trigger("click");
    expect(quasar.copyToClipboard).toHaveBeenCalledWith(signed(ONE));
  });

  // Several addresses: nothing is signed until one is chosen, the chosen one
  // is the one signed, and a statement for one address is not left on show
  // once another is chosen.
  it("signs for the chosen one of several addresses only", async () => {
    rpc.getFederationSite.mockResolvedValue(site([ONE, TWO]));
    rpc.signSiteAdmission.mockImplementation(async ({ mount }) =>
      answer(mount),
    );
    const w = await mountCard();
    expect(button(w, "Create admission").attributes("disabled")).toBeDefined();

    await w.find("select").setValue(TWO);
    await button(w, "Create admission").trigger("click");
    await flushPromises();
    expect(rpc.signSiteAdmission).toHaveBeenCalledWith({ mount: TWO });
    expect(w.find('[data-test="site-admission-statement"]').exists()).toBe(
      true,
    );

    await w.find("select").setValue(ONE);
    await flushPromises();
    expect(w.find('[data-test="site-admission-statement"]').exists()).toBe(
      false,
    );
    expect(w.find('[data-test="copy-site-admission"]').exists()).toBe(false);
  });

  // An installation the platform has not registered has no admission: the
  // card says why and offers no action.
  it("explains that an unregistered installation has no admission", async () => {
    rpc.getFederationSite.mockResolvedValue({ response: {} });
    const w = await mountCard();
    expect(w.find('[data-test="site-admission-unregistered"]').exists()).toBe(
      true,
    );
    expect(w.find('[data-test="sign-site-admission"]').exists()).toBe(false);
  });

  // A site that cannot be read (its certificate withdrawn) shows the
  // installation's reason and offers no action.
  it("shows why the site cannot be read", async () => {
    rpc.getFederationSite.mockRejectedValue(
      new RpcError("the site certificate was withdrawn", "FAILED_PRECONDITION"),
    );
    const w = await mountCard();
    expect(
      w.find('[data-test="site-admission-site-failure"]').text(),
    ).toContain("the site certificate was withdrawn");
    expect(w.find('[data-test="sign-site-admission"]').exists()).toBe(false);
  });

  // A refused signing shows the reason and keeps no earlier statement on
  // show, so nothing stale can be copied.
  it("shows a refused signing and keeps no earlier statement", async () => {
    rpc.getFederationSite.mockResolvedValue(site([ONE]));
    rpc.signSiteAdmission
      .mockResolvedValueOnce(answer(ONE))
      .mockRejectedValueOnce(
        new RpcError("not enrolled", "FAILED_PRECONDITION"),
      );
    const w = await mountCard();
    await button(w, "Create admission").trigger("click");
    await flushPromises();
    await button(w, "Create admission").trigger("click");
    await flushPromises();
    expect(
      w.find('[data-test="site-admission-sign-failure"]').text(),
    ).toContain("not enrolled");
    expect(w.find('[data-test="site-admission-statement"]').exists()).toBe(
      false,
    );
  });

  // A refusal that arrives after another address was chosen is about the
  // earlier address: it is not shown under the new one, as a late success
  // is not. Bug prevented: a refusal shown as if the chosen address failed.
  it("shows no late refusal for an address no longer chosen", async () => {
    rpc.getFederationSite.mockResolvedValue(site([ONE, TWO]));
    let refuse!: (e: unknown) => void;
    rpc.signSiteAdmission.mockReturnValueOnce(
      new Promise((_, reject) => (refuse = reject)),
    );
    const w = await mountCard();
    await w.find("select").setValue(ONE);
    await button(w, "Create admission").trigger("click");
    await w.find("select").setValue(TWO);
    refuse(new RpcError("not this address", "INVALID_ARGUMENT"));
    await flushPromises();
    expect(w.find('[data-test="site-admission-sign-failure"]').exists()).toBe(
      false,
    );
    expect(w.find('[data-test="site-admission-statement"]').exists()).toBe(
      false,
    );
  });

  // A browser that refuses the clipboard leaves the statement on show for
  // copying by hand, and says so instead of claiming it was copied.
  it("keeps the statement for manual copying when copying is refused", async () => {
    rpc.getFederationSite.mockResolvedValue(site([ONE]));
    rpc.signSiteAdmission.mockResolvedValue(answer(ONE));
    quasar.copyToClipboard.mockRejectedValueOnce(new Error("denied"));
    const w = await mountCard();
    await button(w, "Create admission").trigger("click");
    await flushPromises();
    await button(w, "Copy").trigger("click");
    await flushPromises();
    expect(quasar.notify).toHaveBeenCalledWith(
      expect.objectContaining({ type: "warning" }),
    );
    expect(quasar.notify).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "positive" }),
    );
    const shown = w.find('[data-test="site-admission-statement"] textarea');
    expect((shown.element as HTMLTextAreaElement).value).toBe(signed(ONE));
  });
});
