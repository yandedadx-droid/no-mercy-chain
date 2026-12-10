#!/bin/zsh
set -eu
cd -- "${0:A:h}/.."
if [[ ! -f dist/index.html ]]; then
  npm run build
fi
exec npm run preview -- --open
