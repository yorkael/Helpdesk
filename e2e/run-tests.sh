#!/usr/bin/env bash
# Runs inside the e2e service (see run.ps1): copies the read-only sources, installs with the lockfile, type checks
# and runs Playwright. Its arguments go to "playwright test", e.g. a file name filter.
set -euo pipefail

# The image has Node but no corepack, so the pnpm of package.json ("packageManager") is installed with npm, at that
# exact version, into the user's home; npm checks the package against the registry's integrity hash.
pnpm_version="$(node -p "require('/src/package.json').packageManager.split('@')[1]")"
npm install --silent --no-audit --no-fund --prefix "$HOME/pnpm" "pnpm@${pnpm_version}"
pnpm="$HOME/pnpm/node_modules/.bin/pnpm"
echo "Node $(node --version), pnpm $("$pnpm" --version)"

work="$HOME/work"
mkdir -p "$work"
tar --exclude=./node_modules -C /src -cf - . | tar -C "$work" -xf -
cd "$work"

"$pnpm" install --frozen-lockfile
"$pnpm" exec tsc --noEmit
exec "$pnpm" exec playwright test "$@"
