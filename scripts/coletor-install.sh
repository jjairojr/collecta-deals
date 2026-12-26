#!/bin/sh
# Instala o coletor local de preços (com.collecta.coletor) a partir deste checkout.
# Rode num checkout limpo do main: o binário sai deste código.
set -eu

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/.." && pwd)"
dest="/Users/Shared/collecta-bot/coletor"
uid="$(id -u)"

mkdir -p "$dest" "$HOME/Library/Logs/collecta"

# Primeira instalação: copia de ~/Documents só o que o coletor usa (histórico de
# preços de mercado, snapshots de ofertas, cadência e liberação da Liga). Não
# apaga nada da origem e não copia pedidos, conversas nem outros dados de cliente.
# Com data/ já criado, não copia de novo (o coletor passa a ser o dono dali).
src="${COLETOR_DADOS_ORIGEM:-$HOME/Documents/www/opdeals/data}"
if [ ! -d "$dest/data" ]; then
	rm -rf "$dest/data.novo"
	mkdir -p "$dest/data.novo"
	for item in tracking tracking-pkm tracking-rft jpimport-pkm cardrush-pkm.json \
		snapshot.json snapshot-rft.json scheduler.json cf-clearance.json; do
		[ -e "$src/$item" ] || continue
		cp -Rpc "$src/$item" "$dest/data.novo/" 2>/dev/null || cp -Rp "$src/$item" "$dest/data.novo/"
		echo "copiado: $item"
	done
	mv "$dest/data.novo" "$dest/data"
fi
(cd "$repo" && CGO_ENABLED=0 go build -o "$dest/opdeals-server.new" ./cmd/server)
# cfgate também fora de ~/Documents (ver scripts/com.collecta.cfgate.plist).
bindir="/Users/Shared/collecta-bot/bin"
mkdir -p "$bindir"
(cd "$repo" && go build -o "$bindir/cfgate.new" ./cmd/cfgate)
chmod 755 "$bindir" "$bindir/cfgate.new"
mv "$bindir/cfgate.new" "$bindir/cfgate"
mv "$dest/opdeals-server.new" "$dest/opdeals-server"
chmod 755 "$dest" "$dest/opdeals-server"

# Scripts do sync-up das 8h30, que agora lê os arquivos do coletor.
mkdir -p "$dest/scripts"
cp "$here/_common.sh" "$here/sync-up.sh" "$dest/scripts/"
chmod 755 "$dest/scripts" "$dest/scripts/sync-up.sh"

# cfgate primeiro (passa a gravar a liberação da Liga em $dest/data), depois o
# coletor e o sync-up. O sync-up não roda ao carregar, só às 8h30.
for svc in cfgate coletor sync-up; do
	p="$HOME/Library/LaunchAgents/com.collecta.$svc.plist"
	cp "$here/com.collecta.$svc.plist" "$p"
	launchctl bootout "gui/$uid/com.collecta.$svc" 2>/dev/null || true
	# bootout termina em segundo plano; espera sair antes de carregar de novo.
	n=0
	while launchctl print "gui/$uid/com.collecta.$svc" >/dev/null 2>&1 && [ "$n" -lt 20 ]; do
		sleep 1; n=$((n + 1))
	done
	launchctl bootstrap "gui/$uid" "$p"
done

echo "Coletor instalado: $dest/opdeals-server, log em ~/Library/Logs/collecta/coletor.log"
echo "Confira: launchctl list | grep com.collecta.coletor"
