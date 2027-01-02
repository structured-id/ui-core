// @vitest-environment node
// The worker reaches every application from this package: its build and its
// dev server serve the one source at the application's base. Bug prevented:
// an application without the worker, or with a copy of its own that misses
// the next change of where a notification leads.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build, createServer } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { accountPushWorker } from "./vite";

const source = readFileSync(
  resolve(import.meta.dirname, "push-worker.js"),
  "utf8",
);
let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "account-app-"));
  writeFileSync(join(root, "index.html"), "<!doctype html><p>account</p>");
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

// The installation's own mount, and a build for every placement.
it.each(["/account/", "./"])("builds the worker beside %s", async (base) => {
  await build({
    root,
    base,
    configFile: false,
    logLevel: "silent",
    plugins: [accountPushWorker()],
  });
  expect(readFileSync(join(root, "dist/push-worker.js"), "utf8")).toBe(source);
});

it("serves the worker at the mount in development", async () => {
  const server = await createServer({
    root,
    base: "/account/",
    configFile: false,
    logLevel: "silent",
    server: { host: "127.0.0.1", port: 0 },
    plugins: [accountPushWorker()],
  });
  try {
    await server.listen();
    const mount = server.resolvedUrls!.local[0]!;
    const answer = await fetch(new URL("push-worker.js", mount));
    expect(answer.headers.get("content-type")).toContain("text/javascript");
    expect(await answer.text()).toBe(source);
    const other = await fetch(new URL("/push-worker.js", mount));
    expect(await other.text()).not.toBe(source);
  } finally {
    await server.close();
  }
});
