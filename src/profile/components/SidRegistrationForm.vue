<template>
  <q-card flat bordered>
    <q-card-section>
      <slot name="header">
        <div class="text-h6">{{ title }}</div>
        <div class="text-caption text-grey">{{ subtitle }}</div>
      </slot>
    </q-card-section>

    <q-separator />

    <q-card-section>
      <q-banner
        v-if="claimRequired"
        class="bg-info text-white q-mb-md"
        rounded
        dense
        icon="sym_o_admin_panel_settings"
      >
        {{ claimRequiredText }}
      </q-banner>

      <q-banner
        v-if="inviteRequired && !inviteCode && !claimRequired"
        class="bg-warning text-dark q-mb-md"
        rounded
        dense
        icon="sym_o_lock"
      >
        {{ inviteRequiredText }}
      </q-banner>

      <q-banner
        v-if="message && !ceremony"
        class="q-mb-md"
        :class="held ? 'bg-grey-3' : 'bg-negative text-white'"
        rounded
        dense
        role="status"
        data-test="message"
      >
        {{ message }}
      </q-banner>

      <q-banner
        v-if="success && !ceremony"
        class="bg-positive text-white q-mb-md"
        rounded
        dense
      >
        {{ successText }}
      </q-banner>

      <!-- While the operation runs the ceremony takes the fields' place;
           an application's own `progress` slot replaces the ceremony. -->
      <template v-if="ceremony">
        <slot name="progress" :progress="progress">
          <sid-password-ceremony
            :progress="progress"
            :outcome="ceremony"
            :fields="showConfirmPassword ? 2 : 1"
            :length="password.length"
            :accepted-text="acceptedText"
            :refused-text="error ?? undefined"
            @settled="onSettled"
          />
        </slot>
      </template>

      <q-form
        v-show="!ceremony && !success"
        @submit.prevent="onSubmit"
        class="q-gutter-y-md"
      >
        <q-input
          v-if="claimRequired"
          v-model="claimToken"
          :type="showClaimToken ? 'text' : 'password'"
          :label="claimTokenLabel"
          :hint="claimTokenHint"
          outlined
          autocomplete="off"
          spellcheck="false"
          :disable="locked"
          :rules="[(v: string) => !!v.trim() || claimTokenRequiredText]"
          :error="!!fieldErrors.claimToken"
          :error-message="fieldErrors.claimToken"
          data-test="claim-token"
          @update:model-value="fieldErrors.claimToken = undefined"
        >
          <template v-slot:prepend>
            <q-icon name="sym_o_key" />
          </template>
          <template v-slot:append>
            <q-icon
              :name="
                showClaimToken ? 'sym_o_visibility_off' : 'sym_o_visibility'
              "
              class="cursor-pointer"
              @click="showClaimToken = !showClaimToken"
            />
          </template>
        </q-input>

        <q-input
          v-if="showInviteField"
          v-model="inviteCode"
          :label="inviteCodeLabel"
          outlined
          :disable="locked || inviteFromUrl"
          maxlength="8"
          mask="XXXXXXXX"
          :rules="
            inviteRequired ? [(v: string) => !!v || inviteCodeRequiredText] : []
          "
          :hint="inviteCodeHint"
          :error="!!fieldErrors.inviteCode"
          :error-message="fieldErrors.inviteCode"
          @update:model-value="fieldErrors.inviteCode = undefined"
        >
          <template v-slot:prepend>
            <q-icon name="sym_o_vpn_key" />
          </template>
          <template v-slot:append>
            <q-chip
              v-if="inviteFromUrl"
              color="positive"
              text-color="white"
              dense
              size="sm"
              icon="sym_o_link"
              :label="inviteFromUrlLabel"
            />
          </template>
        </q-input>

        <sid-principal-input
          v-model="identifier"
          :disable="locked"
          :label="identifierLabel"
          :types="principalTypes"
          :texts="principalTexts"
          :lazy-rules="false"
          :min-username-length="effectiveUsernameMinLength"
          :field-error="fieldErrors.principal"
          data-test="principal"
          @update:model-value="fieldErrors.principal = undefined"
          @update:principal-type="principalType = $event"
          @update:valid="principalValid = $event"
        />

        <slot name="extra-fields" />

        <q-input
          ref="passwordRef"
          v-model="password"
          :type="showPassword ? 'text' : 'password'"
          :label="passwordLabel"
          outlined
          :disable="locked"
          :lazy-rules="false"
          :rules="passwordRules"
          :error="!!fieldErrors.password"
          :error-message="fieldErrors.password"
          data-test="password"
          @update:model-value="onPasswordInput"
        >
          <template v-slot:prepend>
            <q-icon name="sym_o_lock" />
          </template>
          <template v-slot:append>
            <q-icon
              :name="showPassword ? 'sym_o_visibility_off' : 'sym_o_visibility'"
              class="cursor-pointer"
              @click="showPassword = !showPassword"
            />
          </template>
        </q-input>

        <q-input
          v-if="showConfirmPassword"
          ref="confirmRef"
          v-model="confirmPassword"
          :type="showPassword ? 'text' : 'password'"
          :label="confirmPasswordLabel"
          outlined
          :disable="locked"
          :lazy-rules="false"
          :rules="[
            (v: string) => !!v || passwordRequiredText,
            (v: string) => v === password || passwordsMismatchText,
          ]"
          data-test="confirm-password"
        >
          <template v-slot:prepend>
            <q-icon name="sym_o_lock" />
          </template>
        </q-input>

        <q-btn
          ref="submitRef"
          type="submit"
          :label="submitLabel"
          color="primary"
          class="full-width"
          :loading="loading || (held && heldBusy)"
          :disable="!submittable"
          data-test="submit"
        />
      </q-form>

      <slot name="links">
        <div v-if="loginUrl" class="text-center q-mt-md text-body2">
          {{ haveAccountText }}
          <router-link :to="loginUrl" class="text-primary">
            {{ loginLinkText }}
          </router-link>
        </div>
      </slot>
    </q-card-section>

    <slot name="footer" />
  </q-card>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, useSlots } from "vue";
