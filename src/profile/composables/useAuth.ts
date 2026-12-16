/**
 * The password ceremonies (shared between all profile UIs): registration,
 * sign-in, password change and reset.
 *
 * A password is installed (a first password, a change or a reset) in one
 * server-side operation. The preparing RPC returns the operation's history
 * context; the client blinds its history input for the server's evaluator,
 * proves policy and history over the same password, bound to the operation
 * and to its OPAQUE request, and sends the proof with the final record.
 * Sign-in runs on the same Pallas OPAQUE client, since the server registers
 * on Pallas.
 *
 * The client-side crypto is injected as {@link ZkppClientApi} (implemented by
 * `@structured-id/opaque`), keeping kernel delivery at the app layer.
 * gRPC calls go through useAuthApi wrappers.
 */
import type { CredentialId, SessionId } from "@structured-id/ids";
import type { PendingSignIn } from "../pendingSignIn";
import { SignInRefusedError } from "../../utils/rpcRefusal";
import { withCaptcha, type CaptchaOptions } from "./useCaptcha";
import {
  completePasswordReset,
  evaluatePasswordHistory,
  executePasswordReset,
  opaqueLoginFinish,
  opaqueLoginStart,
  opaqueZkppRegistrationFinish,
  opaqueZkppRegistrationStart,
  passwordChangeChallenge,
  passwordChangeExecute,
  passwordChangeFinish,
  type PasswordHistoryContext,
  type PasswordHistoryEvaluation,
  type PasswordRegistrationProof,
  type PasswordResetResult,
  type RegistrationAdmission,
} from "./useAuthApi";

// ── Types ──

/**
 * A sign-in's session, as the server issued it. The credential itself never
 * reaches page code: a browser holds the session cookie the answer set.
 */
export interface LoginResult {
  sessionId: SessionId;
  /** Seconds until the delivered credential expires. */
  expiresIn: number;
  /** The second factor the sign-in still owes; null when it is complete. */
  pending: PendingSignIn | null;
}

/**
 * A registration's password credential. No Profile identifier: the client
 * signs in after registering and works through its session.
 */
export interface RegisterResult {
  credentialId: CredentialId;
}

import {
  CONFIRMED_CHANGE_STEPS,
  INSTALL_STEPS,
  OperationPlan,
  type PasswordOperationProgress,
} from "./operationPlan";

/** A password change was refused on this device: the current password is wrong. */
export class WrongCurrentPasswordError extends Error {
  constructor(cause: unknown) {
    super("The current password is not correct", { cause });
    this.name = "WrongCurrentPasswordError";
  }
}

/** A password change of the signed-in user. */
export interface PasswordChange {
  /** The password credential to change. */
  credentialId: CredentialId;
  newPassword: string;
  /** The current password, proved inside the change; required while the
   * server requires it, accepted whenever given. */
  currentPassword?: string;
}

export {
  DEFAULT_STEP_MS,
  OperationPlan,
  type PasswordOperationProgress,
  type PasswordOperationStep,
} from "./operationPlan";

/** The operation's history context as the ZKPP client takes it. */
export interface ZkppHistoryContext {
  /** The operation, 16 bytes; every later step carries it. */
  operationId: Uint8Array;
  ownerDomain: Uint8Array;
  domains: { comparisonDomain: Uint8Array; evaluatorPublicKey: Uint8Array }[];
  policyVersion: number;
}

/** The client's blinded history input; `blind` stays with the client. */
export interface ZkppHistoryRequest {
  blind: Uint8Array;
  blinded: Uint8Array;
}

/** The evaluator's answer for one comparison domain. */
export interface ZkppHistoryEvaluation {
  evaluatedElement: Uint8Array;
  proof: { challenge: Uint8Array; response: Uint8Array };
}

/** The OPAQUE registration start: the request sent, the state kept local. */
export interface ZkppRegistrationStart {
  request: Uint8Array;
  state: string;
}

/** A registration proof: Halo2 bytes and its public instances. */
export interface ZkppProof {
  proof: Uint8Array;
  instances: Uint8Array[];
}

/**
 * Interface for the ZKPP client-side crypto.
 * Implemented by @structured-id/opaque ZkppClient.
 */
