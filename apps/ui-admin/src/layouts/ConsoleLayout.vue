<template>
  <q-layout view="hHh lpR fFf">
    <q-header elevated class="bg-dark text-white">
      <q-toolbar>
        <q-btn
          flat
          dense
          round
          icon="sym_o_menu"
          aria-label="Menu"
          class="lt-md"
          @click="drawerOpen = !drawerOpen"
        />
        <q-toolbar-title class="text-weight-bold">
          StructuredID
          <span class="text-weight-light text-body2 q-ml-sm">{{ title }}</span>
        </q-toolbar-title>

        <slot name="toolbar" />
        <q-space />

        <q-btn flat round icon="sym_o_person" aria-label="Your account">
          <q-menu>
            <q-list style="min-width: 200px">
              <q-item-label header class="text-weight-medium">
                {{ userName || "Administrator" }}
              </q-item-label>
              <q-item v-if="userEmail" dense>
                <q-item-section class="text-caption text-grey">
                  {{ userEmail }}
                </q-item-section>
              </q-item>
              <template v-if="accountUrl">
                <q-separator />
                <q-item
                  clickable
                  :href="accountUrl"
                  target="_blank"
                  data-test="console-account"
                >
                  <q-item-section avatar>
                    <q-icon name="sym_o_open_in_new" size="sm" />
                  </q-item-section>
                  <q-item-section>My Account</q-item-section>
                </q-item>
              </template>
              <q-separator />
              <q-item
                clickable
                data-test="console-sign-out"
                @click="emit('sign-out')"
              >
                <q-item-section avatar>
                  <q-icon name="sym_o_logout" size="sm" />
                </q-item-section>
                <q-item-section>Logout</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
      </q-toolbar>
    </q-header>

    <q-drawer v-model="drawerOpen" show-if-above bordered class="bg-grey-1">
      <q-list v-for="group in nav" :key="group.label">
        <q-item-label header class="text-weight-medium text-grey-8">
          {{ group.label }}
        </q-item-label>

        <q-item
          v-for="link in group.links"
          :key="link.to"
          v-ripple
          :to="link.to"
          :exact="link.to === '/'"
          clickable
          active-class="text-primary bg-blue-1"
          data-test="console-nav"
        >
          <q-item-section avatar>
            <q-icon :name="link.icon" />
          </q-item-section>
          <q-item-section>{{ link.label }}</q-item-section>
        </q-item>
      </q-list>
    </q-drawer>

    <q-page-container>
      <router-view />
    </q-page-container>
  </q-layout>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import type { ConsoleNavGroup } from "#admin/composition";

/**
 * A console's layout. It knows no session: the application that owns one
 * names the signed-in user and their account pages, and ends the session on
 * `sign-out`. The menu is the one its layout route carries in `meta.nav`,
 * built with the routes by `composeConsole`.
 */
defineProps<{
  /** The console's name beside the product's. */
  title: string;
  userName?: string;
  userEmail?: string;
  /** Where the user manages their own account; no entry without one. */
  accountUrl?: string | null;
}>();
const emit = defineEmits<{ "sign-out": [] }>();

const drawerOpen = ref(false);
const route = useRoute();
const nav = computed(
  () =>
    (route.matched.find((record) => record.meta.nav)?.meta.nav ??
      []) as ConsoleNavGroup[],
);
</script>