import { SidPasswordCeremony, SidPrincipalInput } from "../../quasar";
import type { CeremonyOutcome } from "../../quasar";
import type { PasswordOperationProgress } from "../composables/useAuth";
import { getPasswordPolicy } from "../composables/useAuthApi";
import {
  defaultPasswordRuleText,
  failedPasswordRule,
  usePasswordPolicy,
  type PasswordPolicy,
  type PasswordRuleText,
} from "../composables/usePasswordPolicy";

// Minimal QInput shape — we only use validate(). Avoids importing 'quasar' at
// type level (it's a peer dep, not present during ui-core typecheck).
interface ValidatableInput {
  validate: () => boolean | Promise<boolean>;
}
import type {
  AcceptedPrincipalType,
  PrincipalInputTexts,
  PrincipalType,
} from "../../quasar";
import { normalizePrincipal, refusalMessage, rpcRefusal } from "../../index";
import { REQUIRED_FIELD_TEXT } from "../../utils/validators";

/** What the form collected besides the identifier and password. */
export interface RegistrationExtras {
  /** Invite code, when the enrollment policy asks for one. */
  inviteCode?: string;
  /** Instance claim token from the service log, while the installation has no administrator. */
  claimToken?: string;
}

void SidPrincipalInput;
void SidPasswordCeremony;