export interface ZkppClientApi {
  /** True once the client answers no more calls (a worker it runs on stopped). */
  readonly stopped: boolean;
  registrationStart(password: string): Promise<ZkppRegistrationStart>;
  /** `null` when the circuit cannot hold the password; the server alone
   * decides whether proof-free setup is permitted. This never means verified. */
  historyRequest(
    password: string,
    ownerDomain: Uint8Array,
  ): Promise<ZkppHistoryRequest | null>;
  prove(
    password: string,
    start: ZkppRegistrationStart,
    opts: {
      context: ZkppHistoryContext;
      history: {
        request: ZkppHistoryRequest;
        evaluations: ZkppHistoryEvaluation[];
      } | null;
      onProgress?: (p: PasswordOperationProgress) => void;
    },
  ): Promise<ZkppProof | null>;
  /** The registration record to send, with the credential's export key
   * (RFC 9807 §6.4), which stays with the client and is never sent. */
  registrationFinish(
    password: string,
    state: string,
    response: Uint8Array,
  ): Promise<{ record: Uint8Array; exportKey: Uint8Array }>;
  loginStart(password: string): Promise<{ request: Uint8Array; state: string }>;
  /** `context` is the OPAQUE context (RFC 9807 §6): empty for an ordinary
   * sign-in, the operation's own for a sign-in inside another operation.
   * Answers KE3 to send with the credential's export key, which is never
   * sent. A sign-in that does not verify fails with an error named
   * `ZkppInvalidLoginError`; any other failure keeps its own error. */
  loginFinish(
    password: string,
    state: string,
    response: Uint8Array,
    context: Uint8Array,
  ): Promise<{ finalization: Uint8Array; exportKey: Uint8Array }>;
}

/**
 * Loads the client on first use: public TypeScript or an application-supplied
 * kernel. Automatic selection may use TS after a pre-operation WASM load failure.
 * Errors after an operation starts propagate without moving its state to another kernel.
 */
export type ZkppClientLoader = () => Promise<ZkppClientApi>;

/** What the finish of an operation sends. */
interface Installed {
  operationId: Uint8Array;
  record: Uint8Array;
  proof?: PasswordRegistrationProof;
}

/** The preparing RPC's answer to the OPAQUE request: the operation and the response. */
interface Exchange {
  context: PasswordHistoryContext | undefined;
  registrationResponse: Uint8Array;
}

// ── Wire conversions ──

/** The operation's context; a server that prepared none cannot take a password. */
function historyContext(
  wire: PasswordHistoryContext | undefined,
): ZkppHistoryContext {
  const operationId = wire?.operationId?.value;
  if (!wire || !operationId || operationId.length === 0) {
    throw new Error("The server did not prepare a password operation");
  }
  return {
    operationId,
    ownerDomain: wire.ownerDomain,
    domains: wire.domains.map((d) => ({
      comparisonDomain: d.comparisonDomain,
      evaluatorPublicKey: d.evaluatorPublicKey,
    })),
    policyVersion: wire.policyVersion,
  };
}

/** The evaluator's answers with their proofs; an answer without one proves nothing. */
function historyEvaluations(
  answers: PasswordHistoryEvaluation[],
): ZkppHistoryEvaluation[] {
  return answers.map((answer) => {
    if (!answer.proof) {
      throw new Error("The history evaluator answered without a proof");
    }
    return {
      evaluatedElement: answer.evaluatedElement,
      proof: {
        challenge: answer.proof.challenge,
        response: answer.proof.response,
      },
    };
  });
}

/**
 * A sign-in the client refused: it did not verify, so the password was judged
 * wrong. Recognised by the name the client contract gives it, whichever
 * kernel or package copy produced it.
 */
function isRefusedSignIn(e: unknown): boolean {
  return e instanceof Error && e.name === "ZkppInvalidLoginError";
}

const CHANGE_CONTEXT_LABEL = new TextEncoder().encode("SID-PASSWORD-CHANGE-v1");

/**
 * The OPAQUE context (RFC 9807 §6) of the current-password sign-in inside a
 * change: the label, the operation and the digest of the new registration
 * request the operation fixed, so the sign-in confirms this change only.
 */
async function changeContext(
  operationId: Uint8Array,
  registrationRequest: Uint8Array,
): Promise<Uint8Array> {
  // WebCrypto takes only ArrayBuffer-backed views; the copy is one.
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new Uint8Array(registrationRequest)),
  );
  const context = new Uint8Array(
    CHANGE_CONTEXT_LABEL.length + operationId.length + digest.length,
  );
  context.set(CHANGE_CONTEXT_LABEL);
  context.set(operationId, CHANGE_CONTEXT_LABEL.length);
  context.set(digest, CHANGE_CONTEXT_LABEL.length + operationId.length);
  return context;
}

/**
 * The proof as the finish sends it, with the evaluator's proofs relayed
 * unchanged, in domain order: the server's history checker verifies them
 * against the proof's own blinded input and evaluated elements.
 */
