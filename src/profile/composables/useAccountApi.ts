/**
 * Profile account API composable.
 *
 * The account API through the BFF (`getAccountTransport`), which adds the
 * session's Bearer token.
 * Covers: consents, activity, linked accounts, app launcher, passwordless.
 */
import { getAccountTransport } from "../../index";
import { AccountServiceClient } from "@structured-id/proto/sid/v1/account/account.client";
import {
  type ConsentInfo,
  type ClaimConsent,
  type GetConsentDetailResponse,
  type ActivityEvent,
  type ListActivityEventsResponse,
  type LinkedAccount,
  type ListLinkedAccountsResponse,
  type LinkAccountResponse,
  type ReauthenticateLinkResponse,
  type AvailableApp,
  type LaunchAppResponse,
  type PasswordlessStatus,
  type DisablePasswordlessResponse,
  type NotificationPreferences,
  ConsentStatus,
  ClaimType,
  ClaimConsentStatus,
  ActivityEventStatus,
  LinkedAccountTrustCategory,
  LinkedAccountStatus,
} from "@structured-id/proto/sid/v1/account/account";
import { Timestamp } from "@structured-id/proto/google/protobuf/timestamp";
import type { InviteDisplay } from "@structured-id/proto/sid/v1/common/types";
import { InviteId } from "@structured-id/ids";
import { authMeta } from "../auth";

function client(): AccountServiceClient {
  return new AccountServiceClient(getAccountTransport());
}

// ── Consents ──

export type { ConsentInfo, ClaimConsent, GetConsentDetailResponse };

export async function listConsents(): Promise<ConsentInfo[]> {
  const { response } = await client().listConsents({}, { meta: authMeta() });
  return response.consents;
}

export async function getConsentDetail(
  siteId: string,
): Promise<GetConsentDetailResponse> {
  const { response } = await client().getConsentDetail(
    { siteId },
    { meta: authMeta() },
  );
  return response;
}

export async function updateClaimConsent(
  siteId: string,
  claimName: string,
  grant: boolean,
): Promise<void> {
  await client().updateClaimConsent(
    { siteId, claimName, grant },
    { meta: authMeta() },
  );
}

export async function disconnectSite(siteId: string): Promise<void> {
  await client().disconnectSite({ siteId }, { meta: authMeta() });
}

// ── Activity ──

export type { ActivityEvent, ListActivityEventsResponse };

export interface ActivityFilters {
  eventTypes?: string[];
  applicationId?: string;
  statusFilter?: ActivityEventStatus;
  dateFrom?: Date;
  dateTo?: Date;
  search?: string;
  pageSize?: number;
  pageToken?: string;
}

export async function listActivityEvents(
  filters: ActivityFilters = {},
): Promise<ListActivityEventsResponse> {
  const { response } = await client().listActivityEvents(
    {
      eventTypes: filters.eventTypes ?? [],
      applicationId: filters.applicationId,
      statusFilter: filters.statusFilter,
      dateFrom: filters.dateFrom
        ? Timestamp.fromDate(filters.dateFrom)
        : undefined,
      dateTo: filters.dateTo ? Timestamp.fromDate(filters.dateTo) : undefined,
      search: filters.search,
      pageSize: filters.pageSize ?? 20,
      pageToken: filters.pageToken ?? "",
    },
    { meta: authMeta() },
  );
  return response;
}

export async function getActivityEventDetail(
  eventId: string,
): Promise<ActivityEvent> {
  const { response } = await client().getActivityEventDetail(
    { eventId },
    { meta: authMeta() },
  );
  return response;
}

export async function reportSuspiciousEvent(
  eventId: string,
  description?: string,
): Promise<void> {
  await client().reportSuspiciousEvent(
    { eventId, description },
    { meta: authMeta() },
  );
}

// ── Linked Accounts ──

export type { LinkedAccount, ListLinkedAccountsResponse };

export async function listLinkedAccounts(): Promise<ListLinkedAccountsResponse> {
  const { response } = await client().listLinkedAccounts(
    {},
    { meta: authMeta() },
  );
  return response;
}

export async function linkAccount(
  providerId: string,
  redirectUri: string,
): Promise<LinkAccountResponse> {
  const { response } = await client().linkAccount(
    { providerId, redirectUri },
    { meta: authMeta() },
  );
  return response;
}

