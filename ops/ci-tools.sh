#!/usr/bin/env bash
# Outils des montages (FFmpeg, dépendances, navigateur). Les paquets viennent d'abord de notre réserve (~/debs, remplie par
# .github/workflows/outils.yml) : aucun miroir à joindre. Sans réserve : téléchargement coupé s'il se fige, puis réessayé ailleurs.
# ci-tools.sh | ci-tools.sh navigateur | ci-tools.sh garder <ffmpeg|nav> (remplit la réserve avec ce qui vient d'être téléchargé)
set -uo pipefail
. /etc/os-release
R="$HOME/debs/$VERSION_ID"
again() { # again <secondes> <commande…> : 3 essais au plus
  local s=$1 i; shift
  for i in 1 2 3; do timeout -k 5 "$s" "$@" && return 0; echo "Essai $i interrompu ou en échec : $1 $2 $3"; ailleurs; sleep 1; done
  return 1
}
# Miroir figé : l'installation coupée est vraiment arrêtée (sinon elle garde le verrou), puis essai suivant sur le serveur principal d'Ubuntu
ailleurs() { sudo pkill -9 -x apt-get; sudo pkill -9 -x dpkg; sudo dpkg --configure -a >/dev/null 2>&1; sudo sed -i 's#http://azure\.archive\.ubuntu\.com#http://archive.ubuntu.com#g' /etc/apt/apt-mirrors.txt /etc/apt/sources.list /etc/apt/sources.list.d/*.sources 2>/dev/null; return 0; }
# Paquets de la réserve, sans réseau ; échec si elle manque ou ne va plus avec cette machine
reserve() {
  [ -f "$R/$1/ok" ] || return 1
  ls "$R/$1"/*.deb >/dev/null 2>&1 || return 0
  # dpkg, pas apt : apt voudrait retélécharger la même version. Déjà installé ou plus récent sur la machine : laissé tel quel
  sudo timeout -k 5 90 dpkg -i -E -G "$R/$1"/*.deb >/dev/null && echo "Réserve utilisée : $1"
}
# Le navigateur démarre-t-il vraiment ?
marche() { timeout -k 5 40 node -e "require('playwright').chromium.launch().then((b) => b.close()).catch((e) => { console.error(String(e).slice(0, 300)); process.exit(1); })"; }
if [ "${1:-}" = garder ]; then
  dpkg -s "$([ "$2" = nav ] && echo fonts-wqy-zenhei || echo ffmpeg)" >/dev/null || exit 1 # jamais une réserve incomplète
  mkdir -p "$R/$2" && { cp /var/cache/apt/archives/*.deb "$R/$2/" 2>/dev/null; sudo rm -f /var/cache/apt/archives/*.deb; touch "$R/$2/ok"; ls "$R/$2" | wc -l; }; exit $?
fi
APT='-qq -o Acquire::http::Timeout=15 -o Acquire::https::Timeout=15 -o Acquire::Retries=2 -o DPkg::Lock::Timeout=60'
if [ "${1:-}" = navigateur ]; then
  again 90 npx playwright install chromium || exit 1
  reserve nav && marche && exit 0
  # Il manque surtout des polices de secours (écritures rares) : un essai court, et le montage part quand même si le navigateur marche
  timeout -k 5 "${DELAI:-40}" npx playwright install-deps chromium || ailleurs
  marche && exit 0
  again 90 npx playwright install-deps chromium && marche; exit $?
fi
# Seulement les dépôts d'Ubuntu : les autres (inutiles ici) peuvent aussi se figer
U=/etc/apt/sources.list.d/ubuntu.sources; [ -f $U ] && APT="$APT -o Dir::Etc::sourcelist=$U -o Dir::Etc::sourceparts=-"
(command -v ffmpeg >/dev/null || { reserve ffmpeg && ffmpeg -version >/dev/null; } || again $((${DELAI:-65} + 5)) sudo timeout -k 5 "${DELAI:-65}" bash -c "dpkg --configure -a; apt-get update $APT; apt-get install -y $APT ffmpeg") & apt=$!
again 120 npm ci --ignore-scripts --no-audit --no-fund; n=$?
wait $apt && [ $n = 0 ] && ffmpeg -version | head -1
