<template>
  <div data-test="invite-delivery">
    <q-select
      :model-value="delivery.to"
      :options="DESTINATIONS"
      emit-value
      map-options
      label="Deliver to"
      :hint="destination.hint"
      outlined
      dense
      class="q-mb-md"
      data-test="invite-destination"
      @update:model-value="chooseDestination"
    />
    <q-input
      v-if="destination.addressLabel"
      v-model="delivery.address"
      :type="delivery.to === 'email' ? 'email' : 'text'"
      :label="destination.addressLabel"
      outlined
      dense
      autocomplete="off"
      class="q-mb-md"
      data-test="invite-address"
    />
    <div class="text-caption text-grey q-mb-sm">
      Shown to the invited user. Leave both empty to show this site and the
      application.
    </div>
    <div class="row q-col-gutter-sm">
      <q-input
        v-model="delivery.inviterName"
        label="Invited by"
        outlined
        dense
        class="col"
        data-test="invite-inviter-name"
      />
      <q-input
        v-model="delivery.destinationName"
        label="Invited to"
        placeholder="The name of an event or a team"
        outlined
        dense
        class="col"
        data-test="invite-destination-name"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { InviteDelivery } from "#admin/stores/enrollment";

/** Whom the invite is delivered to and how it is presented to them. */
const delivery = defineModel<InviteDelivery>({ required: true });

/**
 * The same name can be held here and in the federation, so the administrator
 * says which one is meant; nothing is guessed from what was typed.
 */
const DESTINATIONS: {
  value: InviteDelivery["to"];
  label: string;
  addressLabel?: string;
  hint: string;
}[] = [
  {
    value: "nobody",
    label: "Nobody: I share the code or link",
    hint: "The invite is only created",
  },
  {
    value: "email",
    label: "Email address",
    addressLabel: "Email address",
    hint: "Delivered in the app of the account with this address, or by email",
  },
  {
    value: "localUsername",
    label: "Username on this site",
    addressLabel: "Username",
    hint: "An account of this site; no email address is needed",
  },
  {
    value: "federatedUsername",
    label: "StructuredID username",
    addressLabel: "Username, such as alice or alice#acme.example",
    hint: "An account of another site; no email address is needed",
  },
];

const destination = computed(() =>
  DESTINATIONS.find(({ value }) => value === delivery.value.to)!,
);

/** An address typed for one kind of destination is not one of another kind. */
function chooseDestination(to: InviteDelivery["to"]) {
  delivery.value = { ...delivery.value, to, address: "" };
}
</script>