export async function unlinkAccount(linkedAccountId: string): Promise<void> {
  await client().unlinkAccount({ linkedAccountId }, { meta: authMeta() });
}

export async function reauthenticateLink(
  linkedAccountId: string,
  redirectUri: string,
): Promise<ReauthenticateLinkResponse> {
  const { response } = await client().reauthenticateLink(
    { linkedAccountId, redirectUri },
    { meta: authMeta() },
  );
  return response;
}

// ── App Launcher ──

export type { AvailableApp, PasswordlessStatus, DisablePasswordlessResponse };

export async function listAvailableApps(): Promise<AvailableApp[]> {
  const { response } = await client().listAvailableApps(
    {},
    { meta: authMeta() },
  );
  return response.apps;
}

export async function launchApp(appId: string): Promise<LaunchAppResponse> {
  const { response } = await client().launchApp(
    { appId },
    { meta: authMeta() },
  );
  return response;
}

// ── Passwordless ──

export async function getPasswordlessStatus(): Promise<PasswordlessStatus> {
  const { response } = await client().getPasswordlessStatus(
    {},
    { meta: authMeta() },
  );
  return response;
}

export async function enablePasswordless(): Promise<void> {
  await client().enablePasswordless({}, { meta: authMeta() });
}

export async function disablePasswordless(): Promise<DisablePasswordlessResponse> {
  const { response } = await client().disablePasswordless(
    {},
    { meta: authMeta() },
  );
  return response;
}

// ── Received invitations ──

/** An invitation delivered to the user, as their account lists it. */
export interface ReceivedInvitationRef {
  id: InviteId;
  siteName: string;
  applicationName: string;
  display?: InviteDisplay;
  /** Opens it at the inviting site, which asks there what to do. */
  openUrl: string;
  /** Absent for an invitation without an end. */
  expiresAt?: Date;
}

/** Every invitation the user has received and neither ended nor dismissed. */
export async function listReceivedInvitations(): Promise<
  ReceivedInvitationRef[]
> {
  const all: ReceivedInvitationRef[] = [];
  let pageToken = "";
  do {
    const { response } = await client().listReceivedInvitations(
      { pageSize: 0, pageToken },
      { meta: authMeta() },
    );
    for (const item of response.invitations) {
      all.push({
        id: InviteId.fromWire(item.inviteId!),
        siteName: item.siteName,
        applicationName: item.applicationName,
        display: item.display,
        openUrl: item.openUrl,
        expiresAt: item.expiresAt && Timestamp.toDate(item.expiresAt),
      });
    }
    pageToken = response.nextPageToken;
  } while (pageToken);
  return all;
}

/** Take the invitation off the user's list; the inviter is told nothing. */
export async function dismissReceivedInvitation(id: InviteId): Promise<void> {
  await client().dismissReceivedInvitation(
    { inviteId: id.toWire() },
    { meta: authMeta() },
  );
}

/** The notification category of received invitations. */
const INVITATIONS = "invitations";

/** The channels of `response` invitations reach the user by; none if off. */
function channelsOf(response: NotificationPreferences): string[] {
  const held = response.categories.find((c) => c.category === INVITATIONS);
  return held?.enabled ? held.channels : [];
}

/** The channels received invitations reach the user by. */
export async function invitationChannels(): Promise<string[]> {
  const { response } = await client().getNotificationPreferences(
    {},
    { meta: authMeta() },
  );
  return channelsOf(response);
}

/**
 * Have received invitations reach the user by `channels` only, leaving every
 * other category as it is. Answers what is in force then.
 */
export async function setInvitationChannels(
  channels: string[],
): Promise<string[]> {
  const { response } = await client().updateNotificationPreferences(
    {
      categories: [
        { category: INVITATIONS, enabled: true, channels, mandatory: false },
      ],
    },
    { meta: authMeta() },
  );
  return channelsOf(response);
}

// Re-export enums
export {
  ConsentStatus,
  ClaimType,
  ClaimConsentStatus,
  ActivityEventStatus,
  LinkedAccountTrustCategory,
  LinkedAccountStatus,
};