const props = withDefaults(
  defineProps<{
    /** Card title */
    title?: string;
    /** Card subtitle */
    subtitle?: string;
    /** Submit button label */
    submitLabel?: string;
    /** Identifier input label */
    identifierLabel?: string;
    /** Password input label */
    passwordLabel?: string;
    /** Confirm password input label */
    confirmPasswordLabel?: string;
    /** Password required validation text */
    passwordRequiredText?: string;
    /** What a password that fails a policy minimum is told. */
    passwordRuleText?: PasswordRuleText;
    /** Loads the server's password policy. */
    passwordPolicyFn?: () => Promise<PasswordPolicy>;
    /** Passwords mismatch validation text */
    passwordsMismatchText?: string;
    /** Invite code input label */
    inviteCodeLabel?: string;
    /** Invite code required validation text */
    inviteCodeRequiredText?: string;
    /** Invite code hint text */
    inviteCodeHint?: string;
    /** Invite "from link" chip label */
    inviteFromUrlLabel?: string;
    /** Invite required banner text */
    inviteRequiredText?: string;
    /** Success banner text */
    successText?: string;
    /** "Already have an account?" text */
    haveAccountText?: string;
    /** "Sign in" link text */
    loginLinkText?: string;
    /** Route to login page (if set, shows login link) */
    loginUrl?: string;
    /** Whether invite code is required */
    inviteRequired?: boolean;
    /** Pre-filled invite code (e.g. from URL) */
    initialInviteCode?: string;
    /**
     * The installation's local claim is open (GetInstanceStatus `OPEN`). The
     * form then asks for the claim token and the new account becomes
     * administrator; the invite code is not asked for.
     */
    claimRequired?: boolean;
    /** Claim token input label */
    claimTokenLabel?: string;
    /** Claim token hint text */
    claimTokenHint?: string;
    /** Claim token required validation text */
    claimTokenRequiredText?: string;
    /** Banner shown while the installation waits for its first administrator */
    claimRequiredText?: string;
    /** External register function; `onProgress` drives the progress gauge. */
    registerFn: (
      identifier: string,
      password: string,
      extras: RegistrationExtras,
      onProgress?: (p: PasswordOperationProgress) => void,
    ) => Promise<void>;
    /** What the ceremony says once the account is created. */
    acceptedText?: string;
    /** Show confirm-password field with match validation. Default true. */
    showConfirmPassword?: boolean;
    /**
     * The shortest username an ordinary registration admits; the instance's
     * registration settings give it (6 on the global namespace).
     */
    usernameMinLength?: number;
    /**
     * The shortest username the claim registration admits: the
     * installation's first administrator may take a short name, nobody else.
     */
    claimUsernameMinLength?: number;
    /**
     * The principal types this registration admits, from the instance's
     * registration settings or the scenario (the platform claim at SaaS
     * central takes email only). Default: every type.
     */
    principalTypes?: AcceptedPrincipalType[];
    /** Replacements for the identifier field's texts. */
    principalTexts?: Partial<PrincipalInputTexts>;
    /**
     * A submitted registration whose outcome is not known yet: the fields
     * keep what was submitted and cannot be edited, and the button (or
     * Enter) submits again so that `registerFn` continues that registration
     * rather than registering anything new.
     */
    held?: boolean;
    /**
     * The one status line the application gives (a countdown to its retry,
     * why the registration is not confirmed, or how its own retry ended),
     * shown in place of the form's own message while set.
     */
    status?: string;
    /**
     * While held: what the button (and Enter) does instead of submitting,
     * such as stopping a pending automatic retry.
     */
    heldAction?: () => void;
    /** While held: the application is repeating a step itself. */
    heldBusy?: boolean;
  }>(),
  {
    title: "Create account",
    subtitle: "Set up your StructuredID account",
    submitLabel: "Create account",
    // Without one the field names the admitted types.
    identifierLabel: undefined,
    passwordLabel: "Password",
    confirmPasswordLabel: "Confirm password",
    passwordRequiredText: REQUIRED_FIELD_TEXT,
    passwordRuleText: defaultPasswordRuleText,
    passwordPolicyFn: getPasswordPolicy,
    passwordsMismatchText: "Passwords do not match",
    inviteCodeLabel: "Invite code",
    inviteCodeRequiredText: "Invite code required",
    inviteCodeHint: "8-character code from your administrator",
    inviteFromUrlLabel: "From link",
    inviteRequiredText:
      "Registration requires an invite code. Contact your administrator for access.",
    successText: "Account created. Signing you in\u2026",
    haveAccountText: "Already have an account?",
    loginLinkText: "Sign in",
    loginUrl: undefined,
    inviteRequired: false,
    initialInviteCode: "",
    claimRequired: false,
    claimTokenLabel: "Claim token",
    claimTokenHint: "The sidclaim_ token from the service log",
    claimTokenRequiredText: "Claim token required",
    claimRequiredText:
      "This installation has no administrator yet. Enter the claim token from the service log; the account you create becomes its administrator.",
    showConfirmPassword: true,
    usernameMinLength: 6,
    claimUsernameMinLength: 3,
    principalTypes: () => ["email", "phone", "username"],
    principalTexts: () => ({}),
    acceptedText: "Account created",
    held: false,
    status: undefined,
    heldAction: undefined,
    heldBusy: false,
  },
);

