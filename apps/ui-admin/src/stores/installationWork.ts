import { defineStore } from "pinia";
import { ref } from "vue";
import { AdminServiceClient } from "@structured-id/proto/sid/v1/admin/admin.client";
import type { InstallationWorkEnrollment } from "@structured-id/proto/sid/v1/admin/admin";
import { EnrollmentServiceClient } from "@structured-id/proto/sid/v1/admin/enrollment.client";
import { AdministratorClaim } from "@structured-id/proto/sid/v1/admin/enrollment";
import { getAccountTransport } from "@structured-id/ui-core";

/** The message of a failed call, or `fallback`. */
function message(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

/**
 * The installation's local administrative Work, as the console offers it to
 * a centrally managed (hosted) site administered through federated sign-in:
 * the step creates the one Work, or returns it, and opens its first
 * password's enrollment context for the administrator who created it.
 */
export const useInstallationWorkStore = defineStore("installationWork", () => {
  /** Whether the installation is centrally managed; null until read. */
  const offered = ref<boolean | null>(null);
  /**
   * The enrollment context the last step opened for this administrator,
   * null when it opened none (another administrator's Work, or one whose
   * password is set).
   */
  const enrollment = ref<InstallationWorkEnrollment | null>(null);
  /** Whether the step answered at least once in this view. */
  const answered = ref(false);
  const busy = ref(false);
  const error = ref<string | null>(null);

  /** Read whether the installation offers the step. */
  async function fetchOffered() {
    try {
      const { response } = await new EnrollmentServiceClient(
        getAccountTransport(),
      ).getInstanceStatus({});
      offered.value = response.claim === AdministratorClaim.UNAVAILABLE;
    } catch (err) {
      error.value = message(err, "Failed to read the installation's status");
    }
  }

  /**
   * Take the step: the Work is created or returned, and its enrollment
   * context opened when this administrator is to set its first password.
   * Taken again, it opens a new context while the password is not set.
   */
  async function create() {
    busy.value = true;
    error.value = null;
    try {
      const { response } = await new AdminServiceClient(
        getAccountTransport(),
      ).createInstallationWork({});
      enrollment.value = response.enrollment ?? null;
      answered.value = true;
    } catch (err) {
      error.value = message(err, "Failed to create the local account");
    } finally {
      busy.value = false;
    }
  }

  /** Forget the context once its password is set. */
  function endEnrollment() {
    enrollment.value = null;
  }

  /**
   * Offer the step again after its context ended before the password was
   * set: the next step opens a new one.
   */
  function offerAgain() {
    enrollment.value = null;
    answered.value = false;
  }

  return {
    offered,
    enrollment,
    answered,
    busy,
    error,
    fetchOffered,
    create,
    endEnrollment,
    offerAgain,
  };
});
