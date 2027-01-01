/**
 * Profile auth API composable.
 *
 * Covers: OPAQUE, MFA, step-up, WebAuthn, magic link, OAuth2, CIBA, captcha, terms.
 *
 * Two surfaces: sign-in ceremonies go to SID's sign-in surface
 * (`getTransport`), where the IdP session lives; managing the signed-in
 * user's factors from the account pages is the account API
 * (`getAccountTransport`), through the BFF.
 *
 * OPAQUE gRPC calls are here (like all other auth RPCs). The password
 * ceremonies over them (client-side crypto, proofs) live in useAuth.ts,
 * behind the injected ZkppClientApi: no dependency on the client package.
 */
import { getTransport, getAccountTransport } from "../../index";
import {
  CredentialId,
  MagicLinkId,
  OpaqueLoginId,
  OrgId,
  OtpSessionId,
  ResetSessionId,
  SessionId,
  StepUpChallengeId,
  optional,
  required,
} from "@structured-id/ids";
import { AuthServiceClient } from "@structured-id/proto/sid/v1/authn/auth.client";
import {
  SignInBranch,
  StepUpMethod,
  type OpaqueLoginStartResponse,
  type OpaqueLoginFinishResponse,
  type MfaVerifyResponse,
  type TotpEnrollmentChallenge,
  type FinishTotpEnrollmentResponse,
  type ResendSmsMfaResponse,
  type GenerateRecoveryCodesResponse,
  type VerifyOtpResponse,
  type ResendOtpResponse,
  type VerifyPhoneResponse,
  type ConfirmIdpLinkResponse,
  type ListUserOrganizationsResponse,
  type SelectOrganizationResponse,
  type GetTermsResponse,
  type AcceptTermsResponse,
  type CibaConsentResponse,
  type VerifyCaptchaResponse,
  type DynamicPrompt,
  type SubmitDynamicPromptResponse,
  type StepUpChallenge,
  type CompleteStepUpResponse,
  type DeleteMfaCredentialResponse,
  type ConfirmAccountDeletionResponse,
  type SubmitDeviceUserCodeResponse,
  type WebAuthnAuthenticationStartResponse,
  type WebAuthnAuthenticationFinishResponse,
  type WebAuthnRegistrationStartResponse,
  type WebAuthnRegistrationFinishResponse,
  type RequestMagicLinkResponse,
  type VerifyMagicLinkResponse,
  type UserOrganization,
  type RequestPasswordResetResponse,
  type VerifyPasswordResetResponse,
  type CompletePasswordResetResponse,
  type ExecutePasswordResetResponse,
  type OpaqueZkppRegistrationStartResponse,
  type OpaqueZkppRegistrationFinishResponse,
  type PasswordChangeChallengeResponse,
  type PasswordChangeExecuteResponse,
  type GetZkppPolicyResponse,
  type StartEmailRegistrationResponse,
  type ResendEmailRegistrationResponse,
  type VerifyEmailRegistrationResponse,
  type PasskeyRegistrationStartResponse,
  type PasskeyRegistrationFinishResponse,
  type SignInContext,
} from "@structured-id/proto/sid/v1/authn/auth";
import type {
  PasswordHistoryContext,
  PasswordHistoryEvaluation,
  PasswordRegistrationProof,
} from "@structured-id/proto/sid/v1/authn/password_history";
import { PasswordHistoryEvaluatorServiceClient } from "@structured-id/proto/sid/v1/authn/password_history.client";
import { ErrorReason } from "@structured-id/proto/sid/v1/common/errors";
import { authMeta } from "../auth";
import {
  completePendingSignIn,
  holdPendingSignIn,
  holdRemainingStep,
  pendingSignInMeta,
  type FirstFactorAnswer,
  type PendingSignIn,
} from "../pendingSignIn";
import { rpcRefusal } from "../../utils/rpcRefusal";
import { spendCaptchaPass } from "../captchaPass";

/**
 * Metadata of a call completing a sign-in: the caller's, and the pass of a
 * CAPTCHA this sign-in was asked for, if one was solved.
 */
function completionMeta(): Record<string, string> {
  return { ...authMeta(), ...spendCaptchaPass() };
}
import {
  endSignInStepUp,
  signInStepUpMeta,
  type StepUpOfferAnswer,
} from "../signInStepUp";

/** The history evaluator: in CE served beside the credential service. */
function evaluator(): PasswordHistoryEvaluatorServiceClient {
  return new PasswordHistoryEvaluatorServiceClient(getTransport());
}

/** The wire form of an operation id (16 UUIDv7 bytes). */
function operation(id: Uint8Array): { value: Uint8Array } {
  return { value: id };
}

/** The sign-in surface: ceremonies and the IdP session. */
function client(): AuthServiceClient {
  return new AuthServiceClient(getTransport());
}

/** The account API: the signed-in user managing their own factors. */
function account(): AuthServiceClient {
  return new AuthServiceClient(getAccountTransport());
}