/** The one message the form shows: the application's status, or its own. */
const message = computed(() => props.status || error.value);

// Released, the fields are editable again and the held message no longer
// describes anything: the form starts without it.
watch(
  () => props.held,
  (held) => {
    if (!held) error.value = null;
  },
);

/** The fields are read-only while a submission runs or is held. */
const locked = computed(() => loading.value || props.held);

/**
 * Whether the button submits. A held registration continues with what was
 * submitted, so the fields' current state does not gate it.
 */
const submittable = computed(
  () =>
    props.held ||
    (principalValid.value &&
      !!password.value &&
      (!props.showConfirmPassword || !!confirmPassword.value) &&
      (!props.claimRequired || !!claimToken.value.trim()) &&
      (!props.inviteRequired || props.claimRequired || !!inviteCode.value)),
);

// The claim registration is a scenario of its own: its admission rules are
// fixed here until the instance's flow configuration can set them.
const effectiveUsernameMinLength = computed(() =>
  props.claimRequired ? props.claimUsernameMinLength : props.usernameMinLength,
);

/**
 * What the server said about each field of the request, shown under it until
 * the field is edited. The request fields are the registration Start's.
 */
const fieldErrors = ref<{
  principal?: string;
  claimToken?: string;
  inviteCode?: string;
  password?: string;
}>({});

/** Request field → form field. */
const FIELD_OF: Record<string, keyof typeof fieldErrors.value> = {
  principal: "principal",
  claim_token: "claimToken",
  invite_code: "inviteCode",
  password: "password",
};

const emit = defineEmits<{
  success: [data: { identifier: string; principalType: string }];
  error: [error: Error];
}>();

defineSlots<{
  header?: () => unknown;
  /** Replaces the ceremony while the operation runs; the form closes when it ends. */
  progress?: (props: { progress: PasswordOperationProgress | null }) => unknown;
  "extra-fields"?: () => unknown;
  links?: () => unknown;
  footer?: () => unknown;
}>();
const slots = useSlots();
/** Longest a `progress` slot holds the final report when no frame paints. */
const PAINT_FALLBACK_MS = 250;

const identifier = ref("");
const principalType = ref<PrincipalType>("unknown");
const principalValid = ref(false);
const password = ref("");
const confirmPassword = ref("");
const showPassword = ref(false);
const loading = ref(false);
const error = ref<string | null>(null);
const success = ref(false);
const progress = ref<PasswordOperationProgress | null>(null);
/** The running or closing ceremony; null while the fields are shown. */
const ceremony = ref<CeremonyOutcome | null>(null);
/** What the form announces once the ceremony has closed. */
let announce: (() => void) | undefined;
/** The identifier of the last submission, as the form normalized it. */
let lastSubmitted: ReturnType<typeof normalizePrincipal> | null = null;

const passwordRef = ref<ValidatableInput | null>(null);
const confirmRef = ref<ValidatableInput | null>(null);
const submitRef = ref<{ $el: HTMLElement } | null>(null);

// A held registration's fields are disabled and the button is the only
// control left: whenever it becomes usable again the keyboard focus goes to
// it, so Enter reaches it (a submission blurred the focus, and a button
// spinning while its application repeats a step cannot keep it).
watch(
  () =>
    props.held && !props.heldBusy && !loading.value && ceremony.value === null,
  async (usable) => {
    if (!usable) return;
    await nextTick();
    submitRef.value?.$el.focus();
  },
);

const { policy } = usePasswordPolicy(props.passwordPolicyFn);

const passwordRules = computed(() => [
  (v: string) => !!v || props.passwordRequiredText,
  (v: string) => {
    const failed = policy.value && failedPasswordRule(v, policy.value);
    return !failed || props.passwordRuleText(failed.rule, failed.count);
  },
]);

// Re-validate confirm field whenever password changes (eager match feedback).
watch(password, () => {
  if (confirmPassword.value) confirmRef.value?.validate();
});

function onPasswordInput() {
  // What the server said about the password was about its earlier value.
  fieldErrors.value.password = undefined;
  // Trigger downstream confirm re-validation immediately (don't wait for blur).
  if (confirmPassword.value) confirmRef.value?.validate();
}

