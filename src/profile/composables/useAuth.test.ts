import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { CredentialId, OpaqueLoginId, SessionId } from "@structured-id/ids";
import {
  createAuth,
  type ZkppClientApi,
  DEFAULT_STEP_MS,
  type PasswordOperationProgress,
  WrongCurrentPasswordError,
} from "./useAuth";
import { SignInRefusedError } from "../../utils/rpcRefusal";
import { RpcError } from "@protobuf-ts/runtime-rpc";
import { base64encode } from "@protobuf-ts/runtime";
import { Any } from "@structured-id/proto/google/protobuf/any";
import { Status } from "@structured-id/proto/google/rpc/status";
import { ErrorInfo } from "@structured-id/proto/google/rpc/error_details";
import {
  CaptchaChallenge,
  CaptchaKind,
} from "@structured-id/proto/sid/v1/common/errors";
import { spendCaptchaPass } from "../captchaPass";

/** A sign-in refused with CAPTCHA_REQUIRED and `challenge`. */
function captchaRequired(challenge: CaptchaChallenge): RpcError {
  const status = Status.create({
    code: 9,
    message: "captcha",
    details: [
      Any.pack(
        ErrorInfo.create({
          domain: "structured.id",
          reason: "CAPTCHA_REQUIRED",
          metadata: {},
        }),
        ErrorInfo,
      ),
      Any.pack(challenge, CaptchaChallenge),
    ],
  });
  return new RpcError("captcha", "FAILED_PRECONDITION", {
    "grpc-status-details-bin": base64encode(Status.toBinary(status)),
  });
}

// Mock the gRPC wrappers
vi.mock("./useAuthApi", () => ({
  verifyCaptcha: vi.fn(),
  completePasswordReset: vi.fn(),
  evaluatePasswordHistory: vi.fn(),
  executePasswordReset: vi.fn(),
  opaqueLoginStart: vi.fn(),
  opaqueLoginFinish: vi.fn(),
  opaqueZkppRegistrationStart: vi.fn(),
  opaqueZkppRegistrationFinish: vi.fn(),
  passwordChangeChallenge: vi.fn(),
  passwordChangeExecute: vi.fn(),
  passwordChangeFinish: vi.fn(),
}));

import {
  completePasswordReset,
  evaluatePasswordHistory,
  executePasswordReset,
  opaqueLoginStart,
  opaqueLoginFinish,
  opaqueZkppRegistrationStart,
  opaqueZkppRegistrationFinish,
  passwordChangeChallenge,
  passwordChangeExecute,
  passwordChangeFinish,
  verifyCaptcha,
  type PasswordHistoryContext,
} from "./useAuthApi";

const api = {
  completeReset: vi.mocked(completePasswordReset),
  evaluate: vi.mocked(evaluatePasswordHistory),
  executeReset: vi.mocked(executePasswordReset),
  loginStart: vi.mocked(opaqueLoginStart),
  loginFinish: vi.mocked(opaqueLoginFinish),
  regStart: vi.mocked(opaqueZkppRegistrationStart),
  regFinish: vi.mocked(opaqueZkppRegistrationFinish),
  challenge: vi.mocked(passwordChangeChallenge),
  execute: vi.mocked(passwordChangeExecute),
  changeFinish: vi.mocked(passwordChangeFinish),
};

// ── Fixtures ──

const OPERATION = new Uint8Array(16).fill(7);
const CRED = CredentialId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d01");
const LOGIN = OpaqueLoginId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d02");
const SESSION = SessionId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d03");
const OWNER_DOMAIN = new Uint8Array(32).fill(1);
const DOMAIN = new Uint8Array(32).fill(2);
const KEY = new Uint8Array(32).fill(3);

/** The history context as the server's preparing RPC returns it. */
function wireContext(): PasswordHistoryContext {
  return {
    operationId: { value: OPERATION },
    ownerDomain: OWNER_DOMAIN,
    domains: [{ comparisonDomain: DOMAIN, evaluatorPublicKey: KEY }],
    policyVersion: 1,
  };
}