/**
 * An answer with its identifier field `K` read into the typed identifier
 * `V`. Reading validates it: a malformed or missing reference the answer
 * owes fails here, not on a page.
 */
export type WithId<T, K extends keyof T, V> = Omit<T, K> & { [P in K]: V };

// ── MFA TOTP ──

/**
 * Who enrolls a factor: the signed-in user from the account pages, or the
 * pending sign-in enrolling its first factor on the sign-in surface.
 */
export type Enrolling = "account" | "sign-in";

function enrollmentClient(by: Enrolling): {
  client: AuthServiceClient;
  meta: Record<string, string>;
} {
  return by === "sign-in"
    ? { client: client(), meta: signInMeta() }
    : { client: account(), meta: authMeta() };
}

export async function startTotpEnrollment(
  by: Enrolling = "account",
): Promise<TotpEnrollmentChallenge> {
  const { client: enroller, meta } = enrollmentClient(by);
  const { response } = await enroller.startTotpEnrollment({}, { meta });
  return response;
}

export type TotpEnrollmentResult = WithId<
  FinishTotpEnrollmentResponse,
  "credentialId",
  CredentialId
>;

/**
 * Finish the TOTP enrollment with its first code. A sign-in that enrolled
 * its first factor then completes with a fresh code ({@link verifyTotp}).
 */
export async function finishTotpEnrollment(
  code: string,
  by: Enrolling = "account",
): Promise<TotpEnrollmentResult> {
  const { client: enroller, meta } = enrollmentClient(by);
  const { response } = await enroller.finishTotpEnrollment({ code }, { meta });
  return {
    ...response,
    credentialId: required(CredentialId, response.credentialId),
  };
}

/** A second factor's answer: the session once the last required step passed. */
export type MfaVerifyResult = WithId<
  MfaVerifyResponse,
  "sessionId",
  SessionId | undefined
>;

/**
 * A verification's answer. The session it names ends the pending sign-in
 * the verification completed; any failure keeps it, so the same completion
 * can be repeated.
 */
function mfaVerified(response: MfaVerifyResponse): MfaVerifyResult {
  const sessionId = optional(SessionId, response.sessionId);
  if (sessionId) {
    completePendingSignIn();
  } else if (response.enrollableFactors.length > 0) {
    // The factor is spent; what remains is the enrollment the answer names.
    holdRemainingStep({
      secondFactors: [],
      enrollableFactors: response.enrollableFactors,
    });
  }
  return { ...response, sessionId };
}

/** Metadata of a call that completes the pending sign-in, if this tab has one. */
function signInMeta(): Record<string, string> {
  return { ...authMeta(), ...pendingSignInMeta() };
}

export async function verifyTotp(code: string): Promise<MfaVerifyResult> {
  const { response } = await client().verifyTotp(
    { code },
    { meta: signInMeta() },
  );
  return mfaVerified(response);
}

// ── MFA SMS ──

export async function verifySmsMfa(code: string): Promise<MfaVerifyResult> {
  const { response } = await client().verifySmsMfa(
    { code },
    { meta: signInMeta() },
  );
  return mfaVerified(response);
}

export async function resendSmsMfa(): Promise<ResendSmsMfaResponse> {
  const { response } = await client().resendSmsMfa({}, { meta: signInMeta() });
  return response;
}

// ── MFA Recovery ──

export async function generateRecoveryCodes(): Promise<GenerateRecoveryCodesResponse> {
  const { response } = await account().generateRecoveryCodes(
    {},
    { meta: authMeta() },
  );
  return response;
}

export async function verifyRecoveryCode(
  code: string,
): Promise<MfaVerifyResult> {
  const { response } = await client().verifyRecoveryCode(
    { code },
    { meta: signInMeta() },
  );
  return mfaVerified(response);
}

// ── OTP ──

/** A verified code's answer: the provisional session, set only when verified. */
export type VerifyOtpResult = WithId<
  VerifyOtpResponse,
  "sessionId",
  SessionId | undefined
>;

/** Verify `code` of the request `otpSessionId` (RequestOtpResponse). */
export async function verifyOtp(
  code: string,
  otpSessionId: OtpSessionId,
): Promise<VerifyOtpResult> {
  const { response } = await client().verifyOtp(
    { code, otpSessionId: otpSessionId.toWire() },
    { meta: completionMeta() },
  );
  return { ...response, sessionId: optional(SessionId, response.sessionId) };
}

export async function resendOtp(
  otpSessionId: OtpSessionId,
): Promise<ResendOtpResponse> {
  const { response } = await client().resendOtp(
    { otpSessionId: otpSessionId.toWire() },
    { meta: authMeta() },
  );
  return response;
}

// ── Email/Phone verification ──

export async function resendEmailVerification(
  email?: string,
): Promise<{ maskedEmail: string; expiresIn: number }> {
  const { response } = await client().resendEmailVerification(
    { email },
    { meta: authMeta() },
  );
  return response;
}

