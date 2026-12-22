#!/usr/bin/env bash
# Outils des montages (FFmpeg, dépendances, navigateur). Un téléchargement figé est coupé puis réessayé : il ne bloque plus un montage.
set -uo pipefail
again() { # again <secondes> <commande…> : 3 essais au plus
  local s=$1 i; shift
  for i in 1 2 3; do timeout -k 5 "$s" "$@" && return 0; echo "Essai $i interrompu ou en échec : $1 $2 $3"; sleep 2; done
  return 1
}
APT='-qq -o Acquire::http::Timeout=15 -o Acquire::https::Timeout=15 -o Acquire::Retries=2 -o DPkg::Lock::Timeout=60'
if [ "${1:-}" = navigateur ]; then
  again 150 npx playwright install --with-deps chromium; exit $?
fi
(command -v ffmpeg >/dev/null || again 120 sudo timeout -k 5 110 bash -c "dpkg --configure -a; apt-get update $APT; apt-get install -y $APT ffmpeg") & apt=$!
again 120 npm ci --ignore-scripts --no-audit --no-fund; n=$?
wait $apt && [ $n = 0 ] && ffmpeg -version | head -1
