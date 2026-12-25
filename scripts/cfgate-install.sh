#!/bin/sh
# Instala só o cfgate (com.collecta.cfgate) a partir deste checkout, fora de
# ~/Documents, e recarrega só esse serviço. O coletor e o sync-up ficam como estão.
#
# Por que fora de ~/Documents: o macOS liga a permissão de Documentos à
# assinatura do binário. Cada build novo em ~/Documents/.../bin/cfgate perdia a
# permissão e o processo travava esperando o aviso na tela (23/12/2026).
#
# Rode num checkout limpo do main, fora de horário de captura.
# Se o cfgate novo não abrir o gateway em 60 s, volta o binário e o plist antigos.
set -eu

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/.." && pwd)"
bindir="/Users/Shared/collecta-bot/bin"
bin="$bindir/cfgate"
plist="$HOME/Library/LaunchAgents/com.collecta.cfgate.plist"
log="$HOME/Library/Logs/collecta/cfgate.log"
coletor_log="$HOME/Library/Logs/collecta/coletor.log"
uid="$(id -u)"
stamp="$(date +%Y%m%d-%H%M%S)"
backup="/Users/Shared/collecta-bot/cfgate-backup-$stamp"

# Captura em andamento usa o gateway: não derruba no meio.
if [ "${FORCE:-0}" != 1 ]; then
	if pgrep -f 'opdeals-server.*capture-once' >/dev/null 2>&1; then
		echo "captura avulsa rodando; tente depois (ou FORCE=1)" >&2
		exit 1
	fi
	if [ -f "$coletor_log" ]; then
		last="$(grep 'SCHED' "$coletor_log" | grep -E 'starting|complete' | tail -1 || true)"
		case "$last" in
		*starting*)
			echo "ciclo do coletor em andamento: $last" >&2
			echo "tente depois (ou FORCE=1)" >&2
			exit 1
			;;
		esac
	fi
fi

mkdir -p "$bindir" "$backup" "$HOME/Library/Logs/collecta"
(cd "$repo" && go build -o "$bin.new" ./cmd/cfgate)
chmod 755 "$bindir" "$bin.new"

# Guarda o que está instalado hoje (binário em uso e plist) para a volta.
[ -f "$plist" ] && cp -p "$plist" "$backup/com.collecta.cfgate.plist"
[ -f "$bin" ] && cp -p "$bin" "$backup/cfgate"
echo "backup em $backup"

mv "$bin.new" "$bin"
cp "$here/com.collecta.cfgate.plist" "$plist"
plutil -lint "$plist" >/dev/null

reload() {
	launchctl bootout "gui/$uid/com.collecta.cfgate" 2>/dev/null || true
	n=0
	while launchctl print "gui/$uid/com.collecta.cfgate" >/dev/null 2>&1 && [ "$n" -lt 20 ]; do
		sleep 1; n=$((n + 1))
	done
	launchctl bootstrap "gui/$uid" "$plist"
}

# Conta as linhas do log antes, para olhar só o que o processo novo escreveu.
before=0
[ -f "$log" ] && before="$(wc -l <"$log" | tr -d ' ')"
reload

ok=0
n=0
while [ "$n" -lt 60 ]; do
	if tail -n +"$((before + 1))" "$log" 2>/dev/null | grep -q 'gateway on' &&
		lsof -nP -iTCP:8891 -sTCP:LISTEN >/dev/null 2>&1; then
		ok=1
		break
	fi
	sleep 1; n=$((n + 1))
done

if [ "$ok" = 1 ]; then
	tail -n +"$((before + 1))" "$log" | tail -3
	echo "cfgate instalado: $bin ($(shasum -a 256 "$bin" | cut -c1-16)…)"
	exit 0
fi

echo "cfgate novo não abriu o gateway em 60 s; voltando o anterior" >&2
tail -n +"$((before + 1))" "$log" 2>/dev/null | tail -5 >&2 || true
if [ -f "$backup/com.collecta.cfgate.plist" ]; then
	cp -p "$backup/com.collecta.cfgate.plist" "$plist"
fi
if [ -f "$backup/cfgate" ]; then
	cp -p "$backup/cfgate" "$bin"
fi
reload
echo "voltou o plist de $backup; confira: tail -3 $log" >&2
exit 1
