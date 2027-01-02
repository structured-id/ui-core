// The Community build takes the account pages' push worker from the shared
// package. Bug prevented: a build without it, where turning notifications
// on fails.
import { expect, it, vi } from "vitest";

vi.mock("#q-app", () => ({ defineConfig: (fn: unknown) => fn }));

import config from "../quasar.config";

it("serves the shared push worker", () => {
  const { build } = (
    config as unknown as () => {
      build: { extendViteConf: (conf: object) => void };
    }
  )();
  const conf: { plugins?: { name: string }[] } = {};
  build.extendViteConf(conf);
  expect(conf.plugins?.map((p) => p.name)).toContain("account-push-worker");
});
