// Composables
export {
  useGrpc,
  initGrpc,
  getTransport,
  closeTransport,
} from "./composables/useGrpc";
export { useSession, type SessionCallbacks } from "./composables/useSession";
export {
  useBffAuth,
  initBff,
  getBffBaseUrl,
  checkBffSession,
  startBffLogin,
  bffLogout,
  bffCsrfToken,
  type BffUserInfo,
  type BffGrantOutcome,
  type BffLogoutResult,
} from "./composables/useBffAuth";
export {
  initAccountApi,
  getAccountTransport,
  useApiTransport,
  closeAccountTransport,
  type AccountApiConfig,
} from "./composables/useAccountTransport";
export {
  initInstallationSession,
  checkInstallationSession,
  installationTransport,
  installationSignInUrl,
  installationAccountUrl,
  endInstallationSession,
  type InstallationSession,
} from "./composables/useInstallationSession";
// For an application's own transport: add the interceptor once, shared by
// its clients, so the period is read once.
export {
  operationContext,
  isKeyed,
  encodeOperationKey,
  OPERATION_KEY,
  OPERATION_PERIOD,
  type OperationContextOptions,
} from "./composables/operationContext";

// Stores
export { useAuthStore } from "./stores/auth";

// Components — import from '@structured-id/ui-core/components' (raw .vue SFC)
// Consuming apps with their own Vue build pipeline import directly:
//   import { SidStatusBadge } from '@structured-id/ui-core/components'

// Utils
export {
  CORPORATE_BASELINE,
  LOCAL,
  checkEmail,
  emailPolicy,
  emailReady,
  initEmail,
  isValidEmail,
  type EmailCheck,
  type EmailPolicy,
  isValidPhone,
  isValidUuid,
  isValidUsername,
  minLength,
  maxLength,
  isRequired,
  formatAddress,
  formatDate,
  formatRelativeTime,
  truncate,
  maskEmail,
  PasskeyError,
  createPasskey,
  getPasskey,
  passkeyAutofillAvailable,
  type PasskeyFailure,
  type PasskeyCreation,
  type PasskeyRequest,
  base32,
  totpKeyUri,
  MIN_LEAVES,
  fieldLeaf,
  included,
  innerNode,
  leafNode,
  opensAt,
  placedAt,
  type FieldInclusion as ProfileFieldInclusion,
  type FieldOpening as ProfileFieldOpening,
} from "./utils";

export {
  detectLoginInputType,
  normalizePrincipal,
  type LoginInputType,
  type NormalizedPrincipal,
} from "./utils/normalizePrincipal";

export {
  commandOutcomeUnknown,
  rpcRefusal,
  rpcReason,
  registrationRequirement,
  refusalMessage,
  MFA_CONTINUATION_TEXTS,
  REFUSAL_TEXTS,
  SID_ERROR_DOMAIN,
  SignInRefusedError,
  type FieldViolation,
  type RpcRefusal,
} from "./utils/rpcRefusal";

// A CAPTCHA the issuer asks a sign-in to pass: the widget a page shows.
export { solveCaptchaWidget } from "./utils/captchaWidget";

// For an application's router: a page opened before a deployment loads the
// target afresh when its route chunk is gone.
export { isStaleChunk, reloadOnStaleChunk } from "./utils/staleChunk";

// Types
export type { AuthState, SessionInfo, GrpcConfig } from "./types";

// i18n key constants
export { AUTH_KEYS, COMMON_KEYS } from "./i18n";

// Generated clients and messages come from '@structured-id/proto'
// (e.g. '@structured-id/proto/sid/v1/identity/identity.client').
