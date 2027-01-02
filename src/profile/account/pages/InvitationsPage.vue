<template>
  <q-page padding class="page">
    <div class="text-h6 q-mb-md">Invitations</div>

    <q-banner v-if="error" class="bg-negative text-white q-mb-md" rounded>
      {{ error }}
      <template v-if="!invitations" #action>
        <q-btn flat label="Retry" @click="load" />
      </template>
    </q-banner>

    <q-list v-if="invitations?.length" bordered separator>
      <q-item
        v-for="invitation in invitations"
        :key="invitation.id.toString()"
        data-test="invitation"
      >
        <q-item-section>
          <q-item-label>{{ invitationText(invitation) }}</q-item-label>
          <q-item-label caption>{{ origin(invitation) }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <div class="row no-wrap q-gutter-xs">
            <q-btn
              flat
              dense
              no-caps
              color="grey-8"
              label="Dismiss"
              :loading="dismissing === invitation"
              :disable="!!dismissing"
              @click="dismiss(invitation)"
            />
            <q-btn
              v-if="invitation.openUrl.startsWith('https://')"
              unelevated
              dense
              no-caps
              color="primary"
              label="Open"
              :href="invitation.openUrl"
              data-test="open"
            />
          </div>
        </q-item-section>
      </q-item>
    </q-list>
    <div
      v-else-if="invitations"
      class="text-center text-grey q-pa-lg"
      data-test="no-invitations"
    >
      No invitations
    </div>
    <q-list v-else-if="!error" bordered separator>
      <q-item v-for="n in 2" :key="n">
        <q-item-section>
          <q-skeleton type="text" width="60%" />
          <q-skeleton type="text" width="40%" />
        </q-item-section>
        <q-item-section side><q-skeleton type="QBtn" /></q-item-section>
      </q-item>
    </q-list>

    <div class="text-subtitle1 q-mt-lg q-mb-sm">How invitations reach you</div>
    <q-banner v-if="deliveryError" class="bg-grey-3 q-mb-sm" rounded>
      {{ deliveryError }}
    </q-banner>
    <q-list bordered>
      <q-item>
        <q-item-section>
          <q-item-label>Notifications in this browser</q-item-label>
          <q-item-label caption>{{ pushText }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-skeleton v-if="!push" type="QToggle" />
          <q-toggle
            v-else
            :model-value="push.on"
            :disable="saving || !push.key.length"
            aria-label="Notifications in this browser"
            data-test="push"
            @update:model-value="setPush"
          />
        </q-item-section>
      </q-item>
      <q-item v-for="channel in CHANNELS" :key="channel.name">
        <q-item-section>
          <q-item-label>{{ channel.label }}</q-item-label>
          <q-item-label caption>{{ channel.hint }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-skeleton v-if="!chosen" type="QToggle" />
          <q-toggle
            v-else
            :model-value="chosen.includes(channel.name)"
            :disable="saving"
            :aria-label="channel.label"
            :data-test="channel.name"
            @update:model-value="(on: boolean) => setChannel(channel.name, on)"
          />
        </q-item-section>
      </q-item>
    </q-list>
  </q-page>
</template>

<script setup lang="ts">
/**
 * The invitations delivered to the user and how the next ones reach them.
 * Nothing is accepted here: the inviting site asks once the user opens one.
 */
import { computed, onMounted, ref, shallowRef } from "vue";
import {
  browserPush,
  dismissReceivedInvitation,
  invitationChannels,
  invitationText,
  listReceivedInvitations,
  setInvitationChannels,
  turnOffPush,
  turnOnPush,
  type BrowserPush,
  type ReceivedInvitationRef,
} from "../../index";
import { formatDate, refusalMessage } from "../../../index";

const CHANNELS = [
  {
    name: "web_push",
    label: "Notify my browsers first",
    hint: "Every browser where you turned notifications on.",
  },
  {
    name: "email",
    label: "Email",
    hint: "When no browser of yours takes the notification.",
  },
];

/** Null until read. */
const invitations = shallowRef<ReceivedInvitationRef[] | null>(null);
const error = ref<string | null>(null);
const dismissing = shallowRef<ReceivedInvitationRef | null>(null);

const push = shallowRef<BrowserPush | null>(null);
const chosen = shallowRef<string[] | null>(null);
const deliveryError = ref<string | null>(null);
const saving = ref(false);

const pushText = computed(() =>
  push.value && !push.value.key.length
    ? "Not available in this browser."
    : "Shown even while you are signed out.",
);

/** Which site it comes from and until when, as far as known. */
function origin({ siteName, expiresAt }: ReceivedInvitationRef): string {
  const until = expiresAt ? `until ${formatDate(expiresAt)}` : "";
  return [siteName, until].filter(Boolean).join(", ");
}

async function load() {
  error.value = null;
  try {
    invitations.value = await listReceivedInvitations();
  } catch (e) {
    error.value = refusalMessage(e, "Your invitations cannot be loaded");
  }
}

async function dismiss(invitation: ReceivedInvitationRef) {
  dismissing.value = invitation;
  error.value = null;
  try {
    await dismissReceivedInvitation(invitation.id);
    invitations.value =
      invitations.value?.filter((kept) => kept !== invitation) ?? null;
  } catch (e) {
    error.value = refusalMessage(e, "The invitation was not dismissed");
  } finally {
    dismissing.value = null;
  }
}

/** Run one change of the delivery, or tell why it did not happen. */
async function change(action: () => Promise<void>, fallback: string) {
  saving.value = true;
  deliveryError.value = null;
  try {
    await action();
  } catch (e) {
    deliveryError.value = refusalMessage(e, fallback);
  } finally {
    saving.value = false;
  }
}

function setPush(on: boolean) {
  const { key } = push.value!;
  return change(async () => {
    if (!on) {
      await turnOffPush();
    } else if (!(await turnOnPush(key))) {
      deliveryError.value =
        "This browser does not permit notifications from this site. Allow them in its settings first.";
      return;
    }
    push.value = { key, on };
  }, "Notifications in this browser were not changed");
}

function setChannel(name: string, on: boolean) {
  const others = chosen.value!.filter((channel) => channel !== name);
  return change(async () => {
    chosen.value = await setInvitationChannels(on ? [...others, name] : others);
  }, "The choice was not saved");
}

onMounted(() => {
  void load();
  void change(async () => {
    chosen.value = await invitationChannels();
  }, "Your choices cannot be loaded");
  void browserPush().then(
    (state) => (push.value = state),
    (e: unknown) => {
      deliveryError.value = refusalMessage(
        e,
        "Notifications in this browser cannot be read",
      );
    },
  );
});
</script>

<style scoped>
.page {
  max-width: 720px;
  margin: 0 auto;
}
</style>
