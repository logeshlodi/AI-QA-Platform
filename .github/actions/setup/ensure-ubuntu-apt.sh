#!/usr/bin/env bash
# Makes sure apt on an Ubuntu runner can install packages from the Ubuntu archive (main and universe).
#
# `playwright install --with-deps` asks apt for fonts and libraries from the Ubuntu archive. A GitHub
# runner image once shipped with only Microsoft's package source configured (Ubuntu 26.04, image
# 20261207), so every font was "Unable to locate package" and the browser install failed. This script
# checks whether apt knows a package that only the archive's universe component has, and adds the
# archive when it does not. On a complete image it only runs `apt-get update` and changes nothing.
set -euo pipefail

# A package from universe that Playwright's font list needs on every Ubuntu release it supports.
PROBE=fonts-unifont

# Microsoft's package source on the image sometimes answers 403 or comes unsigned (13 Dec, Ubuntu
# 26.04), and apt-get update then fails the whole job. Nothing Playwright needs comes from it, so a
# failed update turns that source off and tries again; a later `apt-get update` by
# `playwright install --with-deps` would otherwise fail the same way.
if ! sudo apt-get update -qq; then
  echo "::warning::apt-get update failed; turning off Microsoft's package source and trying again."
  for source in $(grep -lrs 'packages.microsoft.com' /etc/apt/sources.list.d/); do
    sudo mv "$source" "$source.disabled"
  done
  sudo apt-get update -qq
fi
if apt-cache show "$PROBE" >/dev/null 2>&1; then
  echo "apt already reaches the Ubuntu archive."
  exit 0
fi

# shellcheck source=/dev/null
. /etc/os-release
echo "::warning::This runner's apt has no Ubuntu archive source; adding it for ${VERSION_CODENAME}."
sudo tee /etc/apt/sources.list.d/aiqa-ubuntu-archive.sources >/dev/null <<EOF
Types: deb
URIs: http://archive.ubuntu.com/ubuntu
Suites: ${VERSION_CODENAME} ${VERSION_CODENAME}-updates ${VERSION_CODENAME}-security
Components: main universe
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
EOF
sudo apt-get update -qq
apt-cache show "$PROBE" >/dev/null
echo "apt now reaches the Ubuntu archive."