export async function verifyPhone(code: string): Promise<VerifyPhoneResponse> {
  const { response } = await client().verifyPhone(
    { code },
    { meta: authMeta() },
  );
  return response;
}

export async function resendPhoneVerification(): Promise<{
  maskedPhone: string;
  expiresIn: number;
}> {
  const { response } = await client().resendPhoneVerification(
    {},
    { meta: authMeta() },
  );
  return response;
}

// ── WebAuthn ──

/**
 * Start a passkey sign-in for the login `principal`, or, without one, for a
 * discoverable passkey: the field is optional, and its absence (never an
 * empty login) asks the server to resolve the account from the credential.
 */
export async function webAuthnAuthenticationStart(
  principal?: string,
): Promise<WebAuthnAuthenticationStartResponse> {
  const { response } = await client().webAuthnAuthenticationStart(
    principal ? { principal } : {},
    { meta: authMeta() },
  );
  return response;
}

export type PasskeySignInResult = WithId<
  WebAuthnAuthenticationFinishResponse,
  "sessionId",
  SessionId
> & { pending: PendingSignIn | null };

/**
 * Finish a passkey sign-in with the assertion; the server finds the ceremony
 * by the challenge the assertion signs, and the account by the login the
 * start bound or the assertion's user handle, so the finish names none.
 * `pending` is the second factor the sign-in still owes, kept for its
 * completion.
 */
export async function webAuthnAuthenticationFinish(
  credential: Uint8Array,
): Promise<PasskeySignInResult> {
  const { response } = await client().webAuthnAuthenticationFinish(
    { credential },
    { meta: completionMeta() },
  );
  return {
    ...response,
    sessionId: required(SessionId, response.sessionId),
    pending: holdPendingSignIn(response),
  };
}

/**
 * Start registering a passkey: for the signed-in user from the account
 * pages, or for the pending sign-in whose policy requires the account to
 * hold one.
 */
export async function webAuthnRegistrationStart(
  label?: string,
  by: Enrolling = "account",
): Promise<WebAuthnRegistrationStartResponse> {
  const { client: enroller, meta } = enrollmentClient(by);
  const { response } = await enroller.webAuthnRegistrationStart(
    { label },
    { meta },
  );
  return response;
}

/**
 * Finish the passkey registration the pending sign-in owes. When nothing is
 * owed after it, the answer names the session (its cookie arrives with the
 * answer) and the pending sign-in ends. When the new passkey raised what the
 * sign-in must prove, the issuer refuses with STEP_UP_REQUIRED and the same
 * pending sign-in continues with an assertion of that passkey
 * ({@link requestStepUp} and {@link completeStepUp} with `"pending"`). A
 * repeat after a lost answer registers nothing more and answers the same.
 */
export async function finishSignInPasskeyRegistration(
  credential: Uint8Array,
  label?: string,
): Promise<SessionId> {
  let response: WebAuthnRegistrationFinishResponse;
  try {
    ({ response } = await client().webAuthnRegistrationFinish(
      { credential, label },
      { meta: signInMeta() },
    ));
  } catch (e) {
    // The passkey is registered; what remains is its assertion.
    if (rpcRefusal(e)?.reasonCode === ErrorReason.STEP_UP_REQUIRED) {
      holdRemainingStep({
        secondFactors: [StepUpMethod.WEBAUTHN],
        enrollableFactors: [],
      });
    }
    throw e;
  }
  const sessionId = required(SessionId, response.sessionId);
  completePendingSignIn();
  return sessionId;
}

export type PasskeyRegistrationResult = WithId<
  WebAuthnRegistrationFinishResponse,
  "credentialId",
  CredentialId
>;

export async function webAuthnRegistrationFinish(
  credential: Uint8Array,
  label?: string,
): Promise<PasskeyRegistrationResult> {
  const { response } = await account().webAuthnRegistrationFinish(
    { credential, label },
    { meta: authMeta() },
  );
  return {
    ...response,
    credentialId: required(CredentialId, response.credentialId),
  };
}

// ── Passwordless registration (email code, first passkey) ──

/**
 * The CSRF token of the confirmed registration this page holds: its context
 * cookie admits the first passkey only with it. Browser-only state, ended by
 * the passkey's commit.
 */
let registrationCsrf: string | null = null;

function registrationMeta(): Record<string, string> {
  if (registrationCsrf === null) {
    throw new Error("There is no confirmed registration to add a passkey to");
  }
  return { "x-csrf-token": registrationCsrf };
}

/** Forget the confirmed registration this page holds. */
export function endEmailRegistration(): void {
  registrationCsrf = null;
}

export type EmailRegistrationStart = WithId<
  StartEmailRegistrationResponse,
  "otpSessionId",
  OtpSessionId
>;

/**
 * Start registering `principal`, an email address; a code is mailed to it.
 * The invite code or the installation's claim token are sent when the page
 * holds them.
 */
