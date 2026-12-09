import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";
import { resolve } from "path";

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: "jsdom",
    globals: true,
    include: ["src/**/*.test.ts"],
  },
  resolve: {
    // quasar's client build is named so its SFCs render under jsdom.
    alias: {
      quasar: "quasar/dist/quasar.client.js",
      // The boot and router wrappers Quasar's build resolves `#q-app` to.
      "#q-app": "@quasar/app-vite",
      src: resolve(import.meta.dirname, "src"),
      pages: resolve(import.meta.dirname, "src/pages"),
      layouts: resolve(import.meta.dirname, "src/layouts"),
      boot: resolve(import.meta.dirname, "src/boot"),
    },
  },
});
