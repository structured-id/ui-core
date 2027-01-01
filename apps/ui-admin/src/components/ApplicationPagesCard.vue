<template>
  <q-form class="q-gutter-md" @submit="save">
    <div class="text-subtitle2">Authentication pages</div>
    <div class="text-caption text-grey">
      Pages this application's own frontend serves for sign-in and emailed
      links. Without a page here, users sign in, register and recover their
      accounts on the installation's own pages. A reset or sign-in link the
      application itself requests needs its page here.
    </div>
    <q-input
      v-model.trim="form.frontendUrl"
      outlined
      label="Frontend address"
      placeholder="https://app.example.com/prefix"
      hint="Where the frontend is served, with its path prefix if it has one"
      :rules="[frontendRule]"
      data-test="frontend-url"
    />
    <q-input
      v-for="page in PAGES"
      :key="page.field"
      v-model.trim="form[page.field]"
      outlined
      dense
      :label="page.label"
      :hint="address(form[page.field]) ?? page.without"
      :rules="[pathRule]"
      :data-test="page.field"
    />
    <div class="row q-gutter-sm">
      <q-btn
        flat
        dense
        no-caps
        color="primary"
        label="Use the standard account pages"
        data-test="standard-pages"
        @click="useStandard"
      />
      <q-btn
        v-if="stored.frontendUrl"
        flat
        dense
        no-caps
        color="negative"
        label="Remove all pages"
        data-test="remove-pages"
        @click="Object.assign(form, NO_PAGES)"
      />
    </div>
    <div class="text-caption text-grey">
      A change applies to new requests. A link already requested keeps the
      address it was requested for, so the former address must keep serving it.
      Removing a page ends the links not sent yet and the invite links to it.
    </div>
    <q-toggle
      v-if="stored.frontendUrl"
      v-model="endPrevious"
      label="The former addresses no longer serve this application"
      data-test="end-previous"
    />
    <div v-if="endPrevious" class="text-caption text-grey">
      Nothing more is sent to an address these pages had before, and invites
      made for one lose their link. This cannot be undone.
    </div>
    <q-btn
      type="submit"
      color="primary"
      no-caps
      label="Save pages"
      :loading="store.loading"
      :disable="!changed && !endPrevious"
      data-test="save-pages"
    />
  </q-form>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { useQuasar } from "quasar";
import {
  ApplicationPages,
  type Application,
} from "@structured-id/proto/sid/v1/projects/projects";
import { ACCOUNT_PATHS } from "@structured-id/ui-core/profile/account/paths";
import { useApplicationsStore } from "#admin/stores/applications";

const props = defineProps<{ application: Application }>();

const $q = useQuasar();
const store = useApplicationsStore();

type PathField = Exclude<keyof ApplicationPages, "frontendUrl">;

/**
 * A mailed link without a page. Naming the application in the request asks
 * for its page, which there is none of; a user who came to the
 * installation's sign-in page gets that page's own link.
 */
const NO_LINK_PAGE =
  "Without it, its own requests are refused and send nothing. The installation's sign-in page still mails a link to its own page";

/** The pages by purpose, and what happens without one. */
const PAGES: { field: PathField; label: string; without: string }[] = [
  {
    field: "signInPath",
    label: "Sign-in",
    without: "Users sign in on the installation's page",
  },
  {
    field: "registrationPath",
    label: "Registration",
    without: "Users register on the installation's page",
  },
  {
    field: "passwordResetPath",
    label: "Password reset link",
    without: NO_LINK_PAGE,
  },
  {
    field: "invitationPath",
    label: "Invite link",
    without: "No one can be invited to this application",
  },
  {
    field: "magicLinkPath",
    label: "Sign-in link",
    without: NO_LINK_PAGE,
  },
  {
    field: "returnPath",
    label: "Return after a reset on the installation's page",
    without: "No return to the application is offered",
  },
];

const NO_PAGES = ApplicationPages.create();

const stored = computed(() => props.application.pages ?? NO_PAGES);
const form = reactive(ApplicationPages.create());
const endPrevious = ref(false);

// Another application, or other pages stored: what is being entered belongs
// to the former. A save of another section answers the same pages.
watch(
  () => JSON.stringify([props.application.id, stored.value]),
  () => {
    Object.assign(form, NO_PAGES, stored.value);
    endPrevious.value = false;
  },
  { immediate: true },
);

const fields = ["frontendUrl", ...PAGES.map((p) => p.field)] as const;
const changed = computed(() =>
  fields.some((field) => form[field] !== stored.value[field]),
);

/** The whole address of `path`, as the installation joins it. */
function address(path: string): string | undefined {
  return path && form.frontendUrl
    ? form.frontendUrl.replace(/\/$/, "") + path
    : undefined;
}

const frontendRule = (v: string) =>
  !!v ||
  PAGES.every((page) => !form[page.field]) ||
  "Required for the pages below";

const pathRule = (v: string) =>
  !v || v.startsWith("/") || "A path under the frontend, starting with /";

function useStandard() {
  form.signInPath = ACCOUNT_PATHS.signIn;
  form.registrationPath = ACCOUNT_PATHS.registration;
  form.passwordResetPath = ACCOUNT_PATHS.passwordReset;
  form.invitationPath = ACCOUNT_PATHS.invitation;
  form.magicLinkPath = ACCOUNT_PATHS.magicLink;
}

async function save() {
  try {
    await store.updateApplication({
      id: props.application.id,
      ...(changed.value ? { pages: ApplicationPages.create(form) } : {}),
      endPreviousPages: endPrevious.value,
    });
    endPrevious.value = false;
    $q.notify({ type: "positive", message: "Authentication pages saved" });
  } catch {
    $q.notify({ type: "negative", message: store.error || "Save failed" });
  }
}
</script>