/** The same context as the client takes it. */
const clientContext = {
  operationId: OPERATION,
  ownerDomain: OWNER_DOMAIN,
  domains: [{ comparisonDomain: DOMAIN, evaluatorPublicKey: KEY }],
  policyVersion: 1,
};

const START = { request: new Uint8Array([10, 11]), state: "reg-state" };
const HISTORY = { blind: new Uint8Array([1]), blinded: new Uint8Array([2]) };
const PROOF = {
  proof: new Uint8Array([9, 9]),
  instances: [new Uint8Array(32)],
};
const RECORD = new Uint8Array([20, 21]);
const RESPONSE = new Uint8Array([13, 14]);
const ANSWER = {
  evaluatedElement: new Uint8Array([5]),
  proof: { challenge: new Uint8Array([6]), response: new Uint8Array([7]) },
};
/** The proof as the finish sends it: the evaluator's proof relayed. */
const WIRE_PROOF = {
  zkppProof: PROOF.proof,
  instances: PROOF.instances,
  evaluationProofs: [ANSWER.proof],
};

/** The credential's export key the client keeps; never sent. */
const EXPORT_KEY = new Uint8Array(32).fill(0xee);

/** The client as `@structured-id/opaque` answers: the record or the
 * finalization together with the credential's export key. */
function fakeClient(): ZkppClientApi {
  return {
    stopped: false,
    registrationStart: vi.fn().mockResolvedValue(START),
    historyRequest: vi.fn().mockResolvedValue(HISTORY),
    prove: vi.fn().mockResolvedValue(PROOF),
    registrationFinish: vi
      .fn()
      .mockResolvedValue({ record: RECORD, exportKey: EXPORT_KEY }),
    loginStart: vi.fn().mockResolvedValue({
      request: new Uint8Array([1, 2, 3]),
      state: "login-state",
    }),
    loginFinish: vi.fn().mockResolvedValue({
      finalization: new Uint8Array([7, 8, 9]),
      exportKey: EXPORT_KEY,
    }),
  };
}

let client: ZkppClientApi;
let loader: Mock<() => Promise<ZkppClientApi>>;

beforeEach(() => {
  vi.clearAllMocks();
  client = fakeClient();
  loader = vi.fn<() => Promise<ZkppClientApi>>().mockResolvedValue(client);
  api.evaluate.mockResolvedValue([ANSWER]);
});

describe("createAuth prewarm", () => {
  beforeEach(() => {
    api.loginStart.mockResolvedValue({
      credentialResponse: new Uint8Array([4]),
      loginId: LOGIN,
    });
    api.loginFinish.mockResolvedValue({
      sessionId: SESSION,
      expiresIn: 60n,
      secondFactors: [],
      enrollableFactors: [],
      pending: null,
    });
  });

  // Loading the client when the page opens: the kernel's download and
  // compilation are done before the user submits, and the operation that
  // follows uses the same client instead of loading another.
  it("loads the client once and the next operation reuses it", async () => {
    const { prewarm, login } = createAuth(loader);
    await prewarm();
    await login("bob@test.com", "P@ssw0rd!");
    expect(loader).toHaveBeenCalledTimes(1);
    expect(client.loginStart).toHaveBeenCalledOnce();
  });

  // A prewarm that fails does not break the page: it resolves, and the next
  // operation loads again and reports its own failure if there is one.
  it("resolves after a failed load and leaves the next operation to load again", async () => {
    loader.mockRejectedValueOnce(new Error("offline"));
    const { prewarm, login } = createAuth(loader);
    await expect(prewarm()).resolves.toBeUndefined();
    await login("bob@test.com", "P@ssw0rd!");
    expect(loader).toHaveBeenCalledTimes(2);
  });

  // A client whose worker stopped (after prewarm or an earlier operation)
  // answers nothing again: the next operation starts on a newly loaded one.
  it("loads a new client for the next operation after the client stopped", async () => {
    const stoppedClient = { ...fakeClient(), stopped: true };
    const fresh = fakeClient();
    loader.mockReset();
    loader.mockResolvedValueOnce(stoppedClient).mockResolvedValueOnce(fresh);
    const { prewarm, login } = createAuth(loader);
    await prewarm();
    await login("bob@test.com", "P@ssw0rd!");
    expect(loader).toHaveBeenCalledTimes(2);
    expect(stoppedClient.loginStart).not.toHaveBeenCalled();
    expect(fresh.loginStart).toHaveBeenCalledOnce();
  });
});