export async function startEmailRegistration(
  principal: string,
  admission: { inviteCode?: string; claimToken?: string } = {},
): Promise<EmailRegistrationStart> {
  const { response } = await client().startEmailRegistration({
    principal,
    inviteCode: admission.inviteCode,
    claimToken: admission.claimToken,
  });
  return {
    ...response,
    otpSessionId: required(OtpSessionId, response.otpSessionId),
  };
}

/** A new code for the registration `otpSessionId` names. */
export async function resendEmailRegistration(
  otpSessionId: OtpSessionId,
): Promise<ResendEmailRegistrationResponse> {
  const { response } = await client().resendEmailRegistration({
    otpSessionId: otpSessionId.toWire(),
  });
  return response;
}

/**
 * Confirm the address with its `code`. The registration's context arrives
 * as an HttpOnly cookie; its CSRF token is kept for the passkey steps.
 */
export async function verifyEmailRegistration(
  otpSessionId: OtpSessionId,
  code: string,
): Promise<VerifyEmailRegistrationResponse> {
  const { response } = await client().verifyEmailRegistration({
    otpSessionId: otpSessionId.toWire(),
    code,
  });
  if (!response.browserCsrf) {
    throw new Error("The issuer confirmed the address without a CSRF token");
  }
  registrationCsrf = response.browserCsrf;
  return response;
}

/** Start the confirmed registration's first passkey. */
export async function passkeyRegistrationStart(
  label?: string,
): Promise<PasskeyRegistrationStartResponse> {
  const meta = registrationMeta();
  const { response } = await client().passkeyRegistrationStart(
    { label },
    { meta },
  );
  return response;
}

export type FirstPasskeyResult = WithId<
  PasskeyRegistrationFinishResponse,
  "credentialId",
  CredentialId
>;

/**
 * Commit the account with its first passkey. A failure keeps the context,
 * so the same finish can be repeated; the commit ends it. No session opens:
 * the account then signs in with the passkey.
 */
export async function passkeyRegistrationFinish(
  credential: Uint8Array,
  label?: string,
): Promise<FirstPasskeyResult> {
  const meta = registrationMeta();
  const { response } = await client().passkeyRegistrationFinish(
    { credential, label },
    { meta },
  );
  const credentialId = required(CredentialId, response.credentialId);
  endEmailRegistration();
  return { ...response, credentialId };
}

// ── Device Authorization (RFC 8628) ──

export async function submitDeviceUserCode(
  userCode: string,
  approve: boolean,
): Promise<SubmitDeviceUserCodeResponse> {
  const { response } = await client().submitDeviceUserCode(
    { userCode, approve },
    { meta: authMeta() },
  );
  return response;
}

// ── OAuth2 Consent ──

export async function oauth2Authorize(params: {
  clientId: string;
  redirectUri: string;
  responseType: string;
  scope?: string;
  state?: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  nonce?: string;
  /** Issuer of the authorization request being completed (`/i/<handle>/oauth2/authorize`). */
  issuerHandle: string;
  /** RFC 8707 resource indicators of the request; empty selects the client's default. */
  resource?: string[];
}): Promise<{ authorizationCode?: string; error?: string; state?: string }> {
  const { response } = await client().oAuth2Authorize(
    {
      clientId: params.clientId,
      redirectUri: params.redirectUri,
      responseType: params.responseType,
      scope: params.scope,
      state: params.state,
      codeChallenge: params.codeChallenge,
      codeChallengeMethod: params.codeChallengeMethod,
      nonce: params.nonce,
      issuerHandle: params.issuerHandle,
      resource: params.resource ?? [],
    },
    { meta: authMeta() },
  );
  const result = response.result;
  return {
    authorizationCode:
      result.oneofKind === "authorizationCode"
        ? result.authorizationCode
        : undefined,
    error: result.oneofKind === "error" ? result.error : undefined,
    state: response.state,
  };
}

// ── Magic Link ──

export type MagicLinkRequest = WithId<
  RequestMagicLinkResponse,
  "magicLinkId",
  MagicLinkId
>;

/**
 * Whose page a mailed link opens. Without either it is the installation's
 * own. The server resolves the page from the application's registration: a
 * request never carries an address.
 */
export interface MailedLinkTarget {
  /**
   * The OAuth client of the application whose own page opens the link. An
   * application without that page registered is refused.
   */
  clientId?: string;
  /**
   * The authorization request the page was opened for (its `rd`): the link
   * opens the requesting application's page when it registers one.
   */
  continuation?: string;
}

/** Mail a sign-in link to `principal`, opening the page of `target`. */
export async function requestMagicLink(
  principal: string,
  { clientId = "", continuation = "" }: MailedLinkTarget = {},
): Promise<MagicLinkRequest> {
  const { response } = await client().requestMagicLink(
    { principal, clientId, continuation },
    { meta: authMeta() },
  );
  return {
    ...response,
    magicLinkId: required(MagicLinkId, response.magicLinkId),
  };
}

