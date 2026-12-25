#!/bin/sh
# Builds the Blood library for a platform with the CLI of this repository, which it builds first if its sources are newer.
# usage: build-blood.sh android|ios|host      (see docs/packaging.md for what each needs)
#        build-blood.sh sync                  (only what `blood test` needs)
set -eu
cd "$(dirname "$0")"
: "${1:?usage: $0 android|ios|host|sync}"
cli=../../packages/cli
[ -d $cli/node_modules ] || (cd $cli && npm ci)
# The last file that the build of the CLI writes.
built=$cli/dist/rn/rn_stash.c
if [ ! -f $built ] || [ -n "$(find $cli/src $cli/package.json $cli/tsconfig*.json ../../blood/rn -type f -newer $built)" ]; then
  (cd $cli && npm run build)
fi
[ "$1" != sync ] || exec node $cli/dist/cli.js sync
exec node $cli/dist/cli.js build --platform "$1"
