---
'@aiqa/cli': minor
'@aiqa/integrations': minor
---

`aiqa jira login` and `logout` keep the Jira API token in the OS secret store (Windows Credential Manager,
macOS Keychain, libsecret) through `@napi-rs/keyring`, after checking it with a read of `/myself`. Every
command that reads Jira uses the stored token when `.env` has the site and email but no token.