export type MagicLinkSignInResult = WithId<
  VerifyMagicLinkResponse,
  "sessionId",
  SessionId
>;

/**
 * Verify the magic link `magicLinkId` with its `token`; the page reads both
 * from the link (`MagicLinkId.parse` of its text form).
 */
export async function verifyMagicLink(
  magicLinkId: MagicLinkId,
  token: string,
): Promise<MagicLinkSignInResult> {
  const { response } = await client().verifyMagicLink(
    { magicLinkId: magicLinkId.toWire(), token },
    { meta: completionMeta() },
  );
  return { ...response, sessionId: required(SessionId, response.sessionId) };
}

// ── IdP Link ──

export async function confirmIdpLink(
  linkToken: string,
  confirm: boolean,
): Promise<ConfirmIdpLinkResponse> {
  const { response } = await client().confirmIdpLink(
    { linkToken, confirm },
    { meta: authMeta() },
  );
  return response;
}

// ── Organization Selector ──

/** An organization the sign-in may continue in, named by its typed id. */
export type UserOrganizationRef = WithId<UserOrganization, "id", OrgId>;

/** The organizations the signed-in user may continue in. */
export async function listUserOrganizations(): Promise<UserOrganizationRef[]> {
  const { response } = await client().listUserOrganizations(
    {},
    { meta: authMeta() },
  );
  return response.organizations.map((organization) => ({
    ...organization,
    id: required(OrgId, organization.id),
  }));
}

export async function selectOrganization(
  organizationId: OrgId,
): Promise<SelectOrganizationResponse> {
  const { response } = await client().selectOrganization(
    { organizationId: organizationId.toWire() },
    { meta: authMeta() },
  );
  return response;
}

// ── Terms ──

export async function getTerms(
  version?: string,
  locale?: string,
): Promise<GetTermsResponse> {
  const { response } = await client().getTerms(
    { version, locale },
    { meta: authMeta() },
  );
  return response;
}

export async function acceptTerms(
  version: string,
): Promise<AcceptTermsResponse> {
  const { response } = await client().acceptTerms(
    { version },
    { meta: authMeta() },
  );
  return response;
}

// ── CIBA ──

export async function approveCiba(
  authReqId: string,
): Promise<CibaConsentResponse> {
  const { response } = await client().approveCiba(
    { authReqId },
    { meta: authMeta() },
  );
  return response;
}

export async function denyCiba(
  authReqId: string,
  reason?: string,
): Promise<CibaConsentResponse> {
  const { response } = await client().denyCiba(
    { authReqId, reason },
    { meta: authMeta() },
  );
  return response;
}

// ── Captcha ──

export async function verifyCaptcha(
  challengeId: string,
  token: string,
): Promise<VerifyCaptchaResponse> {
  const { response } = await client().verifyCaptcha(
    { challengeId, token },
    { meta: authMeta() },
  );
  return response;
}

// ── Dynamic Prompt ──

export async function getDynamicPrompt(
  promptId: string,
): Promise<DynamicPrompt> {
  const { response } = await client().getDynamicPrompt(
    { promptId },
    { meta: authMeta() },
  );
  return response;
}

export async function submitDynamicPrompt(
  promptId: string,
  values: Record<string, string>,
): Promise<SubmitDynamicPromptResponse> {
  const { response } = await client().submitDynamicPrompt(
    { promptId, values },
    { meta: authMeta() },
  );
  return response;
}

// ── Sign-in context ──

/** What the addressed issuer confirmed about a continuation (`rd`). */
export interface SignInContextAnswer {
  /** The issuer's canonical URL. */
  issuer: string;
  /** The requesting client's display name; empty when it has none. */
  clientName: string;
  /** The step-up of the browser's live session at that issuer. */
  stepUp?: StepUpOfferAnswer;
  /**
   * The sign-in pending there for this request: the factors that complete
   * it, or the registration it owes. No session stands yet, so it is
   * completed as any pending sign-in is, never stepped up.
   */
  pending?: FirstFactorAnswer;
  /** The issuer admits its local sign-in for this request now. */
  local: boolean;
  /** The issuer admits its federated entry for this request now. */
  federation: boolean;
  /**
   * The requesting application's own registration page; without one a user
   * without an account registers on the installation's. Absent, never empty,
   * when there is none: the issuer sends a parsed absolute URL or no field.
   */
  registrationUrl?: string;
}

/**
 * What the issuer offers the browser in `context`: the step-up of its live
 * session and the completion of its pending sign-in, each as its own page
 * takes it.
 */
export function signInOffers({
  stepUp,
  pendingSignIn,
}: Pick<SignInContext, "stepUp" | "pendingSignIn">): Pick<
  SignInContextAnswer,
  "stepUp" | "pending"
