# Releasing

Releases use [Changesets](https://github.com/changesets/changesets). Every `@aiqa/*` package moves
together (a fixed group), so one version number describes the platform.

## While you work

When a change is worth a line in the changelog, add a changeset with it:

```bash
pnpm changeset
```

Pick the bump (patch for a fix, minor for a feature, major for a breaking change) and write one or
two sentences for a reader of the changelog. The file lands in `.changeset/` and is committed with
the change. Changes with no user-facing effect (tests, CI, refactors) need no changeset.

## Cutting a release

```bash
pnpm release:version          # applies the changesets: versions, package CHANGELOGs, root CHANGELOG.md
git add -A && git commit -m "chore(release): v1.2.0"
git tag v1.2.0
git push origin main v1.2.0
```

The tag starts `.github/workflows/release.yml`, which:

1. checks the tag matches the version in `package.json` (`scripts/release/notes.mjs`);
2. takes that version's section of `CHANGELOG.md` as the release notes;
3. builds a CycloneDX SBOM of the whole workspace (`ai-qa-platform-<tag>.cdx.json`);
4. creates the GitHub release with the notes and the SBOM attached.
5. builds the order service and web app images, pushes them to GitHub Container Registry as
   `ghcr.io/logeshlodi/aiqa-order-service:<version>` and `ghcr.io/logeshlodi/aiqa-web:<version>`,
   signs each by its digest with cosign and attaches the SBOM to it as a signed attestation.

## Checking an image's signature

The images are signed keyless: the signature names the workflow run that made it, through GitHub's
OIDC token, so there is no key to keep or rotate. With [cosign](https://docs.sigstore.dev/cosign/system_config/installation/)
installed:

```bash
cosign verify ghcr.io/logeshlodi/aiqa-order-service:1.2.0 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github.com/logeshlodi/AI-QA-Platform/\.github/workflows/release\.yml@refs/tags/v'

# The SBOM attached to the same image
cosign verify-attestation --type cyclonedx ghcr.io/logeshlodi/aiqa-order-service:1.2.0 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github.com/logeshlodi/AI-QA-Platform/\.github/workflows/release\.yml@refs/tags/v' \
  | jq -r '.payload | @base64d | fromjson | .predicate.components | length'
```

`cosign verify` fails unless the image was signed by this repository's release workflow on a version
tag. After the first push, check each package's visibility in its settings on GitHub, and make it
public if others should pull it without signing in.

## Stable or experimental

Not everything in the platform is equally mature. [`features.md`](features.md) labels each feature
**stable**, **beta** or **experimental**; a unit test checks the labels and that every package is
listed. Change a label in the same pull request that changes the feature's maturity.

## Version rules

- **Major**: a CLI command, config key, environment variable or exported API is removed or changes
  meaning.
- **Minor**: a new command, agent, suite or option.
- **Patch**: a fix, a docs change worth announcing, a dependency update with no visible effect.

## Packages on GitHub Packages

The framework packages another team would use (`playwright-framework`, `api-framework`, `expect`,
`shared`, `reporting-engine`) are published to GitHub Packages by the same tag, under the owner's
scope: `@logeshlodi/playwright-framework` and so on, at the versions Changesets keeps. The workspace
packages they use (`ai-engine`, `doc-compare`, `self-healing-engine`, `test-data-engine`, `ux`) are
published with them, so a consumer needs one registry. `scripts/release/packages.mjs` compiles each
to CommonJS with its type declarations, turns its workspace and catalog dependencies into version
ranges, and makes `@playwright/test` a peer dependency, because a run refuses two copies of it.

```bash
node scripts/release/packages.mjs pack             # build and pack into .aiqa/packages/tarballs
node scripts/release/packages.mjs publish          # what would be published (add --send to publish)
```

[`examples/package-consumer`](../examples/package-consumer/README.md) is another team's test project
using them: one UI test and one API test. CI installs it from the packed tarballs on every pull
request, so a change that breaks the published packages fails before it is released. Copied into a
repository of its own, it installs the released versions from GitHub Packages.

Installed from a registry, the packages keep their run-time files (`.aiqa/`: run history, target
status, saved logins) in the project that runs the suites, not in `node_modules`.
