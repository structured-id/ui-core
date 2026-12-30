<template>
  <div>
    <q-banner v-if="error" class="bg-negative text-white q-mb-md" rounded dense>
      {{ error }}
    </q-banner>

    <div v-if="loading" class="text-center q-pa-lg">
      <q-spinner-dots size="32px" color="primary" />
    </div>

    <template v-else-if="sessions.length > 0 || orphaned.length > 0">
      <q-list v-if="sessions.length > 0" separator>
        <template v-for="session in sessions" :key="session.id.toString()">
          <q-item>
            <q-item-section avatar>
              <q-icon :name="deviceIcon(session.userAgent)" size="sm" />
            </q-item-section>
            <q-item-section>
              <q-item-label>
                {{ parseUserAgent(session.userAgent) }}
                <q-badge
                  v-if="isCurrentSession(session)"
                  color="positive"
                  label="Current"
                  class="q-ml-sm"
                />
              </q-item-label>
              <q-item-label caption>
                <span v-if="session.ipAddress" data-test="session-address">{{
                  formatAddress(session.ipAddress)
                }}</span>
                <span v-if="session.lastActivityAt">
                  &middot; {{ formatRelative(session.lastActivityAt) }}
                </span>
              </q-item-label>
            </q-item-section>
            <q-item-section side>
              <q-btn
                v-if="!isCurrentSession(session)"
                flat
                dense
                color="negative"
                icon="sym_o_logout"
                :loading="revoking?.equals(session.id) ?? false"
                @click="$emit('revoke', session.id)"
              />
            </q-item-section>
          </q-item>
          <q-item
            v-for="report in reportsOf(session)"
            :key="reportKey(report)"
            data-test="reported-session"
            :inset-level="1"
            dense
          >
            <q-item-section>
              <q-item-label>{{ report.clientId }}</q-item-label>
              <q-item-label caption>{{ reportCaption(report) }}</q-item-label>
            </q-item-section>
          </q-item>
        </template>
      </q-list>

      <template v-if="orphaned.length > 0">
        <div class="text-subtitle2 q-mt-md q-mb-xs">
          Sites in sessions that have ended
        </div>
        <q-list separator data-test="ended-session-reports">
          <q-item
            v-for="report in orphaned"
            :key="reportKey(report)"
            data-test="reported-session"
            dense
          >
            <q-item-section>
              <q-item-label>{{ report.clientId }}</q-item-label>
              <q-item-label caption>{{ reportCaption(report) }}</q-item-label>
            </q-item-section>
          </q-item>
        </q-list>
      </template>
    </template>

    <div v-else class="text-center text-grey q-pa-lg">No active sessions</div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { SessionId } from "@structured-id/ids";
import { Timestamp } from "@structured-id/proto/google/protobuf/timestamp";
import {
  ApplicationSessionState,
  ApplicationTermination,
} from "@structured-id/proto/sid/v1/authn/reported_session";
import { formatAddress } from "../../utils/address";
import type { ReportedSession, Session } from "../composables/useIdentityApi";

const props = withDefaults(
  defineProps<{
    sessions: Session[];
    /** What sites reported under these and recently ended sessions. */
    applicationSessions?: ReportedSession[];
    loading: boolean;
    error: string | null;
    revoking: SessionId | null;
    currentSessionId?: SessionId;
  }>(),
  { applicationSessions: () => [] },
);

defineEmits<{
  revoke: [sessionId: SessionId];
}>();

/** The site's last reported state of its own session. */
const STATE_LABELS: Partial<Record<ApplicationSessionState, string>> = {
  [ApplicationSessionState.SIGNED_IN]: "Signed in at the site",
  [ApplicationSessionState.SIGNED_OUT]: "Signed out at the site",
};

/**
 * Whether the site applied the ending of the session. NONE (live session)
 * says nothing; only CONFIRMED claims the site signed out. PENDING includes
 * a sign-out not yet attempted, so it claims no delivery.
 */
const TERMINATION_LABELS: Partial<Record<ApplicationTermination, string>> = {
  [ApplicationTermination.PENDING]: "Awaiting sign-out confirmation",
  [ApplicationTermination.CONFIRMED]: "The site confirmed the sign-out",
  [ApplicationTermination.UNCONFIRMED]: "The site did not confirm the sign-out",
};

/** Reports whose session is no longer listed: the issuer ended it. */
const orphaned = computed(() =>
  props.applicationSessions.filter(
    (r) => !props.sessions.some((s) => s.id.equals(r.sessionId)),
  ),
);

function reportsOf(session: Session): ReportedSession[] {
  return props.applicationSessions.filter((r) =>
    r.sessionId.equals(session.id),
  );
}

function reportKey(report: ReportedSession): string {
  return `${report.sessionId.toString()}/${report.clientId}/${report.applicationSession}`;
}

/**
 * The state with when the site observed it, when its report arrived, and
 * the termination if any. The two times stay apart: a late report must not
 * read as a fresh observation.
 */
function reportCaption(report: ReportedSession): string {
  const parts = [STATE_LABELS[report.state] ?? "Reported"];
  if (report.observedAt)
    parts.push(`observed ${formatRelative(report.observedAt)}`);
  if (report.receivedAt)
    parts.push(`report received ${formatRelative(report.receivedAt)}`);
  const termination = TERMINATION_LABELS[report.termination];
  if (termination) parts.push(termination);
  return parts.join(" · ");
}

function isCurrentSession(session: Session): boolean {
  return props.currentSessionId?.equals(session.id) ?? false;
}

function deviceIcon(userAgent: string | undefined): string {
  if (!userAgent) return "sym_o_devices";
  const ua = userAgent.toLowerCase();
  if (ua.includes("mobile") || ua.includes("android") || ua.includes("iphone"))
    return "sym_o_smartphone";
  if (ua.includes("tablet") || ua.includes("ipad")) return "sym_o_tablet";
  return "sym_o_computer";
}

function parseUserAgent(userAgent: string | undefined): string {
  if (!userAgent) return "Unknown device";
  if (userAgent.includes("Chrome")) return "Chrome";
  if (userAgent.includes("Firefox")) return "Firefox";
  if (userAgent.includes("Safari")) return "Safari";
  if (userAgent.includes("Edge")) return "Edge";
  return userAgent.slice(0, 40);
}

function formatRelative(ts?: { seconds: bigint; nanos: number }): string {
  if (!ts) return "";
  const date = Timestamp.toDate(ts);
  const diff = Date.now() - date.getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
</script>
