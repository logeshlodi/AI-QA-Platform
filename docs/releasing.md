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

## Stable or experimental

Not everything in the platform is equally mature. [`features.md`](features.md) labels each feature
**stable**, **beta** or **experimental**; a unit test checks the labels and that every package is
listed. Change a label in the same pull request that changes the feature's maturity.

## Version rules

- **Major**: a CLI command, config key, environment variable or exported API is removed or changes
  meaning.
- **Minor**: a new command, agent, suite or option.
- **Patch**: a fix, a docs change worth announcing, a dependency update with no visible effect.