> {
  return {
    stepUp: stepUp && {
      allowedMethods: stepUp.allowedMethods,
      browserCsrf: stepUp.browserCsrf,
    },
    pending: pendingSignIn && {
      secondFactors: pendingSignIn.allowedMethods,
      enrollableFactors: pendingSignIn.enrollableFactors,
      browserCsrf: pendingSignIn.browserCsrf,
    },
  };
}

/**
 * Read the context of `continuation` at the installation's sign-in surface,
 * without taking it: the issuer checks the request it kept, its client and
 * redirect URI, and refuses anything else. The read sends the issuer's
 * session cookie, so a live session short of the request's requirements is
 * offered its step-up.
 */
export async function readSignInContext(
  continuation: string,
): Promise<SignInContextAnswer> {
  const { response } = await client().getSignInContext({ continuation });
  return {
    issuer: response.issuer,
    clientName: response.clientName,
    ...signInOffers(response),
    local: response.admittedBranches.includes(SignInBranch.LOCAL),
    federation: response.admittedBranches.includes(SignInBranch.FEDERATION),
    registrationUrl: response.registrationUrl,
  };
}

// ── Step-Up Auth ──

/** A step-up challenge; `challengeId` is absent for a 1-phase method. */
export type StepUpChallengeResult = WithId<
  StepUpChallenge,
  "challengeId",
  StepUpChallengeId | undefined
>;

/**
 * Who steps up: the session the bearer token holds, the sign-in page's
 * session, named by its cookie with the CSRF token of the step-up the issuer
 * offered it, or this tab's pending sign-in, completed by an assertion of
 * the passkey its policy required it to register.
 */
export type SteppingUp = "token" | "sign-in" | "pending";

function stepUpMeta(by: SteppingUp): Record<string, string> {
  switch (by) {
    case "sign-in":
      return signInStepUpMeta();
    case "pending":
      return signInMeta();
    case "token":
      return authMeta();
  }
}

/** Request a step-up challenge for the session `by` names. */
export async function requestStepUp(
  method: StepUpMethod,
  by: SteppingUp = "token",
): Promise<StepUpChallengeResult> {
  const { response } = await client().requestStepUp(
    { method },
    { meta: stepUpMeta(by) },
  );
  return {
    ...response,
    challengeId: optional(StepUpChallengeId, response.challengeId),
  };
}

/**
 * Elevate the session `by` names with `proof`; `challengeId` is the
 * challenge's (absent for a 1-phase method). The new credential arrives
 * outside the answer: the sign-in page's as its session cookie. A sign-in
 * step-up that answered ends its offer; a failure keeps it, so a lost answer
 * is repeated with the same token.
 */
export async function completeStepUp(
  method: StepUpMethod,
  challengeId: StepUpChallengeId | undefined,
  proof: {
    totpCode?: string;
    webauthnAssertion?: Uint8Array;
    recoveryCode?: string;
  },
  by: SteppingUp = "token",
): Promise<CompleteStepUpResponse> {
  const { response } = await client().completeStepUp(
    {
      method,
      challengeId: challengeId?.toWire(),
      proof: proof.totpCode
        ? { oneofKind: "totpCode", totpCode: proof.totpCode }
        : proof.webauthnAssertion
          ? {
              oneofKind: "webauthnAssertion",
              webauthnAssertion: proof.webauthnAssertion,
            }
          : proof.recoveryCode
            ? { oneofKind: "recoveryCode", recoveryCode: proof.recoveryCode }
            : { oneofKind: undefined },
    },
    { meta: stepUpMeta(by) },
  );
  if (by === "sign-in") endSignInStepUp();
  if (by === "pending") completePendingSignIn();
  return response;
}

// ── MFA Credential Management ──

export async function deleteMfaCredential(
  credentialId: CredentialId,
): Promise<DeleteMfaCredentialResponse> {
  const { response } = await account().deleteMfaCredential(
    { credentialId: credentialId.toWire() },
    { meta: authMeta() },
  );
  return response;
}

// ── Account Deletion ──

export async function confirmAccountDeletion(
  confirmationText: string,
): Promise<ConfirmAccountDeletionResponse> {
  const { response } = await client().confirmAccountDeletion(
    { confirmationText },
    { meta: authMeta() },
  );
  return response;
}

// ── Password Reset ──

/** Mail a password reset link to `principal`, opening the page of `target`. */
export async function requestPasswordReset(
  principal: string,
  { clientId = "", continuation = "" }: MailedLinkTarget = {},
): Promise<RequestPasswordResetResponse> {
  const { response } = await client().requestPasswordReset({
    principal,
    clientId,
    continuation,
    captchaToken: "",
  });
  return response;
}

/**
 * Verify the reset `resetSessionId` with its `token`; the page reads both
 * from the emailed link (`ResetSessionId.parse` of its text form). Later
 * steps name the reset by the operation in the answer's `history`.
 */