const inviteCode = ref(props.initialInviteCode);
const inviteFromUrl = ref(!!props.initialInviteCode);
// While unclaimed the claim token is the only admission, whatever the mode.
const showInviteField = computed(
  () => !props.claimRequired && (props.inviteRequired || !!inviteCode.value),
);

const claimToken = ref("");
const showClaimToken = ref(false);

async function onSubmit() {
  // A running submission is not started twice (a repeated Enter).
  if (loading.value || (props.held && props.heldBusy)) return;
  // A held registration's button does what its application says, such as
  // stopping a pending retry, without starting a submission.
  if (props.held && props.heldAction) {
    props.heldAction();
    return;
  }
  if (
    !props.held &&
    props.showConfirmPassword &&
    password.value !== confirmPassword.value
  ) {
    error.value = props.passwordsMismatchText;
    return;
  }

  /** The failure was held: nothing of this attempt is left to settle. */
  let heldFailure = false;
  loading.value = true;
  error.value = null;
  fieldErrors.value = {};
  progress.value = null;
  ceremony.value = "running";
  // A phone's keyboard would cover the ceremony.
  (document.activeElement as HTMLElement | null)?.blur?.();

  try {
    // A held registration continues as it was submitted: the identifier the
    // form normalized then, not whatever the locked field shows now.
    const normalized =
      props.held && lastSubmitted
        ? lastSubmitted
        : normalizePrincipal(
            identifier.value,
            effectiveUsernameMinLength.value,
          );
    lastSubmitted = normalized;
    const extras: RegistrationExtras = props.claimRequired
      ? { claimToken: claimToken.value.trim() }
      : { inviteCode: inviteCode.value || undefined };
    await props.registerFn(normalized.value, password.value, extras, (p) => {
      progress.value = p;
    });
    announce = () => {
      success.value = true;
      emit("success", {
        identifier: normalized.value,
        principalType: normalized.type,
      });
    };
    ceremony.value = "accepted";
  } catch (e) {
    success.value = false;
    const err = e instanceof Error ? e : new Error("Registration failed");
    // A violation of a field the form shows goes under that field, all of a
    // field's together; the banner keeps the rest (a field not shown now
    // included), or the general reason when nothing is left.
    const shown: Record<keyof typeof fieldErrors.value, boolean> = {
      principal: true,
      password: true,
      claimToken: props.claimRequired,
      inviteCode: showInviteField.value,
    };
    const rest: string[] = [];
    for (const v of rpcRefusal(e)?.fieldViolations ?? []) {
      const field = FIELD_OF[v.field];
      if (field && shown[field]) {
        const before = fieldErrors.value[field];
        fieldErrors.value[field] = before ? `${before}; ${v.text}` : v.text;
      } else {
        rest.push(v.text);
      }
    }
    const bound = Object.keys(fieldErrors.value).length > 0;
    error.value = rest.length
      ? rest.join("; ")
      : bound
        ? null
        : refusalMessage(e, "Registration failed");
    // The application's answer to this failure reaches the props after its
    // render: by then it either holds the registration or lets it fail.
    await nextTick();
    if (props.held) {
      // Not a refusal: the outcome is unknown and the application says so in
      // its status line. Nothing is animated as refused; the fields, the
      // status and the button come back at once.
      heldFailure = true;
      error.value = null;
      progress.value = null;
      ceremony.value = null;
      emit("error", err);
    } else {
      announce = () => emit("error", err);
      ceremony.value = "refused";
    }
  } finally {
    loading.value = false;
  }
  // A `progress` slot has no closing animation to wait for, but the final
  // report came in this same turn: the slot keeps it for one painted frame
  // (the second animation frame runs after the first has been painted). A
  // background tab may run no frames at all, so a timer settles it then;
  // whichever comes first settles, once. A held failure already closed its
  // attempt; a late settlement would close the retry that follows it.
  if (slots.progress && !heldFailure) {
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      clearTimeout(fallback);
      onSettled();
    };
    const fallback = setTimeout(settle, PAINT_FALLBACK_MS);
    requestAnimationFrame(() => requestAnimationFrame(settle));
  }
}

/**
 * The ceremony closed and gives way: a refusal to the fields with its
 * reason, an acceptance to the success text. Then the result is told.
 */
function onSettled() {
  ceremony.value = null;
  progress.value = null;
  announce?.();
  announce = undefined;
}
</script>
