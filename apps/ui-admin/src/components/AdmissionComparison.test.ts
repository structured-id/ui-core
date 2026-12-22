import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import {
  AdmissionComparisonReason,
  type AdmissionComparison as Comparison,
} from "@structured-id/proto/sid/v1/admin/settings";
import AdmissionComparison from "./AdmissionComparison.vue";

const ROOT = "https://login.sid.example.com/i/0123456789abcdef";
const SECOND = "https://login.sid.example.com/i/fedcba9876543210";
// 0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d01
const ACME = Uint8Array.from([
  0x01, 0x92, 0xf3, 0xa4, 0x7c, 0x1e, 0x7b, 0x2a, 0x9d, 0x4e, 0x3f, 0x5a, 0x6b,
  0x7c, 0x8d, 0x01,
]);

const stubs = {
  QBanner: { template: "<div><slot /><slot name='action' /></div>" },
  QBtn: {
    props: ["label", "disable", "loading"],
    emits: ["click"],
    template:
      '<button class="q-btn" :disabled="disable" @click="$emit(\'click\')">{{ label }}</button>',
  },
  QList: { template: "<div><slot /></div>" },
  QItem: { template: "<div><slot /></div>" },
  QItemSection: { template: "<div><slot /></div>" },
  QItemLabel: { template: "<div><slot /></div>" },
};

function mountComparison(comparison: Comparison, disable = false) {
  return mount(AdmissionComparison, {
    props: { comparison, disable },
    global: { stubs },
  });
}

describe("AdmissionComparison", () => {
  // A recovered site shows the platform's record per address, a statement
  // and a confirmed absence apart, and confirms only on the explicit button.
  // Bug prevented: an absent statement read as "accepts nobody", or the
  // comparison confirmed by some other action.
  it("shows the platform's record per address and confirms on request", async () => {
    const w = mountComparison({
      reason: AdmissionComparisonReason.RECOVERED,
      entries: [
        {
          mount: ROOT,
          accepted: {
            revision: 7n,
            allowPersonalProfiles: true,
            allowForeignCorporateProfiles: true,
            admittedSourceOrganizations: [{ value: ACME }] as never,
          },
        },
        { mount: SECOND },
      ],
    });
    expect(w.get('[data-test="admission-comparison-reason"]').text()).toContain(
      "closed until you confirm",
    );
    const entries = w.findAll('[data-test="admission-comparison-entry"]');
    expect(entries).toHaveLength(2);
    expect(entries[0]!.text()).toContain(ROOT);
    expect(entries[0]!.text()).toContain(
      "Revision 7: accepts Personal profiles; Corporate profiles of 0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d01",
    );
    expect(
      entries[1]!.find('[data-test="admission-comparison-none"]').exists(),
    ).toBe(true);

    await w.get('[data-test="confirm-comparison"]').trigger("click");
    expect(w.emitted("confirm")).toHaveLength(1);
  });

  // Listed organizations count only while Corporate profiles from other
  // organizations are accepted, as in the settings form.
  it("reads a list without the Corporate switch as accepting nobody", () => {
    const w = mountComparison({
      reason: AdmissionComparisonReason.NOT_ACCEPTED,
      entries: [
        {
          mount: ROOT,
          accepted: {
            revision: 3n,
            allowPersonalProfiles: false,
            allowForeignCorporateProfiles: false,
            admittedSourceOrganizations: [{ value: ACME }] as never,
          },
        },
      ],
    });
    expect(w.get('[data-test="admission-comparison-accepted"]').text()).toBe(
      "Revision 3: accepts nobody",
    );
    expect(w.get('[data-test="admission-comparison-reason"]').text()).toContain(
      "did not accept",
    );
  });

  // Without the platform's record nothing can be confirmed; the card says
  // what is missing. Bug prevented: a confirmation sent while the server can
  // only refuse it, or settings confirmed without any comparison.
  it("cannot confirm before the platform's record is brought", async () => {
    const w = mountComparison({
      reason: AdmissionComparisonReason.RECOVERED,
      entries: [],
    });
    expect(
      w.find('[data-test="admission-comparison-no-record"]').exists(),
    ).toBe(true);
    const confirm = w.get('[data-test="confirm-comparison"]');
    expect(confirm.attributes("disabled")).toBeDefined();
  });

  // Settings that may be outdated decide nothing, a confirmation included.
  it("disables confirmation while the settings shown may be outdated", () => {
    const w = mountComparison(
      {
        reason: AdmissionComparisonReason.RECOVERED,
        entries: [{ mount: ROOT }],
      },
      true,
    );
    expect(
      w.get('[data-test="confirm-comparison"]').attributes("disabled"),
    ).toBeDefined();
  });
});