export async function verifyPasswordReset(
  resetSessionId: ResetSessionId,
  token: string,
): Promise<VerifyPasswordResetResponse> {
  const { response } = await client().verifyPasswordReset({
    resetSessionId: resetSessionId.toWire(),
    token,
  });
  return response;
}

/**
 * The OPAQUE start of the replacement password under the reset's operation
 * (from `VerifyPasswordResetResponse.history`).
 */
export async function executePasswordReset(
  operationId: Uint8Array,
  registrationRequest: Uint8Array,
): Promise<ExecutePasswordResetResponse> {
  const { response } = await client().executePasswordReset({
    operationId: operation(operationId),
    registrationRequest,
  });
  return response;
}

/** A completed reset: the session it signed in, absent when it signed in none. */
export type PasswordResetResult = WithId<
  CompletePasswordResetResponse,
  "sessionId",
  SessionId | undefined
>;

/**
 * Complete the reset with the replacement password's record and, when the
 * client proved it, the proof; without a proof the password installs
 * policy-unverified. The operation carries the verified reset's authority.
 */
export async function completePasswordReset(
  operationId: Uint8Array,
  registrationRecord: Uint8Array,
  proof?: PasswordRegistrationProof,
): Promise<PasswordResetResult> {
  const { response } = await client().completePasswordReset({
    operationId: operation(operationId),
    registrationRecord,
    proof,
  });
  return { ...response, sessionId: optional(SessionId, response.sessionId) };
}

/** The password policy the server's proof checks a new password against. */
export async function getPasswordPolicy(): Promise<GetZkppPolicyResponse> {
  const { response } = await client().getZkppPolicy({});
  return response;
}

// Recovery shard RPCs (downloadRecoveryShard, uploadRecoveryShard, getRecoveryInfo)
// are EE/SaaS-only — defined in proto-ee, not in CE proto.

// ── Password operations (OPAQUE-ZKPP) ──
//
// Registration, password change and reset install a password in one
// server-side operation: the preparing RPC returns the operation's history
// context, the evaluator answers the client's blinded history input, the
// client proves, and the finish carries the record with the proof.

/**
 * What admits a registration: the claim token of an installation that has no
 * administrator yet, an invite code while enrollment is invite-only, or the
 * CSRF token of the enrollment context the installation opened for an
 * account it assigned (its cookie travels with the request), which enrolls
 * that account's first password.
 */
export interface RegistrationAdmission {
  claimToken?: string;
  inviteCode?: string;
  enrollmentCsrf?: string;
}

/** The headers a registration step sends for `admission`. */
function admissionMeta(
  admission: RegistrationAdmission,
): Record<string, string> | undefined {
  return admission.enrollmentCsrf
    ? { "x-csrf-token": admission.enrollmentCsrf }
    : undefined;
}

/**
 * Start a registration: the operation is prepared for the new account and its
 * OPAQUE request answered, with the `admission` the page holds.
 */
export async function opaqueZkppRegistrationStart(
  principal: string,
  registrationRequest: Uint8Array,
  admission: RegistrationAdmission = {},
): Promise<OpaqueZkppRegistrationStartResponse> {
  const { response } = await client().opaqueZkppRegistrationStart(
    {
      principal,
      registrationRequest,
      claimToken: admission.claimToken,
      inviteCode: admission.inviteCode,
    },
    { meta: admissionMeta(admission) },
  );
  return response;
}

export type RegistrationFinishResult = WithId<
  OpaqueZkppRegistrationFinishResponse,
  "credentialId",
  CredentialId
>;

/**
 * Finish a registration with the record and, when the client proved, the
 * proof, under the same `admission` its start had.
 */
export async function opaqueZkppRegistrationFinish(
  operationId: Uint8Array,
  registrationRecord: Uint8Array,
  proof?: PasswordRegistrationProof,
  admission: RegistrationAdmission = {},
): Promise<RegistrationFinishResult> {
  const { response } = await client().opaqueZkppRegistrationFinish(
    {
      operationId: operation(operationId),
      registrationRecord,
      proof,
    },
    { meta: admissionMeta(admission) },
  );
  return {
    ...response,
    credentialId: required(CredentialId, response.credentialId),
  };
}

/**
 * The evaluator's answers to the blinded history input of the operation:
 * one per comparison domain of its context, in that order.
 */
export async function evaluatePasswordHistory(
  operationId: Uint8Array,
  blindedInput: Uint8Array,
): Promise<PasswordHistoryEvaluation[]> {
  const { response } = await evaluator().evaluatePasswordHistory({
    operationId: operation(operationId),
    blindedInput,
  });
  return response.evaluations;
}

/**
 * Prepare a change of the signed-in user's own password `credentialId`:
 * `registrationRequest` is the new password's OPAQUE start, which the
 * operation fixes; `credentialRequest` (KE1) begins the sign-in that proves
 * the current password, empty when the change does not prove it.
 */