describe("createAuth register", () => {
  beforeEach(() => {
    api.regStart.mockResolvedValue({
      registrationResponse: RESPONSE,
      history: wireContext(),
    });
    // An older server's answer, still carrying a Profile identifier the
    // current message no longer has.
    const fromOlderServer = {
      profileId: "profile-uuid",
      credentialId: CRED,
    };
    api.regFinish.mockResolvedValue(fromOlderServer);
  });

  it("runs the operation: start, evaluate, prove, finish with the proof", async () => {
    const { register } = createAuth(loader);
    const result = await register("bob@test.com", "N3wP@ssword!", {
      claimToken: "sidclaim_x",
    });

    expect(client.registrationStart).toHaveBeenCalledWith("N3wP@ssword!");
    expect(api.regStart).toHaveBeenCalledWith("bob@test.com", START.request, {
      claimToken: "sidclaim_x",
    });
    expect(client.historyRequest).toHaveBeenCalledWith(
      "N3wP@ssword!",
      OWNER_DOMAIN,
    );
    expect(api.evaluate).toHaveBeenCalledWith(OPERATION, HISTORY.blinded);
    expect(client.prove).toHaveBeenCalledWith(
      "N3wP@ssword!",
      START,
      expect.objectContaining({
        context: clientContext,
        history: { request: HISTORY, evaluations: [ANSWER] },
      }),
    );
    expect(client.registrationFinish).toHaveBeenCalledWith(
      "N3wP@ssword!",
      "reg-state",
      RESPONSE,
    );
    // The finish runs under the same admission as the start.
    expect(api.regFinish).toHaveBeenCalledWith(OPERATION, RECORD, WIRE_PROOF, {
      claimToken: "sidclaim_x",
    });
    // Regression: the result passed the server's Profile identifier on to
    // the application; even a server still sending one is not forwarded.
    expect(result).toEqual({ credentialId: CRED });
  });

  // Regression: an invite-only installation could not be joined with a
  // password, since the invite code the form collected never reached the
  // registration start.
  it("sends the invite code with the registration start", async () => {
    const { register } = createAuth(loader);
    await register("bob@test.com", "N3wP@ssword!", { inviteCode: "ABCD1234" });

    expect(api.regStart).toHaveBeenCalledWith("bob@test.com", START.request, {
      inviteCode: "ABCD1234",
    });
  });

  // A password the circuit cannot hold has no history request: nothing is
  // evaluated or proved, and the finish carries no proof.
  it("installs a password without a proof when the client cannot prove it", async () => {
    vi.mocked(client.historyRequest).mockResolvedValue(null);
    vi.mocked(client.prove).mockResolvedValue(null);

    const { register } = createAuth(loader);
    await register("bob@test.com", "x".repeat(200));

    expect(api.evaluate).not.toHaveBeenCalled();
    expect(client.prove).toHaveBeenCalledWith(
      "x".repeat(200),
      START,
      expect.objectContaining({ history: null }),
    );
    expect(api.regFinish).toHaveBeenCalledWith(
      OPERATION,
      RECORD,
      undefined,
      {},
    );
  });

  // The user follows the operation by its steps: on this device, the
  // comparison with previous passwords, the proof (filled by the prover's own
  // progress) and the server's check, in that order and never backwards,
  // ending complete.
  it("reports each step, with the prover filling the proof's share", async () => {
    // Step times learned by earlier tests in this browser would move the shares.
    localStorage.clear();
    vi.mocked(client.prove).mockImplementation(async (_pw, _start, opts) => {
      opts.onProgress?.({ fraction: 0.5, label: "Computing quotient" });
      return PROOF;
    });
    const seen: PasswordOperationProgress[] = [];
    const { register } = createAuth(loader);
    await register("bob@test.com", "pw", {}, (p) => seen.push(p));
    const ms = DEFAULT_STEP_MS;
    const total = ms.protect + ms.compare + ms.prove + ms.verify;
    const proveStart = (ms.protect + ms.compare) / total;

    expect(seen.map((p) => p.step)).toEqual([
      "protect",
      "compare",
      "prove",
      "prove",
      "verify",
      "verify",
    ]);
    [
      0,
      ms.protect / total,
      proveStart,
      proveStart + ms.prove / total / 2,
      proveStart + ms.prove / total,
      1,
    ].forEach((expected, i) =>
      expect(seen[i].fraction).toBeCloseTo(expected, 10),
    );
    expect(seen[3].label, "the prover's stage names stay inside").toBe(
      "Building the proof",
    );
  });

  it("refuses to go on when the server prepared no operation", async () => {
    api.regStart.mockResolvedValue({
      registrationResponse: RESPONSE,
      history: undefined,
    });
    const { register } = createAuth(loader);
    await expect(register("bob@test.com", "pw")).rejects.toThrow(
      /did not prepare/,
    );
    expect(client.prove).not.toHaveBeenCalled();
    expect(api.regFinish).not.toHaveBeenCalled();
  });

  // A client that fails mid-operation (its worker stopped while proving,
  // a history request it cannot make) ends the operation: nothing reaches
  // the finish, so no password is installed without its proof, and the
  // operation is not taken up by another client.
  it("ends the operation when the proof fails", async () => {
    vi.mocked(client.prove).mockRejectedValue(new Error("WASM worker failed"));
    const { register } = createAuth(loader);
    await expect(register("bob@test.com", "pw")).rejects.toThrow(
      "WASM worker failed",
    );
    expect(client.registrationFinish).not.toHaveBeenCalled();
    expect(api.regFinish).not.toHaveBeenCalled();
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("ends the operation when the history request fails", async () => {
    vi.mocked(client.historyRequest).mockRejectedValue(
      new Error("WASM worker failed"),
    );
    const { register } = createAuth(loader);
    await expect(register("bob@test.com", "pw")).rejects.toThrow(
      "WASM worker failed",
    );
    expect(api.evaluate).not.toHaveBeenCalled();
    expect(client.prove).not.toHaveBeenCalled();
    expect(api.regFinish).not.toHaveBeenCalled();
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("refuses an evaluator answer without a proof", async () => {
    api.evaluate.mockResolvedValue([
      { evaluatedElement: new Uint8Array([5]), proof: undefined },
    ]);
    const { register } = createAuth(loader);
    await expect(register("bob@test.com", "pw")).rejects.toThrow(
      /without a proof/,
    );
    expect(client.prove).not.toHaveBeenCalled();
  });

  it("propagates gRPC errors from the start", async () => {
    api.regStart.mockRejectedValue(new Error("ALREADY_EXISTS"));
    const { register } = createAuth(loader);
    await expect(register("taken@test.com", "pw")).rejects.toThrow(
      "ALREADY_EXISTS",
    );
  });

  it("loads the client once and retries a failed load", async () => {
    loader
      .mockRejectedValueOnce(new Error("ZKPP needs WebAssembly"))
      .mockResolvedValue(client);
    const { register } = createAuth(loader);

    await expect(register("bob@test.com", "pw")).rejects.toThrow(
      "ZKPP needs WebAssembly",
    );
    await register("bob@test.com", "pw");
    await register("bob@test.com", "pw");
    expect(loader).toHaveBeenCalledTimes(2);
  });
});

describe("createAuth changePassword", () => {
  const KE2 = new Uint8Array([4, 4]);
  beforeEach(() => {
    api.challenge.mockResolvedValue({
      history: wireContext(),
      credentialResponse: new Uint8Array(),
    });
    api.execute.mockResolvedValue({ registrationResponse: RESPONSE });
    api.changeFinish.mockResolvedValue();
  });

  it("fixes the OPAQUE start in the challenge, executes, proves and finishes", async () => {
    const { changePassword } = createAuth(loader);
    await changePassword({
      credentialId: CRED,
      newPassword: "N3wP@ssword!",
    });

    expect(client.registrationStart).toHaveBeenCalledOnce();
    expect(client.registrationStart).toHaveBeenCalledWith("N3wP@ssword!");
    expect(api.challenge).toHaveBeenCalledWith(CRED, START.request);
    expect(client.loginStart).not.toHaveBeenCalled();
    expect(api.execute).toHaveBeenCalledWith(OPERATION, CRED, new Uint8Array());
    expect(api.evaluate).toHaveBeenCalledWith(OPERATION, HISTORY.blinded);
    expect(client.prove).toHaveBeenCalledWith(
      "N3wP@ssword!",
      START,
      expect.objectContaining({ context: clientContext }),
    );
    expect(api.changeFinish).toHaveBeenCalledWith(
      OPERATION,
      CRED,
      RECORD,
      WIRE_PROOF,
    );
  });

  // The final report comes after the server committed the change: a progress
  // observer that throws on it cannot turn the committed change into a
  // failure the user would retry with a password that no longer applies.
  it("resolves a committed change when the final progress observer throws", async () => {
    const { changePassword } = createAuth(loader);
    await expect(
      changePassword(
        { credentialId: CRED, newPassword: "N3wP@ssword!" },
        (p) => {
          if (p.fraction === 1) throw new Error("gauge unmounted");
        },
      ),
    ).resolves.toBeUndefined();
    expect(api.changeFinish).toHaveBeenCalledOnce();
  });

  // A change without the current password reports its first step before
  // the new password's OPAQUE start and the challenge, and enters it once,
  // so the gauge starts at once and the step's measured time covers them.
  it("reports the protection step before preparing an unconfirmed change", async () => {
    const order: string[] = [];
    vi.mocked(client.registrationStart).mockImplementation(async () => {
      order.push("registrationStart");
      return START;
    });
    const { changePassword } = createAuth(loader);
    await changePassword(
      { credentialId: CRED, newPassword: "N3wP@ssword!" },
      (p) => {
        if (p.fraction === 0 || order.at(-1) !== `step:${p.step}`)
          order.push(`step:${p.step}`);
      },
    );
    expect(order.slice(0, 2)).toEqual(["step:protect", "registrationStart"]);
    expect(order.filter((e) => e === "step:protect")).toHaveLength(1);
  });

  // The current password is proved with a sign-in carried by the change's
  // own steps: KE1 in the challenge beside the new password's request, KE3
  // in execute, before any proof work. The sign-in runs under the change's
  // context (label, operation, digest of that request), so it confirms this
  // change only and a relayed ordinary sign-in cannot stand for it.
  it("proves the current password inside the change, under its context", async () => {
    api.challenge.mockResolvedValue({
      history: wireContext(),
      credentialResponse: KE2,
    });
    const seen: PasswordOperationProgress[] = [];
    const { changePassword } = createAuth(loader);
    await changePassword(
      {
        credentialId: CRED,
        newPassword: "N3wP@ssword!",
        currentPassword: "0ldP@ssword!",
      },
      (p) => seen.push(p),
    );

    const expectedContext = new Uint8Array([
      ...new TextEncoder().encode("SID-PASSWORD-CHANGE-v1"),
      ...OPERATION,
      ...new Uint8Array(
        await crypto.subtle.digest("SHA-256", new Uint8Array(START.request)),
      ),
    ]);
    expect(client.registrationStart).toHaveBeenCalledOnce();
    expect(client.loginStart).toHaveBeenCalledWith("0ldP@ssword!");
    expect(api.challenge).toHaveBeenCalledWith(
      CRED,
      START.request,
      new Uint8Array([1, 2, 3]),
    );
    expect(client.loginFinish).toHaveBeenCalledWith(
      "0ldP@ssword!",
      "login-state",
      KE2,
      expectedContext,
    );
    expect(api.execute).toHaveBeenCalledWith(
      OPERATION,
      CRED,
      new Uint8Array([7, 8, 9]),
    );
    expect(seen[0]).toMatchObject({ step: "protect", fraction: 0 });
  });

  // The new password's OPAQUE start is protection work and is measured as
  // such; confirmation covers only the current password's sign-in, so its
  // time does not teach the protection estimate of registrations and resets.
  it("measures the new password's start as protection, the sign-in as confirmation", async () => {
    api.challenge.mockResolvedValue({
      history: wireContext(),
      credentialResponse: KE2,
    });
    const order: string[] = [];
    vi.mocked(client.registrationStart).mockImplementation(async () => {
      order.push("registrationStart");
      return START;
    });
    vi.mocked(client.loginStart).mockImplementation(async () => {
      order.push("loginStart");
      return { request: new Uint8Array([1, 2, 3]), state: "login-state" };
    });
    const { changePassword } = createAuth(loader);
    await changePassword(
      {
        credentialId: CRED,
        newPassword: "N3wP@ssword!",
        currentPassword: "0ldP@ssword!",
      },
      (p) => {
        if (order.at(-1) !== `step:${p.step}`) order.push(`step:${p.step}`);
      },
    );
    expect(order.slice(0, 4)).toEqual([
      "step:protect",
      "registrationStart",
      "step:confirm",
      "loginStart",
    ]);
    expect(order.filter((e) => e === "step:protect")).toHaveLength(1);
  });

  // A client that stops while the challenge is in flight keeps the operation:
  // its start belongs to that client, so the proof and the record are never
  // asked of a newly loaded one.
  it("finishes the change on the client that started it", async () => {
    const fresh = fakeClient();
    loader.mockReset();
    loader.mockResolvedValueOnce(client).mockResolvedValueOnce(fresh);
    api.challenge.mockImplementation(async () => {
      (client as { stopped: boolean }).stopped = true;
      return { history: wireContext(), credentialResponse: new Uint8Array() };
    });
    const { changePassword } = createAuth(loader);
    await changePassword({
      credentialId: CRED,
      newPassword: "N3wP@ssword!",
    });
    expect(loader).toHaveBeenCalledOnce();
    expect(fresh.prove).not.toHaveBeenCalled();
    expect(fresh.registrationFinish).not.toHaveBeenCalled();
    expect(client.prove).toHaveBeenCalledOnce();
  });

  // A wrong current password fails in the client's own sign-in; the server
  // already counted the guess when it issued KE2, so the change stops here
  // with an error the form can name, and nothing more is sent.
  it("stops at a wrong current password", async () => {
    api.challenge.mockResolvedValue({
      history: wireContext(),
      credentialResponse: KE2,
    });
    const refused = new Error("invalid login");
    refused.name = "ZkppInvalidLoginError";
    vi.mocked(client.loginFinish).mockRejectedValue(refused);
    const { changePassword } = createAuth(loader);
    await expect(
      changePassword({
        credentialId: CRED,
        newPassword: "N3wP@ssword!",
        currentPassword: "wrong",
      }),
    ).rejects.toBeInstanceOf(WrongCurrentPasswordError);
    expect(api.execute).not.toHaveBeenCalled();
    expect(client.prove).not.toHaveBeenCalled();
  });

  // Only a sign-in the client refused is a wrong password: a malformed
  // response or another fault comes through as itself, so the form does not
  // ask for a password that was never judged.
  it("reports a sign-in failure other than a refusal as itself", async () => {
    api.challenge.mockResolvedValue({
      history: wireContext(),
      credentialResponse: KE2,
    });
    const fault = new Error("response: invalid length");
    vi.mocked(client.loginFinish).mockRejectedValue(fault);
    const { changePassword } = createAuth(loader);
    await expect(
      changePassword({
        credentialId: CRED,
        newPassword: "N3wP@ssword!",
        currentPassword: "0ldP@ssword!",
      }),
    ).rejects.toBe(fault);
    expect(api.execute).not.toHaveBeenCalled();
  });

  // An empty current password is a password the user gave, not an omitted
  // one: the change proves it and refuses it, instead of going on unconfirmed.
  it("proves an empty current password instead of skipping the proof", async () => {
    api.challenge.mockResolvedValue({
      history: wireContext(),
      credentialResponse: KE2,
    });
    const refused = new Error("invalid login");
    refused.name = "ZkppInvalidLoginError";
    vi.mocked(client.loginFinish).mockRejectedValue(refused);
    const { changePassword } = createAuth(loader);
    await expect(
      changePassword({
        credentialId: CRED,
        newPassword: "N3wP@ssword!",
        currentPassword: "",
      }),
    ).rejects.toBeInstanceOf(WrongCurrentPasswordError);
    expect(client.loginStart).toHaveBeenCalledWith("");
    expect(api.execute).not.toHaveBeenCalled();
  });

  // A client that stopped answering is a fault, not a wrong password: its
  // own error comes through.
  it("reports a stopped client as itself", async () => {
    api.challenge.mockResolvedValue({
      history: wireContext(),
      credentialResponse: KE2,
    });
    const stopped = new Error("the worker stopped");
    vi.mocked(client.loginFinish).mockImplementation(async () => {
      (client as { stopped: boolean }).stopped = true;
      throw stopped;
    });
    const { changePassword } = createAuth(loader);
    await expect(
      changePassword({
        credentialId: CRED,
        newPassword: "N3wP@ssword!",
        currentPassword: "0ldP@ssword!",
      }),
    ).rejects.toBe(stopped);
    expect(api.execute).not.toHaveBeenCalled();
  });

  it("stops before executing when the challenge prepared no operation", async () => {
    api.challenge.mockResolvedValue({
      history: undefined,
      credentialResponse: new Uint8Array(),
    });
    const { changePassword } = createAuth(loader);
    await expect(
      changePassword({ credentialId: CRED, newPassword: "pw" }),
    ).rejects.toThrow(/did not prepare/);
    expect(api.execute).not.toHaveBeenCalled();
    expect(client.prove).not.toHaveBeenCalled();
  });

  it("propagates a refused history (password reused) from the finish", async () => {
    api.changeFinish.mockRejectedValue(new Error("PASSWORD_REUSED"));
    const { changePassword } = createAuth(loader);
    await expect(
      changePassword({ credentialId: CRED, newPassword: "pw" }),
    ).rejects.toThrow("PASSWORD_REUSED");
  });
});

describe("createAuth resetPassword", () => {
  beforeEach(() => {
    api.executeReset.mockResolvedValue({ registrationResponse: RESPONSE });
    api.completeReset.mockResolvedValue({
      sessionId: SESSION,
      expiresIn: 3600,
    });
  });

  // The reset is named by its operation alone: the operation carries the
  // verified reset's authority, so no reset session travels with it.
  it("executes the OPAQUE start under the reset operation and completes with the proof", async () => {
    const { resetPassword } = createAuth(loader);
    const done = await resetPassword(wireContext(), "N3wP@ssword!");

    expect(api.executeReset).toHaveBeenCalledWith(OPERATION, START.request);
    expect(api.completeReset).toHaveBeenCalledWith(
      OPERATION,
      RECORD,
      WIRE_PROOF,
    );
    expect(done.sessionId).toBe(SESSION);
  });

  it("refuses a verification that prepared no operation", async () => {
    const { resetPassword } = createAuth(loader);
    await expect(resetPassword(undefined, "pw")).rejects.toThrow(
      /did not prepare/,
    );
    expect(client.registrationStart).not.toHaveBeenCalled();
  });
});

describe("createAuth login", () => {
  beforeEach(() => {
    api.loginStart.mockResolvedValue({
      credentialResponse: new Uint8Array([4, 5, 6]),
      loginId: LOGIN,
    });
    api.loginFinish.mockResolvedValue({
      sessionId: SESSION,
      expiresIn: BigInt(3600),
      secondFactors: [],
      enrollableFactors: [],
      pending: null,
    });
  });

  // The finish names the login its start began, by the identifier the start
  // answered, not by any state of the login.
  it("signs in with the Pallas client in two round trips", async () => {
    const { login } = createAuth(loader);
    const steps: number[] = [];
    const result = await login("alice@test.com", "pw", (s) => steps.push(s));

    expect(client.loginStart).toHaveBeenCalledWith("pw");
    expect(api.loginStart).toHaveBeenCalledWith(
      "alice@test.com",
      new Uint8Array([1, 2, 3]),
    );
    expect(client.loginFinish).toHaveBeenCalledWith(
      "pw",
      "login-state",
      new Uint8Array([4, 5, 6]),
      new Uint8Array(),
    );
    expect(api.loginFinish).toHaveBeenCalledWith(
      "alice@test.com",
      new Uint8Array([7, 8, 9]),
      LOGIN,
    );
    expect(steps).toEqual([1, 2, 3]);
    // The result carries no credential: the browser holds the session
    // cookie the answer set.
    expect(result).toEqual({
      sessionId: SESSION,
      expiresIn: 3600,
      pending: null,
    });
  });

  // A sign-in owing its second factor states it, for the page to continue
  // to the factor instead of into the app.
  it("states the second factor the sign-in owes", async () => {
    const pending = { secondFactors: [1], enrollableFactors: [] };
    api.loginFinish.mockResolvedValue({
      sessionId: SESSION,
      expiresIn: BigInt(300),
      secondFactors: [1],
      enrollableFactors: [],
      pending,
    });
    const { login } = createAuth(loader);
    const result = await login("alice@test.com", "pw");
    expect(result.pending).toEqual(pending);
  });

  // Regression: a password sign-in asked for a CAPTCHA was refused for
  // good; no page solved it. The proof of work is solved and the whole
  // sign-in is made again, a new login since the first one's state is spent,
  // with the pass going out on its finish.
  it("passes a CAPTCHA the issuer asks for and signs in again", async () => {
    api.loginFinish
      .mockRejectedValueOnce(
        captchaRequired(
          CaptchaChallenge.create({
            challengeId: "aa:1:1:sig",
            kind: CaptchaKind.SID_POW,
            difficulty: 1,
          }),
        ),
      )
      .mockImplementationOnce(async () => {
        passes.push(spendCaptchaPass());
        return {
          sessionId: SESSION,
          expiresIn: BigInt(3600),
          secondFactors: [],
          enrollableFactors: [],
          pending: null,
        };
      });
    vi.mocked(verifyCaptcha).mockResolvedValue({
      verified: true,
      bypassToken: "pass-1",
    });
    const passes: Record<string, string>[] = [];

    const { login } = createAuth(loader);
    const result = await login("alice@test.com", "pw");

    expect(result.sessionId).toBe(SESSION);
    expect(api.loginStart).toHaveBeenCalledTimes(2);
    expect(api.loginFinish).toHaveBeenCalledTimes(2);
    expect(verifyCaptcha).toHaveBeenCalledWith(
      "aa:1:1:sig",
      expect.any(String),
    );
    expect(passes).toEqual([{ "captcha-pass": "pass-1" }]);
  });

  // A wrong password showed the client's own "invalid login" to the user; it
  // is the sign-in's refusal, and nothing more is sent.
  it("reports a wrong password as a refused sign-in", async () => {
    const refused = new Error("invalid login");
    refused.name = "ZkppInvalidLoginError";
    vi.mocked(client.loginFinish).mockRejectedValue(refused);
    const { login } = createAuth(loader);
    const failure = await login("alice@test.com", "wrong").catch((e) => e);
    expect(failure).toBeInstanceOf(SignInRefusedError);
    expect((failure as SignInRefusedError).cause).toBe(refused);
    expect(api.loginFinish).not.toHaveBeenCalled();
  });

  // Only the client's refusal judged the password: a malformed response or
  // another fault comes through as itself.
  it("reports a sign-in failure other than a refusal as itself", async () => {
    const fault = new Error("response: invalid length");
    vi.mocked(client.loginFinish).mockRejectedValue(fault);
    const { login } = createAuth(loader);
    await expect(login("alice@test.com", "pw")).rejects.toBe(fault);
    expect(api.loginFinish).not.toHaveBeenCalled();
  });
});
