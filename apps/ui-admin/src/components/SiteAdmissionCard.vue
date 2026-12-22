<template>
  <q-card flat bordered data-test="site-admission">
    <q-card-section>
      <div class="text-h6">Corporate Profiles from another organization</div>
      <div class="text-caption text-grey-7">
        An organization with its own installation lets its Corporate Profiles
        sign in here only after its administrator adds this installation's
        signed admission in their console. The admission states, for one sign-in
        address of this installation, whom it admits there as the login settings
        stand now. Create it and hand it to that administrator.
      </div>
    </q-card-section>
    <q-separator />

    <q-card-section v-if="site === undefined">
      <q-skeleton type="text" width="60%" />
      <q-skeleton type="QBtn" class="q-mt-sm" />
    </q-card-section>

    <q-card-section
      v-else-if="siteFailure"
      data-test="site-admission-site-failure"
    >
      <q-banner class="bg-negative text-white" rounded>
        {{ siteFailure }}
      </q-banner>
    </q-card-section>

    <q-card-section
      v-else-if="site === null"
      data-test="site-admission-unregistered"
    >
      This installation is not registered with the platform as a federation
      site, so it has no admission to hand over. Register it first; the
      admission then names the sign-in addresses its registration lists.
    </q-card-section>

    <template v-else>
      <q-card-section>
        <div v-if="site.mounts.length === 1" data-test="site-admission-mount">
          <div class="text-caption text-grey-7">Sign-in address</div>
          <div class="text-mono" style="word-break: break-all">
            {{ site.mounts[0] }}
          </div>
        </div>
        <q-select
          v-else
          v-model="mount"
          :options="site.mounts"
          label="Sign-in address"
          hint="The admission is about this address only"
          filled
          data-test="site-admission-mounts"
        />
      </q-card-section>

      <q-card-section
        v-if="signFailure"
        data-test="site-admission-sign-failure"
      >
        <q-banner class="bg-negative text-white" rounded>
          {{ signFailure }}
        </q-banner>
      </q-card-section>

      <q-card-section v-if="statement" data-test="site-admission-statement">
        <q-input
          :model-value="statement.text"
          :label="`Signed admission for ${statement.mount}`"
          type="textarea"
          readonly
          filled
          input-class="text-mono"
          rows="6"
        />
      </q-card-section>

      <q-card-actions align="right">
        <q-btn
          v-if="statement"
          outline
          no-caps
          icon="sym_o_content_copy"
          label="Copy"
          data-test="copy-site-admission"
          @click="copyStatement"
        />
        <q-btn
          color="primary"
          no-caps
          label="Create admission"
          data-test="sign-site-admission"
          :disable="!mount"
          :loading="signing"
          @click="sign"
        />
      </q-card-actions>
    </template>
  </q-card>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { copyToClipboard, useQuasar } from "quasar";
import { FederationSiteServiceClient } from "@structured-id/proto/sid/v1/federation/site.client";
import type { FederationSite } from "@structured-id/proto/sid/v1/federation/site";
import { getAccountTransport, refusalMessage } from "@structured-id/ui-core";

const $q = useQuasar();

function client(): FederationSiteServiceClient {
  return new FederationSiteServiceClient(getAccountTransport());
}

/** The site this installation is enrolled as; undefined until read, null when none. */
const site = ref<FederationSite | null | undefined>(undefined);
const siteFailure = ref<string | null>(null);
/** The sign-in address the admission is about: one of the site's mounts, exactly. */
const mount = ref<string | null>(null);
/** The last admission signed, with the address it is about. */
const statement = ref<{ mount: string; text: string } | null>(null);
const signing = ref(false);
const signFailure = ref<string | null>(null);

// An admission is about one address: one signed for another is not shown
// beside a different choice.
watch(mount, () => {
  statement.value = null;
  signFailure.value = null;
});

async function readSite() {
  try {
    const { response } = await client().getFederationSite({});
    site.value = response.site ?? null;
    if (site.value?.mounts.length === 1) mount.value = site.value.mounts[0]!;
  } catch (err) {
    site.value = null;
    siteFailure.value = refusalMessage(
      err,
      "The installation's federation site could not be read",
    );
  }
}

/** Sign the admission for the chosen address, as the login settings stand now. */
async function sign() {
  const chosen = mount.value;
  if (!chosen) return;
  signing.value = true;
  signFailure.value = null;
  statement.value = null;
  try {
    const { response } = await client().signSiteAdmission({ mount: chosen });
    // The statement is the JWS text itself; it is handed over as signed.
    const text = new TextDecoder().decode(response.statement);
    if (mount.value === chosen) statement.value = { mount: chosen, text };
  } catch (err) {
    signFailure.value = refusalMessage(err, "The admission was not created");
  } finally {
    signing.value = false;
  }
}

async function copyStatement() {
  if (!statement.value) return;
  await copyToClipboard(statement.value.text);
  $q.notify({ type: "positive", message: "Admission copied" });
}

onMounted(readSite);
</script>
