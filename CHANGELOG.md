## [2.0.0](https://github.com/structured-id/ui-core/compare/v1.3.0...v2.0.0) (2026-10-07)

### ⚠ BREAKING CHANGES

* useAuth (session state) and useOpaqueAuth are removed;
use createAuth. completePasswordReset takes the operation id and a
PasswordRegistrationProof. SidRegistrationForm registerFn receives
(identifier, password, extras { inviteCode?, claimToken? }) and a progress
callback. initBff takes no cookie name and bffCsrfToken answers after
checkBffSession. Account composables need initAccountApi at startup;
startBffLogin returns to a path. oauth2Authorize requires issuerHandle.
passwordOperationMessage and ERROR_KEYS are removed; use refusalMessage
and REFUSAL_TEXTS. The generated Principal no longer has subjectType or
subjectId, and PrincipalSubjectType is gone.

### Features

* password ceremonies on the ZKPP client as a major release ([5ba1e7b](https://github.com/structured-id/ui-core/commit/5ba1e7bac6d8ba42a6a7ad97e890639c24694f13))

## [4.42.0](https://github.com/structured-id/ui-core/compare/v4.41.0...v4.42.0) (2027-01-02)


### Features

* **profile:** ship the shared push worker ([#363](https://github.com/structured-id/ui-core/issues/363)) ([9e9fe49](https://github.com/structured-id/ui-core/commit/9e9fe4956f301da12ab6597b607d1b2ab025b621))

## [4.41.0](https://github.com/structured-id/ui-core/compare/v4.40.1...v4.41.0) (2027-01-02)


### Features

* accept and send invitations SID delivers ([#359](https://github.com/structured-id/ui-core/issues/359)) ([6d44dd1](https://github.com/structured-id/ui-core/commit/6d44dd145fb20dd1563a6d9981347a3192f48f37))

## [4.40.1](https://github.com/structured-id/ui-core/compare/v4.40.0...v4.40.1) (2027-01-01)


### Bug Fixes

* ship package READMEs whose examples build ([#355](https://github.com/structured-id/ui-core/issues/355)) ([44d29cc](https://github.com/structured-id/ui-core/commit/44d29cc92119be3ccf8b547cd683928979bd5e1c))

## [4.40.0](https://github.com/structured-id/ui-core/compare/v4.39.0...v4.40.0) (2027-01-01)


### Features

* set up mail by provider and application pages ([#350](https://github.com/structured-id/ui-core/issues/350)) ([7da7c45](https://github.com/structured-id/ui-core/commit/7da7c455bbb19da55e128f43a926dd7290724884))

## [4.39.0](https://github.com/structured-id/ui-core/compare/v4.38.0...v4.39.0) (2026-12-30)


### Features

* **profile:** show the authenticator QR code at sign-in ([#347](https://github.com/structured-id/ui-core/issues/347)) ([6375f94](https://github.com/structured-id/ui-core/commit/6375f94d91e87a5df085c64b120059d9618834cf)), refs [#346](https://github.com/structured-id/ui-core/issues/346)


### Bug Fixes

* **profile:** percent-encode the authenticator key URI ([#345](https://github.com/structured-id/ui-core/issues/345)) ([6d4dd6e](https://github.com/structured-id/ui-core/commit/6d4dd6e4ca6bcfac58e3cb67e5842617526b29c5)), refs [#341](https://github.com/structured-id/ui-core/issues/341)
* **ui:** read typed event and site identifiers ([#340](https://github.com/structured-id/ui-core/issues/340)) ([ca2799c](https://github.com/structured-id/ui-core/commit/ca2799c5b7e17ed369d5c76ff53e34520eb9a2ff)), refs [#339](https://github.com/structured-id/ui-core/issues/339)

## [4.38.0](https://github.com/structured-id/ui-core/compare/v4.37.2...v4.38.0) (2026-12-30)


### Features

* show and filter session addresses sent as bytes ([#335](https://github.com/structured-id/ui-core/issues/335)) ([f373410](https://github.com/structured-id/ui-core/commit/f3734109d3d382a8642b743b135f823dd068ec17)), refs [#334](https://github.com/structured-id/ui-core/issues/334)

## [4.37.2](https://github.com/structured-id/ui-core/compare/v4.37.1...v4.37.2) (2026-12-29)


### Bug Fixes

* **profile:** continue a sign-in pending at the issuer ([#330](https://github.com/structured-id/ui-core/issues/330)) ([8ebe16d](https://github.com/structured-id/ui-core/commit/8ebe16d33249d25388e1e173a925180ae9601891)), refs [#329](https://github.com/structured-id/ui-core/issues/329)

## [4.37.1](https://github.com/structured-id/ui-core/compare/v4.37.0...v4.37.1) (2026-12-29)


### Bug Fixes

* **profile:** repeat a passkey step whose answer was lost ([#327](https://github.com/structured-id/ui-core/issues/327)) ([65fb7fe](https://github.com/structured-id/ui-core/commit/65fb7fe0eeb3818630577903ce1e10e7c10ee2b4)), refs [#326](https://github.com/structured-id/ui-core/issues/326)

## [4.37.0](https://github.com/structured-id/ui-core/compare/v4.36.0...v4.37.0) (2026-12-29)


### Features

* **profile:** prompt for a passkey on the account pages ([#320](https://github.com/structured-id/ui-core/issues/320)) ([9c5586c](https://github.com/structured-id/ui-core/commit/9c5586c4adfe4324b53213b90585c4a53d4b0663)), refs [#319](https://github.com/structured-id/ui-core/issues/319)
* **profile:** share the passkey step of a sign-in ([#325](https://github.com/structured-id/ui-core/issues/325)) ([785541f](https://github.com/structured-id/ui-core/commit/785541fb529619d524ee8d048965cbde5c5e4734)), refs [#324](https://github.com/structured-id/ui-core/issues/324)

## [4.36.0](https://github.com/structured-id/ui-core/compare/v4.35.0...v4.36.0) (2026-12-29)


### Features

* **profile:** run passkey sign-in at a page's own issuer ([#317](https://github.com/structured-id/ui-core/issues/317)) ([0fe384d](https://github.com/structured-id/ui-core/commit/0fe384d61ee527b293b200e0a51664b0e4fcdcf6)), refs [#316](https://github.com/structured-id/ui-core/issues/316)

## [4.35.0](https://github.com/structured-id/ui-core/compare/v4.34.0...v4.35.0) (2026-12-29)


### Features

* **profile:** offer passkeys and used logins on the sign-in page ([#314](https://github.com/structured-id/ui-core/issues/314)) ([6bdca8f](https://github.com/structured-id/ui-core/commit/6bdca8f07f64f920ebbefdccedbac733299b9281)), refs [#313](https://github.com/structured-id/ui-core/issues/313)

## [4.34.0](https://github.com/structured-id/ui-core/compare/v4.33.3...v4.34.0) (2026-12-29)


### Features

* **ui-admin:** declare the organization's own applications ([#309](https://github.com/structured-id/ui-core/issues/309)) ([77e34fb](https://github.com/structured-id/ui-core/commit/77e34fb044a71d2410aeb41e6345395b8ebfc388)), refs [#308](https://github.com/structured-id/ui-core/issues/308)

## [4.33.3](https://github.com/structured-id/ui-core/compare/v4.33.2...v4.33.3) (2026-12-26)


### Bug Fixes

* **deps:** take the current proto release ([#301](https://github.com/structured-id/ui-core/issues/301)) ([da4d777](https://github.com/structured-id/ui-core/commit/da4d77722e88b9df7afe9a6dc905521ae8db05a5)), refs [#300](https://github.com/structured-id/ui-core/issues/300)

## [4.33.2](https://github.com/structured-id/ui-core/compare/v4.33.1...v4.33.2) (2026-12-26)


### Bug Fixes

* **profile:** show the details approved before for an application ([#298](https://github.com/structured-id/ui-core/issues/298)) ([e85975e](https://github.com/structured-id/ui-core/commit/e85975e10b59b6b7ffc611af1b356da4737e5286)), refs [#297](https://github.com/structured-id/ui-core/issues/297)

## [4.33.1](https://github.com/structured-id/ui-core/compare/v4.33.0...v4.33.1) (2026-12-25)


### Bug Fixes

* **profile:** return a console sign-in to the page the administrator opened ([#295](https://github.com/structured-id/ui-core/issues/295)) ([6544413](https://github.com/structured-id/ui-core/commit/654441365b8b94d0773df82bb177d44649fec29b)), refs [#294](https://github.com/structured-id/ui-core/issues/294)

## [4.33.0](https://github.com/structured-id/ui-core/compare/v4.32.0...v4.33.0) (2026-12-23)


### Features

* **admin:** confirm login settings against the platform's record ([#288](https://github.com/structured-id/ui-core/issues/288)) ([5fef38a](https://github.com/structured-id/ui-core/commit/5fef38a85b68d3bd7b827c7f615f0ae639769202)), refs [#287](https://github.com/structured-id/ui-core/issues/287)
* **ui-admin:** tell external accounts from own profiles ([#281](https://github.com/structured-id/ui-core/issues/281)) ([92e7ffa](https://github.com/structured-id/ui-core/commit/92e7ffa07f4735846e2a42ac59d534766eac397f)), refs [#280](https://github.com/structured-id/ui-core/issues/280)

## [4.32.0](https://github.com/structured-id/ui-core/compare/v4.31.1...v4.32.0) (2026-12-21)


### Features

* **profile:** present Profile values and field confirmations to a federation site ([#271](https://github.com/structured-id/ui-core/issues/271)) ([faec89b](https://github.com/structured-id/ui-core/commit/faec89bd3838542a4dccb343e2dd7f398a02ace0)), refs [#270](https://github.com/structured-id/ui-core/issues/270)

## [4.31.1](https://github.com/structured-id/ui-core/compare/v4.31.0...v4.31.1) (2026-12-16)


### Bug Fixes

* **sign-in:** follow the issuer's answers on sign-in and consent pages ([#264](https://github.com/structured-id/ui-core/issues/264)) ([5ce0d5a](https://github.com/structured-id/ui-core/commit/5ce0d5a3be9ceb8089a3d27f8dc0865485bc040e)), refs [#263](https://github.com/structured-id/ui-core/issues/263)

## [4.31.0](https://github.com/structured-id/ui-core/compare/v4.30.0...v4.31.0) (2026-12-15)


### Features

* **profile:** passkey sign-in without a login and a required passkey within the sign-in ([#259](https://github.com/structured-id/ui-core/issues/259)) ([a562994](https://github.com/structured-id/ui-core/commit/a562994582b1d23bf2f4a0bea57bca5c5980cf00)), refs [#258](https://github.com/structured-id/ui-core/issues/258)

## [4.30.0](https://github.com/structured-id/ui-core/compare/v4.29.2...v4.30.0) (2026-12-13)


### Features

* **account:** pass operation period qualifiers to the account transport ([#257](https://github.com/structured-id/ui-core/issues/257)) ([aeb9c01](https://github.com/structured-id/ui-core/commit/aeb9c0162675a53ccb5620b5f8b59081650742e3)), closes [#254](https://github.com/structured-id/ui-core/issues/254)
* **operation:** send the qualifiers a period was issued with ([#255](https://github.com/structured-id/ui-core/issues/255)) ([b604950](https://github.com/structured-id/ui-core/commit/b60495003c1b4124e1df13db59ef9c10aae33a7c)), closes [#254](https://github.com/structured-id/ui-core/issues/254)

## [4.29.2](https://github.com/structured-id/ui-core/compare/v4.29.1...v4.29.2) (2026-12-12)


### Bug Fixes

* **profile:** hold a registration whose outcome is not confirmed ([#252](https://github.com/structured-id/ui-core/issues/252)) ([7996b4f](https://github.com/structured-id/ui-core/commit/7996b4fd3c9fff5e5576e77793c3b8c616ec12f0)), closes [#251](https://github.com/structured-id/ui-core/issues/251)

## [4.29.1](https://github.com/structured-id/ui-core/compare/v4.29.0...v4.29.1) (2026-12-11)


### Bug Fixes

* **profile:** spend mailed links only on the user's continue ([#249](https://github.com/structured-id/ui-core/issues/249)) ([e7b7a64](https://github.com/structured-id/ui-core/commit/e7b7a646bafb3f37c3590b311076eb5277e1c0aa)), closes [#248](https://github.com/structured-id/ui-core/issues/248)

## [4.29.0](https://github.com/structured-id/ui-core/compare/v4.28.2...v4.29.0) (2026-12-11)


### Features

* **account:** confirm the request and step sessions up ([#244](https://github.com/structured-id/ui-core/issues/244)) ([a5a1b44](https://github.com/structured-id/ui-core/commit/a5a1b44f043a99013605b16de4bb3b2cc5f50803)), closes [#243](https://github.com/structured-id/ui-core/issues/243)

## [4.28.2](https://github.com/structured-id/ui-core/compare/v4.28.1...v4.28.2) (2026-12-11)


### Bug Fixes

* **consent:** ask a complete question in the review ([#241](https://github.com/structured-id/ui-core/issues/241)) ([ab39e6b](https://github.com/structured-id/ui-core/commit/ab39e6b04446e3c7ffeeb45e1b0246d1e99e1186)), closes [#240](https://github.com/structured-id/ui-core/issues/240)

## [4.28.1](https://github.com/structured-id/ui-core/compare/v4.28.0...v4.28.1) (2026-12-10)


### Bug Fixes

* **profile:** an issuer without upstream sign-in lists no provider ([#235](https://github.com/structured-id/ui-core/issues/235)) ([9d692a8](https://github.com/structured-id/ui-core/commit/9d692a8d73e6cbb6c208186618b23843ad1c5538)), closes [#234](https://github.com/structured-id/ui-core/issues/234)

## [4.28.0](https://github.com/structured-id/ui-core/compare/v4.27.0...v4.28.0) (2026-12-09)


### Features

* **profile:** share the account application's pages ([#231](https://github.com/structured-id/ui-core/issues/231)) ([5bf6922](https://github.com/structured-id/ui-core/commit/5bf692258bc40fb11b81f502f03de913fbc7ec3a)), closes [#230](https://github.com/structured-id/ui-core/issues/230)

## [4.27.0](https://github.com/structured-id/ui-core/compare/v4.26.0...v4.27.0) (2026-12-09)


### Features

* **admin:** create a hosted site's local administrator account ([#221](https://github.com/structured-id/ui-core/issues/221)) ([35b8415](https://github.com/structured-id/ui-core/commit/35b84156e3c40189c5eb61fd92fce2861bfec8d0)), closes [#220](https://github.com/structured-id/ui-core/issues/220)

## [4.26.0](https://github.com/structured-id/ui-core/compare/v4.25.0...v4.26.0) (2026-12-09)


### Features

* **admin:** sign a hosted site's console in at its start ([#215](https://github.com/structured-id/ui-core/issues/215)) ([2ba283b](https://github.com/structured-id/ui-core/commit/2ba283b0978a6e99b0c958be0f2936e09a9a888f)), closes [#214](https://github.com/structured-id/ui-core/issues/214)

## [4.25.0](https://github.com/structured-id/ui-core/compare/v4.24.0...v4.25.0) (2026-12-07)


### Features

* **profile:** show what sites reported on the Sessions page ([#208](https://github.com/structured-id/ui-core/issues/208)) ([d47ebf9](https://github.com/structured-id/ui-core/commit/d47ebf9d1ae6c2ff26c6ceeaa8f229dbfe9bddeb)), closes [#207](https://github.com/structured-id/ui-core/issues/207)

## [4.24.0](https://github.com/structured-id/ui-core/compare/v4.23.0...v4.24.0) (2026-12-05)


### Features

* **profile:** step up the sign-in page's session with its cookie ([#206](https://github.com/structured-id/ui-core/issues/206)) ([6cf708d](https://github.com/structured-id/ui-core/commit/6cf708dd52c2ed2960705d35c7b0731c0eee652a)), closes [#205](https://github.com/structured-id/ui-core/issues/205)
* **ui-admin:** register a client's logout endpoint ([#203](https://github.com/structured-id/ui-core/issues/203)) ([472397d](https://github.com/structured-id/ui-core/commit/472397d978df36c92ad9209cae2d6431a3aeaf55))
* **ui-admin:** set a client's logout retry budget ([#200](https://github.com/structured-id/ui-core/issues/200)) ([487fc03](https://github.com/structured-id/ui-core/commit/487fc03c64c629a3db7d24805d9b4617fe655de6)), closes [#197](https://github.com/structured-id/ui-core/issues/197)

## [4.23.0](https://github.com/structured-id/ui-core/compare/v4.22.1...v4.23.0) (2026-12-04)


### Features

* **admin:** manage an application's claim mappings ([#195](https://github.com/structured-id/ui-core/issues/195)) ([9d78760](https://github.com/structured-id/ui-core/commit/9d78760ff4d4eb0d812c043a6ef24d9237848fad)), closes [#194](https://github.com/structured-id/ui-core/issues/194)

## [4.22.1](https://github.com/structured-id/ui-core/compare/v4.22.0...v4.22.1) (2026-11-29)


### Bug Fixes

* **consent:** show what the application receives ([#189](https://github.com/structured-id/ui-core/issues/189)) ([3c01624](https://github.com/structured-id/ui-core/commit/3c01624c12dc40e1cbf43da68bc4c73588f92aa6)), closes [#188](https://github.com/structured-id/ui-core/issues/188)

## [4.22.0](https://github.com/structured-id/ui-core/compare/v4.21.4...v4.22.0) (2026-11-29)


### Features

* **admin:** show the site summary in settings ([#185](https://github.com/structured-id/ui-core/issues/185)) ([bc4fdaf](https://github.com/structured-id/ui-core/commit/bc4fdafda9e3a7f3d646c90ce7c22dc646069082)), closes [#184](https://github.com/structured-id/ui-core/issues/184)

## [4.21.4](https://github.com/structured-id/ui-core/compare/v4.21.3...v4.21.4) (2026-11-27)


### Bug Fixes

* **router:** reload a page whose route chunk is gone ([#180](https://github.com/structured-id/ui-core/issues/180)) ([dda8e81](https://github.com/structured-id/ui-core/commit/dda8e81072576877b7b008778f9a0f405ab62c5a)), closes [#179](https://github.com/structured-id/ui-core/issues/179)

## [4.21.3](https://github.com/structured-id/ui-core/compare/v4.21.2...v4.21.3) (2026-11-27)


### Bug Fixes

* **sign-in:** steps keep the issuer's route ([#177](https://github.com/structured-id/ui-core/issues/177)) ([8ff75ac](https://github.com/structured-id/ui-core/commit/8ff75ac46524f68ed639afbc41ce2a450c70ea82)), closes [#176](https://github.com/structured-id/ui-core/issues/176)

## [4.21.2](https://github.com/structured-id/ui-core/compare/v4.21.1...v4.21.2) (2026-11-27)


### Bug Fixes

* **ui-profile:** registration follows published settings ([#173](https://github.com/structured-id/ui-core/issues/173)) ([721f320](https://github.com/structured-id/ui-core/commit/721f3201a7a92a4ecfde13ce98838ee518e469c4)), closes [#172](https://github.com/structured-id/ui-core/issues/172)

## [4.21.1](https://github.com/structured-id/ui-core/compare/v4.21.0...v4.21.1) (2026-11-25)


### Bug Fixes

* **profile:** passkey sign-in and no assumed sign-in offer ([#148](https://github.com/structured-id/ui-core/issues/148)) ([a99327c](https://github.com/structured-id/ui-core/commit/a99327c57ff5fe2635d7a766d2d34b9478f4a9cb)), closes [#147](https://github.com/structured-id/ui-core/issues/147)

## [4.21.0](https://github.com/structured-id/ui-core/compare/v4.20.0...v4.21.0) (2026-11-25)


### Features

* **profile:** sign in through a registered entry connection ([#144](https://github.com/structured-id/ui-core/issues/144)) ([a4ace12](https://github.com/structured-id/ui-core/commit/a4ace12f79fa725d8fa7e42fb84f8fa01744abec)), closes [#143](https://github.com/structured-id/ui-core/issues/143)
* **profile:** sign-in page offers what its issuer offers ([#146](https://github.com/structured-id/ui-core/issues/146)) ([6657c74](https://github.com/structured-id/ui-core/commit/6657c745417d6b7b1c45f19529c2d4196f5168be)), closes [#145](https://github.com/structured-id/ui-core/issues/145)

## [4.20.0](https://github.com/structured-id/ui-core/compare/v4.19.0...v4.20.0) (2026-11-22)


### Features

* CE account and administration applications ([#136](https://github.com/structured-id/ui-core/issues/136)) ([0b6b22a](https://github.com/structured-id/ui-core/commit/0b6b22ae420499684d5d33d599778b805c694992)), closes [#135](https://github.com/structured-id/ui-core/issues/135)
* **ui-admin:** run the console in the installation's own session ([#139](https://github.com/structured-id/ui-core/issues/139)) ([7ef8860](https://github.com/structured-id/ui-core/commit/7ef88600668955d2135c08dfb5c2aa2126fbd066)), closes [#138](https://github.com/structured-id/ui-core/issues/138)

## [4.19.0](https://github.com/structured-id/ui-core/compare/v4.18.1...v4.19.0) (2026-11-21)


### Features

* **profile:** consent interaction client ([#129](https://github.com/structured-id/ui-core/issues/129)) ([1325784](https://github.com/structured-id/ui-core/commit/1325784134531b8309708f787c23a67a8db0134f)), closes [#128](https://github.com/structured-id/ui-core/issues/128)

## [4.18.1](https://github.com/structured-id/ui-core/compare/v4.18.0...v4.18.1) (2026-11-19)


### Bug Fixes

* **profile:** accept an assigned local username at local sign-in ([#126](https://github.com/structured-id/ui-core/issues/126)) ([f372add](https://github.com/structured-id/ui-core/commit/f372add18be625110a24a7e2d53ab68d6dab8d71)), closes [#125](https://github.com/structured-id/ui-core/issues/125)

## [4.18.0](https://github.com/structured-id/ui-core/compare/v4.17.2...v4.18.0) (2026-11-19)


### Features

* **profile:** give the typed login to methods beside the password ([#122](https://github.com/structured-id/ui-core/issues/122)) ([2e89773](https://github.com/structured-id/ui-core/commit/2e897734731e1c83eb28806d5d9c6ae1e59dfe82)), closes [#121](https://github.com/structured-id/ui-core/issues/121)

## [4.17.2](https://github.com/structured-id/ui-core/compare/v4.17.1...v4.17.2) (2026-11-19)


### Bug Fixes

* **profile:** return to a root-addressed issuer's request ([#119](https://github.com/structured-id/ui-core/issues/119)) ([ab4d4a7](https://github.com/structured-id/ui-core/commit/ab4d4a7ab16fb544421ecbe58d28e65a81f961a6)), closes [#118](https://github.com/structured-id/ui-core/issues/118)

## [4.17.1](https://github.com/structured-id/ui-core/compare/v4.17.0...v4.17.1) (2026-11-19)


### Bug Fixes

* **auth:** ask for a discoverable passkey without a login ([#116](https://github.com/structured-id/ui-core/issues/116)) ([a24022d](https://github.com/structured-id/ui-core/commit/a24022d1de3b34880113ecbab0d551b6dd0bc283)), closes [#115](https://github.com/structured-id/ui-core/issues/115)

## [4.17.0](https://github.com/structured-id/ui-core/compare/v4.16.0...v4.17.0) (2026-11-19)


### Features

* **auth:** passwordless registration client ([#113](https://github.com/structured-id/ui-core/issues/113)) ([076d1f8](https://github.com/structured-id/ui-core/commit/076d1f8731f1108b80ecb438e32e5aa8f5c96b7c)), closes [#112](https://github.com/structured-id/ui-core/issues/112)

## [4.16.0](https://github.com/structured-id/ui-core/compare/v4.15.3...v4.16.0) (2026-11-18)


### Features

* **passkey:** offer passkeys in the sign-in field's autofill ([#110](https://github.com/structured-id/ui-core/issues/110)) ([9964b24](https://github.com/structured-id/ui-core/commit/9964b24228d9788882ed2dbb792300440f6848fe)), closes [#109](https://github.com/structured-id/ui-core/issues/109)

## [4.15.3](https://github.com/structured-id/ui-core/compare/v4.15.2...v4.15.3) (2026-11-15)


### Bug Fixes

* **auth:** accept the current opaque client's registration and sign-in finish ([#107](https://github.com/structured-id/ui-core/issues/107)) ([727c821](https://github.com/structured-id/ui-core/commit/727c821e04d09854400b6bb2254ba667ef34a63e)), closes [#106](https://github.com/structured-id/ui-core/issues/106)

## [4.15.2](https://github.com/structured-id/ui-core/compare/v4.15.1...v4.15.2) (2026-11-12)


### Bug Fixes

* **refusal:** say what an MFA_REQUIRED refusal asks for ([#103](https://github.com/structured-id/ui-core/issues/103)) ([b30475c](https://github.com/structured-id/ui-core/commit/b30475c00bc0fe263bec04a3317b6345b67d5bf8)), closes [#102](https://github.com/structured-id/ui-core/issues/102)

## [4.15.1](https://github.com/structured-id/ui-core/compare/v4.15.0...v4.15.1) (2026-11-10)


### Bug Fixes

* **auth:** show a refused password sign-in as a sign-in refusal ([#100](https://github.com/structured-id/ui-core/issues/100)) ([759cce7](https://github.com/structured-id/ui-core/commit/759cce73252ea310867f524c2f41f03ea47d1e9d)), closes [#99](https://github.com/structured-id/ui-core/issues/99)

## [4.15.0](https://github.com/structured-id/ui-core/compare/v4.14.2...v4.15.0) (2026-11-08)


### Features

* **profile:** complete the second factor a sign-in owes ([#97](https://github.com/structured-id/ui-core/issues/97)) ([6e646a0](https://github.com/structured-id/ui-core/commit/6e646a0af5335611555d36c734a4eae6c6c97be1)), closes [#96](https://github.com/structured-id/ui-core/issues/96)

## [4.14.2](https://github.com/structured-id/ui-core/compare/v4.14.1...v4.14.2) (2026-11-05)


### Bug Fixes

* **deps:** take @structured-id/ids 0.7 and @structured-id/proto 0.14 ([#93](https://github.com/structured-id/ui-core/issues/93)) ([1a214f0](https://github.com/structured-id/ui-core/commit/1a214f026df8b98cba662129eb21ce9837a27270)), closes [#92](https://github.com/structured-id/ui-core/issues/92)

## [4.14.1](https://github.com/structured-id/ui-core/compare/v4.14.0...v4.14.1) (2026-11-05)


### Bug Fixes

* **identity:** consumers take the typed identity answers ([#90](https://github.com/structured-id/ui-core/issues/90)) ([48b523c](https://github.com/structured-id/ui-core/commit/48b523c5c6591f19c910c40167dec428930caf25)), closes [#89](https://github.com/structured-id/ui-core/issues/89)

## [4.14.0](https://github.com/structured-id/ui-core/compare/v4.13.0...v4.14.0) (2026-11-05)


### Features

* **identity:** typed identity references ([#87](https://github.com/structured-id/ui-core/issues/87)) ([0697128](https://github.com/structured-id/ui-core/commit/06971288e408b07d38014416cf125162e4bac5b1)), closes [#86](https://github.com/structured-id/ui-core/issues/86)

## [4.13.0](https://github.com/structured-id/ui-core/compare/v4.12.0...v4.13.0) (2026-11-05)


### Features

* **profile:** typed identifiers on the auth API ([#84](https://github.com/structured-id/ui-core/issues/84)) ([19ce7a8](https://github.com/structured-id/ui-core/commit/19ce7a8127bd7224c2266f54c536d2641c3e63c6)), closes [#83](https://github.com/structured-id/ui-core/issues/83)

## [4.12.0](https://github.com/structured-id/ui-core/compare/v4.11.0...v4.12.0) (2026-11-04)


### Features

* **grpc:** export the operation context interceptor ([#81](https://github.com/structured-id/ui-core/issues/81)) ([93488f9](https://github.com/structured-id/ui-core/commit/93488f9a67911bfa4bbbad4f56060d3f6af25788)), closes [#80](https://github.com/structured-id/ui-core/issues/80)

## [4.11.0](https://github.com/structured-id/ui-core/compare/v4.10.0...v4.11.0) (2026-11-03)


### Features

* **grpc:** send the operation context on keyed methods ([#78](https://github.com/structured-id/ui-core/issues/78)) ([e6cb1ab](https://github.com/structured-id/ui-core/commit/e6cb1abc5c1adf59494fa7bad8a64d8018840558)), closes [#77](https://github.com/structured-id/ui-core/issues/77)

## [4.10.0](https://github.com/structured-id/ui-core/compare/v4.9.0...v4.10.0) (2026-11-03)


### Features

* **transport:** send an operation key with state-changing calls ([#72](https://github.com/structured-id/ui-core/issues/72)) ([edbeac9](https://github.com/structured-id/ui-core/commit/edbeac9dba659dcd8df73b630a2392611bc37690))

## [4.9.0](https://github.com/structured-id/ui-core/compare/v4.8.0...v4.9.0) (2026-11-02)


### Features

* **passkey:** share the passkey ceremony on the WebAuthn JSON forms ([#69](https://github.com/structured-id/ui-core/issues/69)) ([53b77b4](https://github.com/structured-id/ui-core/commit/53b77b4933796dd7c8b6a9c1e3dca0fbb1389f92)), closes [#68](https://github.com/structured-id/ui-core/issues/68)

## [4.8.0](https://github.com/structured-id/ui-core/compare/v4.7.2...v4.8.0) (2026-11-02)


### Features

* **refusal:** name a closed registration ([#66](https://github.com/structured-id/ui-core/issues/66)) ([6f60ee8](https://github.com/structured-id/ui-core/commit/6f60ee8ca5bb7500cd20ca21c36a7cc6925e3ed5)), closes [#65](https://github.com/structured-id/ui-core/issues/65)

## [4.7.2](https://github.com/structured-id/ui-core/compare/v4.7.1...v4.7.2) (2026-10-30)


### Bug Fixes

* **session:** call the host's session service under /api ([#63](https://github.com/structured-id/ui-core/issues/63)) ([861918c](https://github.com/structured-id/ui-core/commit/861918c60c63e12dd621ca5b488cc29cc169216d)), closes [#62](https://github.com/structured-id/ui-core/issues/62)

## [4.7.1](https://github.com/structured-id/ui-core/compare/v4.7.0...v4.7.1) (2026-10-27)


### Bug Fixes

* **ceremony:** show progress and activity under reduced motion ([#59](https://github.com/structured-id/ui-core/issues/59)) ([0372f36](https://github.com/structured-id/ui-core/commit/0372f3602bbe6807b179e5deec29726c118ef34d)), closes [#58](https://github.com/structured-id/ui-core/issues/58)

## [4.7.0](https://github.com/structured-id/ui-core/compare/v4.6.0...v4.7.0) (2026-10-26)


### Features

* **profile:** upstream identity provider sign-in ([#56](https://github.com/structured-id/ui-core/issues/56)) ([856b9c9](https://github.com/structured-id/ui-core/commit/856b9c9a33dab570836687e2a409fe64b2c9eef3)), closes [#55](https://github.com/structured-id/ui-core/issues/55)

## [4.6.0](https://github.com/structured-id/ui-core/compare/v4.5.0...v4.6.0) (2026-10-25)


### Features

* **deps:** move to @structured-id/proto 0.6 ([#53](https://github.com/structured-id/ui-core/issues/53)) ([51adcfd](https://github.com/structured-id/ui-core/commit/51adcfd2142741359b4c445a700f31405d6b954f)), closes [#52](https://github.com/structured-id/ui-core/issues/52)

## [4.5.0](https://github.com/structured-id/ui-core/compare/v4.4.0...v4.5.0) (2026-10-24)


### Features

* **session:** read and end the session over the UI host ([#50](https://github.com/structured-id/ui-core/issues/50)) ([964a573](https://github.com/structured-id/ui-core/commit/964a57372d133abae57b9d08ef4752892011545b)), closes [#49](https://github.com/structured-id/ui-core/issues/49)

## [4.4.0](https://github.com/structured-id/ui-core/compare/v4.3.1...v4.4.0) (2026-10-23)


### Features

* **deps:** move to @structured-id/proto 0.4 ([db3d921](https://github.com/structured-id/ui-core/commit/db3d921d879a8de16bdda3aeb7529bd964b6c69a)), closes [#44](https://github.com/structured-id/ui-core/issues/44)
* **deps:** move to @structured-id/proto 0.4 ([#46](https://github.com/structured-id/ui-core/issues/46)) ([db3d921](https://github.com/structured-id/ui-core/commit/db3d921d879a8de16bdda3aeb7529bd964b6c69a))

## [4.3.1](https://github.com/structured-id/ui-core/compare/v4.3.0...v4.3.1) (2026-10-22)


### Bug Fixes

* **auth:** the registration result carries no Profile identifier ([#42](https://github.com/structured-id/ui-core/issues/42)) ([a84784e](https://github.com/structured-id/ui-core/commit/a84784ec766eaecbda9109758de0f270eef9dc85)), closes [#41](https://github.com/structured-id/ui-core/issues/41)

## [4.3.0](https://github.com/structured-id/ui-core/compare/v4.2.0...v4.3.0) (2026-10-22)


### Features

* **email:** check addresses with structured-email-address ([#39](https://github.com/structured-id/ui-core/issues/39)) ([d73ceee](https://github.com/structured-id/ui-core/commit/d73ceee3633dab68d8b47c797e9f5375134a85fb)), closes [#38](https://github.com/structured-id/ui-core/issues/38)

## [4.2.0](https://github.com/structured-id/ui-core/compare/v4.1.0...v4.2.0) (2026-10-21)


### Features

* **principal-input:** label several types as Login until recognized ([#34](https://github.com/structured-id/ui-core/issues/34)) ([e0e4de8](https://github.com/structured-id/ui-core/commit/e0e4de8e41a0a6483e4d2694fc0dcc17df469d99)), closes [#33](https://github.com/structured-id/ui-core/issues/33)


### Bug Fixes

* **principal:** send a global username as typed ([#36](https://github.com/structured-id/ui-core/issues/36)) ([701751d](https://github.com/structured-id/ui-core/commit/701751d0e10c3b72a752d01fd747d903998da1ec)), closes [#35](https://github.com/structured-id/ui-core/issues/35)

## [4.1.0](https://github.com/structured-id/ui-core/compare/v4.0.0...v4.1.0) (2026-10-20)


### Features

* **forms:** admitted principal types and field-bound refusals ([#31](https://github.com/structured-id/ui-core/issues/31)) ([4c8909f](https://github.com/structured-id/ui-core/commit/4c8909fee4ef5881dc279cbd023647b7fe6498fd)), closes [#30](https://github.com/structured-id/ui-core/issues/30)

## [4.0.0](https://github.com/structured-id/ui-core/compare/v3.2.0...v4.0.0) (2026-10-17)


### ⚠ BREAKING CHANGES

* **profile:** SidRegistrationForm no longer takes passwordMinLength and passwordMinLengthText; it loads the policy (passwordPolicyFn) and takes passwordRuleText(rule, count) for the messages.

### Bug Fixes

* **profile:** check new passwords against the server policy ([#28](https://github.com/structured-id/ui-core/issues/28)) ([b31b0b0](https://github.com/structured-id/ui-core/commit/b31b0b0e448401a23ddd05cd5f7db68db64a8b91)), closes [#27](https://github.com/structured-id/ui-core/issues/27)

## [3.2.0](https://github.com/structured-id/ui-core/compare/v3.1.1...v3.2.0) (2026-10-16)


### Features

* **bff:** report the sign-out outcome ([#25](https://github.com/structured-id/ui-core/issues/25)) ([cdb468e](https://github.com/structured-id/ui-core/commit/cdb468e864b315d3d11370acf8802fcea5b5f286)), closes [#24](https://github.com/structured-id/ui-core/issues/24)

## [3.1.1](https://github.com/structured-id/ui-core/compare/v3.1.0...v3.1.1) (2026-10-16)


### Bug Fixes

* **forms:** check sign-in fields once left, one required text ([#22](https://github.com/structured-id/ui-core/issues/22)) ([9cd29cb](https://github.com/structured-id/ui-core/commit/9cd29cb1b87792b22ee8301fd92d34437e334aae)), closes [#21](https://github.com/structured-id/ui-core/issues/21)

## [3.1.0](https://github.com/structured-id/ui-core/compare/v3.0.0...v3.1.0) (2026-10-16)


### Features

* **profile:** take the instance claim state from proto 0.3 ([#19](https://github.com/structured-id/ui-core/issues/19)) ([c95fee9](https://github.com/structured-id/ui-core/commit/c95fee92217ba14f8ccfb1f7bf3f1a6e76db5bbc)), closes [#18](https://github.com/structured-id/ui-core/issues/18)

## [3.0.0](https://github.com/structured-id/ui-core/compare/v2.0.0...v3.0.0) (2026-10-10)


### ⚠ BREAKING CHANGES

* **auth:** `changePassword(credentialId, newPassword, onProgress)` becomes `changePassword({ credentialId, newPassword, currentPassword }, onProgress)`; `RegistrationProgress` is replaced by `PasswordOperationProgress`; `ZkppClientApi.loginFinish` takes the OPAQUE context as a fourth argument.
* **ui:** consume generated SDK clients ([#12](https://github.com/structured-id/ui-core/issues/12))

### Features

* **auth:** password ceremony and current-password proof in a change ([#14](https://github.com/structured-id/ui-core/issues/14)) ([e193e27](https://github.com/structured-id/ui-core/commit/e193e27ed6af92ea48c0cba4b747e9c651a39563)), closes [#13](https://github.com/structured-id/ui-core/issues/13)


### Code Refactoring

* **ui:** consume generated SDK clients ([#12](https://github.com/structured-id/ui-core/issues/12)) ([ed32342](https://github.com/structured-id/ui-core/commit/ed32342180ec9a81e5c5396263d0911e63d0f0b0)), closes [#11](https://github.com/structured-id/ui-core/issues/11)

## [1.3.0](https://github.com/structured-id/ui-core/compare/v1.2.0...v1.3.0) (2026-10-07)

### ⚠ BREAKING CHANGES

* useAuth (session state) and useOpaqueAuth are removed;
use createAuth. completePasswordReset takes the operation id and a
PasswordRegistrationProof. SidRegistrationForm registerFn receives
(identifier, password, extras { inviteCode?, claimToken? }) and a progress
callback. initBff takes no cookie name and bffCsrfToken answers after
checkBffSession. Account composables need initAccountApi at startup;
startBffLogin returns to a path. oauth2Authorize requires issuerHandle.
passwordOperationMessage and ERROR_KEYS are removed; use refusalMessage
and REFUSAL_TEXTS. The generated Principal no longer has subjectType or
subjectId, and PrincipalSubjectType is gone.

### Features

* password ceremonies on the ZKPP client ([dbf129f](https://github.com/structured-id/ui-core/commit/dbf129fa4c4d2a1590860fd2161793ec7a626c64)), closes [structured-id/opaque#2](https://github.com/structured-id/opaque/issues/2)

## [1.2.0](https://github.com/structured-id/ui-core/compare/v1.1.0...v1.2.0) (2026-05-07)

### Features

* **profile:** enforce 6-char min username on registration ([5808c55](https://github.com/structured-id/ui-core/commit/5808c554ecacdecb17723edf40b57c66fbef0968))

## [1.1.0](https://github.com/structured-id/ui-core/compare/v1.0.1...v1.1.0) (2026-05-07)

### Features

* **profile:** add showConfirmPassword prop to SidRegistrationForm ([12efca1](https://github.com/structured-id/ui-core/commit/12efca1341a213f6b7c08da594b143d530f22d56))

## [1.0.1](https://github.com/structured-id/ui-core/compare/v1.0.0...v1.0.1) (2026-05-06)

### Bug Fixes

* **npm:** add repository field for provenance verification ([019015f](https://github.com/structured-id/ui-core/commit/019015f10daf14ea583540a94b7b6025fc015af5))

## 1.0.0 (2026-05-06)

### Features

* **ci:** add PR validation workflow ([653b6a8](https://github.com/structured-id/ui-core/commit/653b6a858b588ba8ee1a9618d89b19bcee458473))

### Bug Fixes

* **ci:** drop @semantic-release/npm — use exec publishCmd for OIDC ([622b745](https://github.com/structured-id/ui-core/commit/622b7450dfad5f6b82cdd8ed124d5d3b601e7bd0))
* **ci:** use GitHub App token for semantic-release (mirror gitlab-mcp pattern) ([fa2ee7f](https://github.com/structured-id/ui-core/commit/fa2ee7f6a47f36925e8ae380496fbd7bb0557a57))
* **submodule:** retarget proto to GitHub HEAD ([c4e9236](https://github.com/structured-id/ui-core/commit/c4e9236a7887f28fd3bedeb238d2eef15e56ec49))
* **submodule:** retarget proto to GitHub initial commit ([a1e59d0](https://github.com/structured-id/ui-core/commit/a1e59d05c2e1b881ac3b61e8fe4eb56460973b4d))
