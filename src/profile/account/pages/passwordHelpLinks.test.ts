import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, shallowMount } from "@vue/test-utils";

const api = vi.hoisted(() => ({
  getInstanceStatus: vi.fn(),
  getEnrollmentPolicy: vi.fn(),
  requestPasswordReset: vi.fn(),
}));

vi.mock("../../index", () => ({
  AdministratorClaim: { UNSPECIFIED: 0, OPEN: 1, CLAIMED: 2 },
  EnrollmentMode: { UNSPECIFIED: 0, OPEN: 1, INVITE_ONLY: 2, ADMIN_ONLY: 3 },
  SidRegistrationForm: { name: "SidRegistrationForm", template: "<form />" },
  SidPasskeyRegistration: { template: "<form />" },
  getInstanceStatus: api.getInstanceStatus,
  getEnrollmentPolicy: api.getEnrollmentPolicy,
  requestPasswordReset: api.requestPasswordReset,
  useLoginSuccess: () => ({ onLoginSuccess: vi.fn() }),
}));

vi.mock("../../../index", () => ({
  normalizePrincipal: (v: string) => ({ value: v }),
  refusalMessage: (_e: unknown, fallback: string) => fallback,
}));

vi.mock("../config", () => ({
  mailedLinkTarget: (rd: unknown) => ({ continuation: rd }),
  useAccountAuth: () => ({
    login: vi.fn(),
    register: vi.fn(),
    prewarm: vi.fn().mockResolvedValue(undefined),
  }),
}));

const query: Record<string, string> = {};
vi.mock("vue-router", () => ({
  useRoute: () => ({ query }),
  useRouter: () => ({ push: vi.fn() }),
}));

import ResetRequestPage from "./ResetRequestPage.vue";
import RegisterPage from "./RegisterPage.vue";

const RD = "https://sid.example.com/oauth2/authorize?client_id=a";
const withRd = (path: string) => `${path}?rd=${encodeURIComponent(RD)}`;

const stubs = {
  CeremonyFrame: { template: "<div><slot /></div>" },
  QCard: { template: "<div><slot /></div>" },
  QCardSection: { template: "<div><slot /></div>" },
  QCardActions: { template: "<div><slot /></div>" },
  QBanner: { template: "<div><slot /><slot name='action' /></div>" },
  QBtn: { name: "QBtn", props: ["to", "label"], template: "<a />" },
  QForm: true,
  QInput: true,
  QSkeleton: true,
};

function linkTo(w: ReturnType<typeof shallowMount>, label: string) {
  return w
    .findAllComponents({ name: "QBtn" })
    .find((b) => b.props("label") === label)
    ?.props("to");
}

// Regression: password help and the ways back to sign-in dropped `rd`, so
// signing in afterwards landed in /account instead of finishing the
// requesting application's authorization. The sign-in page's own link to
// password help is covered with that page (LoginPage.test.ts).
describe("sign-in links keep the authorization continuation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const k of Object.keys(query)) delete query[k];
    query.rd = RD;
  });

  it("from password help back to sign-in", () => {
    const w = shallowMount(ResetRequestPage, { global: { stubs } });
    expect(linkTo(w, "Back to sign-in")).toBe(withRd("/account/login"));
  });

  // The reset names the waiting request, so its link opens the page of the
  // application the user came from.
  it("from password help into the mailed link", async () => {
    const w = shallowMount(ResetRequestPage, {
      global: {
        stubs: {
          ...stubs,
          QForm: {
            name: "QForm",
            emits: ["submit"],
            template: "<form><slot /></form>",
          },
        },
      },
    });
    w.findComponent({ name: "QForm" }).vm.$emit("submit");
    await flushPromises();
    expect(api.requestPasswordReset).toHaveBeenCalledWith(expect.anything(), {
      continuation: RD,
    });
  });

  it("from a closed registration back to sign-in", async () => {
    api.getInstanceStatus.mockResolvedValue({ claim: 2 });
    api.getEnrollmentPolicy.mockResolvedValue({ mode: 3 });
    const w = shallowMount(RegisterPage, { global: { stubs } });
    await flushPromises();
    expect(linkTo(w, "Sign in")).toBe(withRd("/account/login"));
  });
});
