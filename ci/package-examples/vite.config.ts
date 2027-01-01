import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { quasar, transformAssetUrls } from "@quasar/vite-plugin";

// index.html loads the examples check-package.mjs takes from the READMEs.
export default defineConfig({
  plugins: [vue({ template: { transformAssetUrls } }), quasar()],
  build: { target: "es2022" },
});