export async function passwordChangeChallenge(
  credentialId: CredentialId,
  registrationRequest: Uint8Array,
  credentialRequest: Uint8Array = new Uint8Array(),
): Promise<PasswordChangeChallengeResponse> {
  const { response } = await account().passwordChangeChallenge(
    {
      credentialId: credentialId.toWire(),
      credentialRequest,
      registrationRequest,
    },
    { meta: authMeta() },
  );
  return response;
}

/**
 * The server's answer to the registration request the challenge fixed, with
 * the KE3 of the current-password sign-in the challenge began (empty when
 * it began none).
 */
export async function passwordChangeExecute(
  operationId: Uint8Array,
  credentialId: CredentialId,
  credentialFinalization: Uint8Array = new Uint8Array(),
): Promise<PasswordChangeExecuteResponse> {
  const { response } = await account().passwordChangeExecute(
    {
      operationId: operation(operationId),
      credentialId: credentialId.toWire(),
      credentialFinalization,
    },
    { meta: authMeta() },
  );
  return response;
}

/**
 * How long, in milliseconds from the server's answer, the signed-in session
 * may still change its password without the current password; 0 when it
 * needs it now.
 */
export async function passwordChangeRequirementMs(): Promise<number> {
  const { response: left } = await account().getPasswordChangeRequirement(
    {},
    { meta: authMeta() },
  );
  return Number(left.seconds) * 1000 + Math.floor(left.nanos / 1_000_000);
}

/** Finish the change with the new password's record and, when proved, the proof. */
export async function passwordChangeFinish(
  operationId: Uint8Array,
  credentialId: CredentialId,
  registrationRecord: Uint8Array,
  proof?: PasswordRegistrationProof,
): Promise<void> {
  await account().passwordChangeFinish(
    {
      operationId: operation(operationId),
      credentialId: credentialId.toWire(),
      registrationRecord,
      proof,
    },
    { meta: authMeta() },
  );
}

// ── OPAQUE ──

/** The login the start began, for its finish to name. */
export type LoginStartResult = WithId<
  OpaqueLoginStartResponse,
  "loginId",
  OpaqueLoginId
>;

export async function opaqueLoginStart(
  principal: string,
  credentialRequest: Uint8Array,
): Promise<LoginStartResult> {
  const { response } = await client().opaqueLoginStart({
    principal,
    credentialRequest,
  });
  return { ...response, loginId: required(OpaqueLoginId, response.loginId) };
}

export type LoginFinishResult = WithId<
  OpaqueLoginFinishResponse,
  "sessionId",
  SessionId
> & { pending: PendingSignIn | null };

/**
 * Finish the login `loginId` (from its start) with the client's KE3.
 * `pending` is the second factor the sign-in still owes, kept for its
 * completion.
 */
export async function opaqueLoginFinish(
  principal: string,
  credentialFinalization: Uint8Array,
  loginId: OpaqueLoginId,
): Promise<LoginFinishResult> {
  const { response } = await client().opaqueLoginFinish(
    {
      principal,
      credentialFinalization,
      loginId: loginId.toWire(),
    },
    { meta: spendCaptchaPass() },
  );
  return {
    ...response,
    sessionId: required(SessionId, response.sessionId),
    pending: holdPendingSignIn(response),
  };
}

// Re-export types for convenience
export { StepUpMethod };
export type {
  OpaqueLoginStartResponse,
  OpaqueLoginFinishResponse,
  UserOrganization,
  MfaVerifyResponse,
  TotpEnrollmentChallenge,
  FinishTotpEnrollmentResponse,
  ResendSmsMfaResponse,
  GenerateRecoveryCodesResponse,
  VerifyOtpResponse,
  VerifyPhoneResponse,
  ConfirmIdpLinkResponse,
  ListUserOrganizationsResponse,
  SelectOrganizationResponse,
  GetTermsResponse,
  AcceptTermsResponse,
  CibaConsentResponse,
  VerifyCaptchaResponse,
  DynamicPrompt,
  SubmitDynamicPromptResponse,
  StepUpChallenge,
  CompleteStepUpResponse,
  DeleteMfaCredentialResponse,
  ConfirmAccountDeletionResponse,
  SubmitDeviceUserCodeResponse,
  WebAuthnAuthenticationStartResponse,
  WebAuthnAuthenticationFinishResponse,
  WebAuthnRegistrationStartResponse,
  WebAuthnRegistrationFinishResponse,
  RequestMagicLinkResponse,
  VerifyMagicLinkResponse,
  RequestPasswordResetResponse,
  VerifyPasswordResetResponse,
  ExecutePasswordResetResponse,
  CompletePasswordResetResponse,
  OpaqueZkppRegistrationStartResponse,
  OpaqueZkppRegistrationFinishResponse,
  PasswordChangeChallengeResponse,
  PasswordChangeExecuteResponse,
  PasswordHistoryContext,
  PasswordHistoryEvaluation,
  PasswordRegistrationProof,
};
