# Changesets

Every change a user would notice gets a changeset: `pnpm changeset`, pick the bump (patch: a fix;
minor: a feature; major: something that breaks how the platform is used) and write one or two
sentences for the release notes. Commit the file with the change.

All `@aiqa/*` packages move together (one platform version). Releasing is
[docs/releasing.md](../docs/releasing.md): `pnpm release:version`, commit, tag `vX.Y.Z`, push the tag.
