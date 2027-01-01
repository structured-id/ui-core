// Verify the exact source archives in consumers outside this checkout. This
// catches missing Vue/TS files and SDK imports that workspace tests can hide,
// and README examples that name what the packages do not export.
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const work = mkdtempSync(join(tmpdir(), "sid-ui-package-"));
function run(command, args, cwd = root, capture = false) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: capture ? "pipe" : "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (capture) process.stderr.write(result.stderr || "");
    throw new Error(`${command} failed with status ${result.status}`);
  }
  return result.stdout;
}

/** Packs the package in `dir`: its archive, file names and README. */
function pack(name, dir) {
  const archive = join(work, `${name}.tgz`);
  run("yarn", ["pack", "--out", archive], dir);
  const entries = run("tar", ["-tzf", archive], root, true).split("\n");
  for (const file of ["README.md", "LICENSE", "package.json"]) {
    if (!entries.includes(`package/${file}`)) {
      throw new Error(`The ${name} archive carries no ${file}`);
    }
  }
  const tests = entries.filter((entry) =>
    /\.(?:test|testing)\.ts$|\/test-utils\//.test(entry),
  );
  if (tests.length > 0) {
    throw new Error(`The ${name} archive carries tests: ${tests.join(", ")}`);
  }
  const readme = run(
    "tar",
    ["-xOzf", archive, "package/README.md"],
    root,
    true,
  );
  return { name, archive, entries, readme };
}

/**
 * The modules `readme` shows: each TypeScript block, and one importing every
 * package subpath its text names in backticks.
 */
function examplesOf({ name, readme }) {
  const blocks = [...readme.matchAll(/^```ts\n([\s\S]*?)^```$/gm)];
  if (blocks.length === 0) throw new Error(`The ${name} README has no example`);
  const named = new Set(
    [...readme.matchAll(/`(@structured-id\/[\w-]+\/[\w./-]+)`/g)].map(
      ([, specifier]) => specifier,
    ),
  );
  return [
    ...blocks.map(([, code], i) => [`${name}-${i + 1}.ts`, code]),
    [
      `${name}-named.ts`,
      [...named].map((s) => `import "${s}";\n`).join("") + "export {};\n",
    ],
  ];
}

try {
  const core = pack("ui-core", root);
  const admin = pack("ui-admin", join(root, "apps/ui-admin"));
  const { archive, entries } = core;
  if (
    entries.some((entry) =>
      /^package\/(?:dist\/|proto\/|src\/(?:generated|transport|browser-vp)\/)/.test(
        entry,
      ),
    )
  ) {
    throw new Error("Archive contains a removed implementation or build tree");
  }
  const packed = JSON.parse(
    run("tar", ["-xOzf", archive, "package/package.json"], root, true),
  );
  // A resolution redirecting one of our packages would mean the SDK is not
  // consumed as published. A development-tool patch is the workspace's own
  // and never applies to a consumer, whose installs ignore a dependency's
  // resolutions.
  const redirectsSdk = Object.keys(packed.resolutions ?? {}).some((key) =>
    key.startsWith("@structured-id/"),
  );
  if (
    packed.exports["./proto"] ||
    packed.exports["./browser-vp"] ||
    redirectsSdk ||
    packed.scripts.generate ||
    !packed.dependencies["@structured-id/proto"]?.startsWith("^")
  ) {
    throw new Error(
      "Packed manifest does not consume the published SDK directly",
    );
  }
  cpSync(join(root, "ci/package-consumer"), join(work, "consumer"), {
    recursive: true,
  });
  const consumer = join(work, "consumer");
  run("npm", ["install", "--no-audit", "--no-fund", archive], consumer);
  const lock = JSON.parse(readFileSync(join(consumer, "package-lock.json")));
  const sdk = lock.packages["node_modules/@structured-id/proto"];
  if (!sdk?.resolved?.startsWith("https://registry.npmjs.org/")) {
    throw new Error(
      "Consumer resolved the SDK outside the public npm registry",
    );
  }
  // One copy of each SDK package: a second one nested under ui-core or proto
  // is another release, whose messages and identifiers the consumer's own
  // imports do not match.
  for (const name of ["@structured-id/proto", "@structured-id/ids"]) {
    const copies = Object.entries(lock.packages)
      .filter(([path]) => path.endsWith(`node_modules/${name}`))
      .map(([path, { version }]) => `${path} ${version}`);
    if (copies.length !== 1) {
      throw new Error(
        `Consumer needs one copy of ${name}: ${copies.join(", ")}`,
      );
    }
  }
  run("npm", ["run", "typecheck"], consumer);
  run("npm", ["run", "build"], consumer);
  console.log("PASS: packed Vue/TS consumer builds with the published SDK");

  // The READMEs' examples, compiled as an application of the packages would.
  const shown = join(work, "examples");
  cpSync(join(root, "ci/package-examples"), shown, { recursive: true });
  mkdirSync(join(shown, "examples"));
  const examples = [core, admin].flatMap(examplesOf);
  for (const [file, code] of examples) {
    writeFileSync(join(shown, "examples", file), code);
  }
  writeFileSync(
    join(shown, "index.html"),
    examples
      .map(
        ([file]) => `<script type="module" src="/examples/${file}"></script>`,
      )
      .join("\n"),
  );
  run(
    "npm",
    ["install", "--no-audit", "--no-fund", core.archive, admin.archive],
    shown,
  );
  run("npm", ["run", "typecheck"], shown);
  run("npm", ["run", "build"], shown);
  console.log(`PASS: ${examples.length} README modules build`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