function wireProof(
  proof: ZkppProof | null,
  evaluations: ZkppHistoryEvaluation[],
): PasswordRegistrationProof | undefined {
  return proof
    ? {
        zkppProof: proof.proof,
        instances: proof.instances,
        evaluationProofs: evaluations.map((e) => ({
          challenge: e.proof.challenge,
          response: e.proof.response,
        })),
      }
    : undefined;
}

/**
 * Create the password ceremonies with an injected client loader; an app
 * wraps the result in its `useAuth()`.
 *
 * @example
 * ```ts
 * import { loadZkppClient } from "@structured-id/opaque";
 * import { createAuth } from "@structured-id/ui-core/profile";
 *
 * const { register, login, prewarm } = createAuth(() => loadZkppClient());
 * void prewarm(); // when the page opens
 * ```
 */
export function createAuth(loadClient: ZkppClientLoader) {
  let client: Promise<ZkppClientApi> | undefined;
  let loaded: ZkppClientApi | undefined;

  /**
   * The client, loaded once and kept for each next operation; a failed load
   * is retried next time, and a client that stopped answering is replaced.
   */
  function zkpp(): Promise<ZkppClientApi> {
    if (loaded?.stopped) {
      client = undefined;
      loaded = undefined;
    }
    client ??= loadClient().then(
      (c) => (loaded = c),
      (e: unknown) => {
        client = undefined;
        throw e;
      },
    );
    return client;
  }

  /**
   * The steps every operation shares: the OPAQUE start (`started` when the
   * operation already fixed it, with the client that made it), `exchange`
   * (the RPC that answers the request and names the operation), the history
   * evaluation, the proof and the record.
   */
  async function install(
    password: string,
    exchange: (request: Uint8Array) => Promise<Exchange>,
    plan: OperationPlan,
    started?: { client: ZkppClientApi; start: ZkppRegistrationStart },
  ): Promise<Installed> {
    // A start stays with the client that made it: its state means nothing to
    // another kernel, so a client that stopped meanwhile fails here as itself.
    const c = started?.client ?? (await zkpp());
    let start: ZkppRegistrationStart;
    if (started) {
      start = started.start;
    } else {
      plan.enter("protect");
      start = await c.registrationStart(password);
    }
    const { context: wire, registrationResponse } = await exchange(
      start.request,
    );
    const context = historyContext(wire);
    plan.enter("compare");
    const request = await c.historyRequest(password, context.ownerDomain);
    const history = request
      ? {
          request,
          evaluations: historyEvaluations(
            await evaluatePasswordHistory(context.operationId, request.blinded),
          ),
        }
      : null;
    plan.enter("prove");
    const proof = await c.prove(password, start, {
      context,
      history,
      // The prover's own time-based 0..1 fills the proof's share.
      onProgress: (p) => plan.within(p.fraction),
    });
    // The record (the client's stretching) and the server's check.
    plan.enter("verify");
    // Only the record is sent; the export key stays with the client.
    const { record } = await c.registrationFinish(
      password,
      start.state,
      registrationResponse,
    );
    return {
      operationId: context.operationId,
      record,
      proof: wireProof(proof, history?.evaluations ?? []),
    };
  }

  /**
   * Register `identifier` with `password`: the start carries the OPAQUE
   * request with the `admission` (claim token or invite code) and returns
   * the operation, the finish carries the record with the proof.
   */
  async function register(
    identifier: string,
    password: string,
    admission: RegistrationAdmission = {},
    onProgress?: (p: PasswordOperationProgress) => void,
  ): Promise<RegisterResult> {
    const plan = new OperationPlan(onProgress);
    const done = await install(
      password,
      async (request) => {
        const started = await opaqueZkppRegistrationStart(
          identifier,
          request,
          admission,
        );
        return {
          context: started.history,
          registrationResponse: started.registrationResponse,
        };
      },
      plan,
    );
    const finished = await opaqueZkppRegistrationFinish(
      done.operationId,
      done.record,
      done.proof,
      admission,
    );
    plan.finish();
    return { credentialId: finished.credentialId };
  }

  /**
   * Replace the signed-in user's password with `change.newPassword`: the
   * challenge fixes the new password's OPAQUE request and names the
   * operation, the execute step answers it, the finish carries the record
   * with the proof. With `change.currentPassword` the change signs in with
   * it inside the same steps (KE1 in the challenge, KE3 in execute) under
   * the change's own context, which the server requires unless its policy
   * says the session's authentication is recent enough
   * ({@link useCurrentPasswordRequirement}); a wrong current password is
   * refused before anything new is proved.
   */
  async function changePassword(
    change: PasswordChange,
    onProgress?: (p: PasswordOperationProgress) => void,
  ): Promise<void> {
    const { credentialId, newPassword, currentPassword } = change;
    // An empty current password is given, not omitted: it is proved and refused.
    const proves = currentPassword !== undefined;
    const plan = new OperationPlan(
      onProgress,
      proves ? CONFIRMED_CHANGE_STEPS : INSTALL_STEPS,
    );
    const c = await zkpp();
    let challenge: Awaited<ReturnType<typeof passwordChangeChallenge>>;
    let credentialFinalization: Uint8Array = new Uint8Array();
    // The new password's start is protection work in either case; the
    // confirmation (the current password's sign-in) is bound to its request.
    plan.enter("protect");
    const start = await c.registrationStart(newPassword);
    if (currentPassword !== undefined) {
      plan.enter("confirm");
      const login = await c.loginStart(currentPassword);
      challenge = await passwordChangeChallenge(
        credentialId,
        start.request,
        login.request,
      );
      const operation = historyContext(challenge.history).operationId;
      const context = await changeContext(operation, start.request);
      try {
        ({ finalization: credentialFinalization } = await c.loginFinish(
          currentPassword,
          login.state,
          challenge.credentialResponse,
          context,
        ));
      } catch (e) {
        // Only the client's refusal judged the password: the server already
        // counted the guess when it issued KE2, so nothing more is sent. Any
        // other failure (a stopped client, a malformed response) is itself.
        if (isRefusedSignIn(e)) throw new WrongCurrentPasswordError(e);
        throw e;
      }
    } else {
      challenge = await passwordChangeChallenge(credentialId, start.request);
    }
    const context = historyContext(challenge.history);
    const done = await install(
      newPassword,
      async () => ({
        context: challenge.history,
        registrationResponse: (
          await passwordChangeExecute(
            context.operationId,
            credentialId,
            credentialFinalization,
          )
        ).registrationResponse,
      }),
      plan,
      { client: c, start },
    );
    await passwordChangeFinish(
      done.operationId,
      credentialId,
      done.record,
      done.proof,
    );
    plan.finish();
  }

  /**
   * Replace the password under a verified reset: `context` is the operation
   * the verification prepared (`VerifyPasswordResetResponse.history`), which
   * carries the reset's authority.
   */
  async function resetPassword(
    context: PasswordHistoryContext | undefined,
    newPassword: string,
    onProgress?: (p: PasswordOperationProgress) => void,
  ): Promise<PasswordResetResult> {
    const plan = new OperationPlan(onProgress);
    const prepared = historyContext(context);
    const done = await install(
      newPassword,
      async (request) => ({
        context,
        registrationResponse: (
          await executePasswordReset(prepared.operationId, request)
        ).registrationResponse,
      }),
      plan,
    );
    const completed = await completePasswordReset(
      done.operationId,
      done.record,
      done.proof,
    );
    plan.finish();
    return completed;
  }

  /**
   * Sign in with a Pallas OPAQUE credential (2 round-trips via gRPC-web).
   * A sign-in the issuer asks to solve a CAPTCHA first is made again, from
   * its start, once `captcha` passed it.
   */
  async function login(
    identifier: string,
    password: string,
    onStep?: (step: number) => void,
    captcha?: CaptchaOptions,
  ): Promise<LoginResult> {
    return withCaptcha(
      () => passwordSignIn(identifier, password, onStep),
      captcha,
    );
  }

  /** One password sign-in, from its start to its finish. */
  async function passwordSignIn(
    identifier: string,
    password: string,
    onStep?: (step: number) => void,
  ): Promise<LoginResult> {
    const c = await zkpp();
    onStep?.(1);
    const start = await c.loginStart(password);
    onStep?.(2);
    const started = await opaqueLoginStart(identifier, start.request);
    onStep?.(3);
    // An ordinary sign-in runs under the empty context.
    let finalization: Uint8Array;
    try {
      ({ finalization } = await c.loginFinish(
        password,
        start.state,
        started.credentialResponse,
        new Uint8Array(),
      ));
    } catch (e) {
      // The client's refusal is the sign-in's answer; any other failure (a
      // stopped client, a malformed response) is itself.
      if (isRefusedSignIn(e)) throw new SignInRefusedError(e);
      throw e;
    }
    const finished = await opaqueLoginFinish(
      identifier,
      finalization,
      started.loginId,
    );
    return {
      sessionId: finished.sessionId,
      expiresIn: Number(finished.expiresIn),
      pending: finished.pending,
    };
  }

  /**
   * Load the client now, when the page opens, so the kernel's download and
   * compilation are done before the user submits a password. Resolves when
   * loading ends either way: a failed load is retried, and reported, by the
   * next operation.
   */
  async function prewarm(): Promise<void> {
    await zkpp().catch(() => undefined);
  }

  return { register, changePassword, resetPassword, login, prewarm };
}
