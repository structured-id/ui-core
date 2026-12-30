import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { SessionId } from "@structured-id/ids";
import {
  ApplicationSessionState,
  ApplicationTermination,
} from "@structured-id/proto/sid/v1/authn/reported_session";
import { Timestamp } from "@structured-id/proto/google/protobuf/timestamp";
import SessionList from "./SessionList.vue";
import type { ReportedSession, Session } from "../composables/useIdentityApi";

const passthrough = { template: "<div><slot /></div>" };
const stubs = {
  "q-banner": passthrough,
  "q-spinner-dots": { template: "<i />" },
  "q-list": passthrough,
  "q-item": passthrough,
  "q-item-section": passthrough,
  "q-item-label": passthrough,
  "q-icon": { template: "<i />" },
  "q-badge": { props: ["label"], template: "<b>{{ label }}</b>" },
  "q-btn": { template: "<button />" },
};

const LIVE = SessionId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d31");
const ENDED = SessionId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d32");

function session(id: SessionId): Session {
  return { id, userAgent: "Mozilla/5.0 Chrome" } as Session;
}

function report(
  sessionId: SessionId,
  ref: string,
  state: ApplicationSessionState,
  termination: ApplicationTermination,
): ReportedSession {
  return {
    sessionId,
    clientId: "notes-app",
    applicationSession: ref,
    state,
    termination,
    // Observed two hours ago, its report received just now: a late report.
    observedAt: Timestamp.fromDate(new Date(Date.now() - 2 * 3_600_000)),
    receivedAt: Timestamp.fromDate(new Date()),
  } as ReportedSession;
}

function shown(sessions: Session[], applicationSessions: ReportedSession[]) {
  return mount(SessionList, {
    props: {
      sessions,
      applicationSessions,
      loading: false,
      error: null,
      revoking: null,
    },
    global: { stubs },
  });
}

describe("SessionList", () => {
  // What is tested: a site's report is shown under the session it was
  // reported in, naming the site, its state with when the site observed it,
  // and apart from that when the report arrived.
  // Bug prevented: the page dropped what sites reported, so the user could
  // not see which sites hold a session; or a late report read as a fresh
  // observation.
  it("shows a site's report under its session", () => {
    const w = shown(
      [session(LIVE)],
      [
        report(
          LIVE,
          "local-1",
          ApplicationSessionState.SIGNED_IN,
          ApplicationTermination.NONE,
        ),
      ],
    );
    const rows = w.findAll('[data-test="reported-session"]');
    expect(rows).toHaveLength(1);
    expect(rows[0].text()).toContain("notes-app");
    expect(rows[0].text()).toContain("Signed in at the site");
    expect(rows[0].text()).toContain("observed 2h ago");
    expect(rows[0].text()).toContain("report received just now");
    expect(rows[0].text()).not.toContain("sign-out");
    expect(w.find('[data-test="ended-session-reports"]').exists()).toBe(false);
  });

  // What is tested: a report under a session the issuer ended stays visible
  // without its session row, with the site's termination as known: not
  // confirmed is never shown as confirmed.
  // Bug prevented: ending a session hid the sites that may still hold it,
  // or the page implied they had signed out.
  it("keeps reports of an ended session, with the termination as known", () => {
    const w = shown(
      [],
      [
        report(
          ENDED,
          "local-2",
          ApplicationSessionState.SIGNED_IN,
          ApplicationTermination.UNCONFIRMED,
        ),
        report(
          ENDED,
          "local-3",
          ApplicationSessionState.SIGNED_IN,
          ApplicationTermination.PENDING,
        ),
      ],
    );
    expect(w.text()).not.toContain("No active sessions");
    const ended = w.find('[data-test="ended-session-reports"]');
    expect(ended.exists()).toBe(true);
    const text = ended.text();
    expect(text).toContain("The site did not confirm the sign-out");
    // Pending includes a sign-out not yet attempted: no delivery is claimed.
    expect(text).toContain("Awaiting sign-out confirmation");
    expect(text).not.toContain("sent");
    expect(text).not.toContain("confirmed the sign-out");
  });

  // What is tested: a site's confirmation is shown only as the issuer
  // received it.
  it("shows a confirmed termination", () => {
    const w = shown(
      [],
      [
        report(
          ENDED,
          "local-4",
          ApplicationSessionState.SIGNED_OUT,
          ApplicationTermination.CONFIRMED,
        ),
      ],
    );
    expect(w.text()).toContain("Signed out at the site");
    expect(w.text()).toContain("The site confirmed the sign-out");
  });

  // What is tested: a session shows the address it was opened from as text,
  // and none when none was recorded.
  // Bug prevented: the address's bytes shown as an object, or an unknown
  // address shown as a blank one.
  it("shows a recorded address as text", () => {
    const recorded = {
      ...session(LIVE),
      ipAddress: { value: Uint8Array.of(203, 0, 113, 7) },
    };
    const w = shown([recorded, session(ENDED)], []);
    const addresses = w.findAll('[data-test="session-address"]');
    expect(addresses.map((a) => a.text())).toEqual(["203.0.113.7"]);
  });

  it("says there is nothing when nothing is listed or reported", () => {
    expect(shown([], []).text()).toContain("No active sessions");
  });
});
