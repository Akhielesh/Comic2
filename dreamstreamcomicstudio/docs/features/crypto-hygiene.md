# Crypto hygiene

What the backend's runtime and its crypto code hold to, and the tests that keep it that way.

## One exact Node release

- **Image.** Every `FROM` in `Dockerfile.cloudflare` (both stages) and the Railway fallback `Dockerfile` names
  `node:22.23.5-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`. The digest is the
  tag's multi-arch image index, so a rebuild gets the same image on any platform.
- **Local and Pages builds.** `.nvmrc` and `.node-version` name the same release, 22.23.5. `package.json` `engines.node`
  is `>=22.20.0`, the first Node 22 release that ships OpenSSL 3.5. The GitHub workflows set `node-version: 22`
  (the major); `server-boot.yml` reads the major from the Dockerfile.
- **Build check.** The runtime stage of `Dockerfile.cloudflare` runs
  `node -e "require('tls').createSecureContext({ecdhCurve:'X25519MLKEM768'})"` before anything is copied in. The build
  stops if the image's OpenSSL does not offer the hybrid X25519 + ML-KEM-768 key exchange group. The backend itself
  sets no curve: TLS uses OpenSSL's defaults (see the guards below).
- **Tests.** `tests/edge/nodeRuntime.test.ts` requires an exact `x.y.z-slim@sha256:<64 hex>` in every `FROM`, one image
  across both Dockerfiles, `.nvmrc` and `.node-version` equal to the tag's version, an engines floor of at least
  22.20.0 that `.nvmrc` satisfies, and the build check ahead of the first `COPY` or `npm` step.
  `scripts/ci/bootServerBundle.test.ts` checks that the boot script reads the major from a digest-pinned tag.

**Moving to a new release:** change the tag and the digest in every `FROM`, `.nvmrc` and `.node-version` in one
change. Take the digest of the tag's image index from the registry (for example
`docker buildx imagetools inspect node:22.x.y-slim`). The `server-boot` job boots the bundle on the latest Node of the
image's major (`actions/setup-node` with the major it reads from the `FROM` lines), not on the pinned image itself;
the runtime stage's build check runs when the deploy builds the image, and stops that deploy if it fails.

**Updates arrive as pull requests.** Dependabot's `docker` entry in `.github/dependabot.yml` watches both Dockerfiles
in this folder and proposes a newer `node:22.x.y-slim` (tag and digest together) after the same 7-day cooldown as
npm, within the image's major: it ignores the next major and later (a new major is a change made by hand, together
with `engines` and the workflows). The pull request changes only the `FROM` lines, so `tests/edge/nodeRuntime.test.ts`
fails until `.nvmrc` and `.node-version` name the same release in it.

## The guards (`tests/config/cryptoHygiene.test.ts`)

Each check lists today's uses in the test file. A list only shrinks: a new use fails, and so does one fewer until its
entry is lowered or removed. Comment lines are not read, so a note may name what the code avoids.

| Check | Where it looks | Today's list |
| --- | --- | --- |
| TLS keeps Node's defaults: no `rejectUnauthorized` other than `true`, no `NODE_TLS_REJECT_UNAUTHORIZED`, no custom `checkServerIdentity`, and no `ecdhCurve`, `ciphers`, `secureOptions`, `secureProtocol`, TLS `minVersion` / `maxVersion` (in an object or by assignment) or `tls.DEFAULT_*` assignment. In deploy config: no `NODE_TLS_REJECT_UNAUTHORIZED`, `NODE_EXTRA_CA_CERTS`, `--tls-min-v1.x` / `--tls-max-v1.x`, `--tls-cipher-list`, `--tls-keylog` or `--openssl-legacy-provider` / `--openssl-config` / `--openssl-shared-config` | Code: `server`, `shared`, `packages`, every Worker (`api-proxy`, `comics-edge`, `data-egress`, `email-worker`, `live-worker`, `artwork-backup`), `functions`, `deploy`, `scripts`. Config: both Dockerfiles, `railway.json`, every `wrangler` config and `package.json`, and the GitHub workflows (every string var in `api-proxy/wrangler.jsonc` reaches the backend container) | none |
| No general-purpose crypto library as a dependency: `jose`, `jsonwebtoken`, `crypto-js`, `node-forge`, `tweetnacl`, `elliptic`, `@noble/*` (by name or through an `npm:` alias) | every `package.json` outside `node_modules` | none |
| Node ciphers: `createCipheriv` / `createDecipheriv` with a literal algorithm from the list, never the IV-less `createCipher` / `createDecipher`; no `-ecb` cipher name; WebCrypto AES only as listed, its names read in any case (WebCrypto accepts `'aes-cbc'` as AES-CBC) | the folders above and the browser app (`components`, `services`, `lib`, `hooks`, `contexts`, `live`, `App.tsx`, `index.tsx`) | `aes-256-gcm` (`server/src/lib/secureStore.ts`); WebCrypto `AES-GCM` (`packages/monitor-core/src/sealed.ts`, the live Worker's push messages) |
| `Math.random` is not used where ids, codes and tokens are made; those come from `node:crypto` (`randomUUID`, `randomInt`, `randomBytes`) | `server/src/services`, `server/src/routes` (tests aside) | `server/src/services/modelBenchRunner.ts`: 1, retry jitter |

Code that needs a TLS option, a cipher or a library outside these lists is a design change for the owner to agree
before any list changes.
