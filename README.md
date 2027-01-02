# @structured-id/ui-core

Shared UI package for StructuredID applications: Vue 3 composables, Pinia stores and reusable components over the generated clients of [`@structured-id/proto`](https://www.npmjs.com/package/@structured-id/proto).

## What's Inside

- **Composables** -- `createAuth` (password ceremonies over an injected ZKPP client), `useAuthApi`, `useAccountApi`, `useIdentityApi`, `useSecurityLevel`, transport setup (`initGrpc`, `initAccountApi`)
- **Components** -- `SidLoginForm`, `SidRegistrationForm`, `SidMfaChallenge`, `SidPrincipalInput`, profile management pages
- **Utilities** -- `normalizePrincipal`, `detectLoginInputType`, `rpcRefusal`, email checks (`initEmail`, `checkEmail`, `isValidEmail`), validators, formatters

The generated messages and clients and the `google.rpc` error model live in `@structured-id/proto`; import each from its schema module, such as `@structured-id/proto/sid/v1/identity/identity.client` or `@structured-id/proto/google/rpc/status`. The gRPC-Web transport those clients run on comes from this package: `initGrpc` sets it up once and `getTransport` returns it.

### Migration from the previous exports

The root no longer re-exports generated clients, messages or enums, and the
`./proto` subpath is removed. Import those symbols from their schema modules in
`@structured-id/proto`. The `./browser-vp` prototype subpath is also removed;
this package does not provide a replacement browser-presentation implementation.
The Vue composables and components keep their UI package owners.

## Usage

```ts
import { getTransport, initGrpc } from "@structured-id/ui-core";
import { SidLoginForm, createAuth } from "@structured-id/ui-core/profile";
import { IdentityServiceClient } from "@structured-id/proto/sid/v1/identity/identity.client";
import { loadZkppClient } from "@structured-id/opaque";

// The gRPC-Web transport, set up once at start and shared by every client
initGrpc({ baseUrl: "http://localhost:9080" });
export const identity = new IdentityServiceClient(getTransport());

// Password ceremonies (register, login, change, reset) on the app's client
export const { login } = createAuth(() => loadZkppClient());
export { SidLoginForm };
```

The password client is the application's choice, so `@structured-id/opaque` is
installed beside this package rather than by it.

The package ships sources, so Vite's development server must not pre-bundle
it: add `optimizeDeps: { exclude: ["@structured-id/ui-core"] }` to its
configuration.

### Email addresses

Email fields are checked with [`@structured-world/structured-email-address-ts`](https://www.npmjs.com/package/@structured-world/structured-email-address-ts),
the TypeScript port of the parser the server uses, checked byte-identical
against it. Its Public Suffix List trie is the application's own asset (the
bundler emits `psl.bin` from `@structured-world/structured-public-domains`),
served by the application's host and cached in IndexedDB; where it is served
from is a setting (`psl.url`), never a third-party CDN. Each namespace's admission mirrors the
server's email policy: `LOCAL` (an installation's own accounts: internal and
internationalized domains) and `CORPORATE_BASELINE`; an application with
another namespace passes its own `EmailPolicy`. The server still decides; the
field refuses only what that namespace never admits.

Load the parser once at start and name the application's namespace (`LOCAL`
when omitted). The parser is loaded lazily as its own chunk; until it is,
`checkEmail` answers `pending` and `SidPrincipalInput` keeps the form's submit
disabled. A field accepting email starts the load itself if the application
did not.

```ts
import { CORPORATE_BASELINE, initEmail } from "@structured-id/ui-core";

// The trie from the application's own copy...
await initEmail({ policy: CORPORATE_BASELINE });
// ...or from where the deployment serves it.
await initEmail({
  policy: CORPORATE_BASELINE,
  psl: { url: "/assets/psl.bin" },
});
```

## Development

The package ships its TypeScript and Vue sources; the consuming application's
bundler (Vite under Quasar) compiles them, so there is no build step.

```bash
yarn install
yarn test        # Run tests (vitest)
yarn typecheck   # vue-tsc --noEmit
node ci/check-package.mjs # Pack both packages, build external consumers and the READMEs' examples
```

## Applications

The same workspace holds the two CE web applications an installation serves.
Each is a Quasar SPA that consumes this package from the workspace:

| Application       | Mount      | What it is                                                                                                                                                                                                                                             |
| ----------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/ui-profile` | `/account` | The installation's account: sign-in, second factor, registration (including claiming a new installation with its claim token), consent, mailed sign-in and password reset links, and self-service (profile, sign-in methods, sessions, connected apps) |
| `apps/ui-admin`   | `/admin`   | The installation's administration console, also published as [`@structured-id/ui-admin`](apps/ui-admin/README.md) for consoles that extend it                                                                                                          |

Sign-in ceremonies use the installation's sign-in surface at `/api`. The
account pages' own calls go through their browser adapter at `/account/api`,
which holds the session; the console calls the installation's `/api` in its
browser session. Either way the page has nothing but a cookie and a CSRF
token.

The account pages can notify the user in the browser (Web Push). Their worker
comes with the package, and an application that mounts `accountRoutes` serves
it at the pages' mount with a Vite plugin, as `apps/ui-profile` does:

```js
import { accountPushWorker } from "@structured-id/ui-core/profile/account/vite";

plugins: [accountPushWorker()]; // push-worker.js at the application's base
```

```bash
cd apps/ui-profile   # or apps/ui-admin
yarn dev             # Quasar dev server
yarn build           # dist/spa, served under the application's mount
yarn test && yarn typecheck && yarn lint
```

## Architecture

```
src/
  composables/     # Vue 3 composition API, transport setup
  stores/          # Pinia stores (auth)
  profile/         # Profile components and composables
    components/    # SidLoginForm, SidRegistrationForm, SidMfaChallenge
    composables/   # createAuth, useAuthApi, useAccountApi, useIdentityApi
  utils/           # normalizePrincipal, rpcRefusal, validators, formatters, totp
apps/
  ui-profile/      # /account application
  ui-admin/        # /admin application
```

## Funding

[Donate to Structured World](https://sw.foundation/donate?repo=structured-id%2Fui-core)
to support open source development.

## License

AGPL-3.0-only -- see [LICENSE](LICENSE) for details.
