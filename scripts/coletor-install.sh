#!/bin/sh
# Instala o coletor local de preços (com.collecta.coletor) a partir deste checkout.
# Rode num checkout limpo do main: o binário sai deste código.
set -eu

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/.." && pwd)"
dest="/Users/Shared/collecta-bot/coletor"
plist="$HOME/Library/LaunchAgents/com.collecta.coletor.plist"
uid="$(id -u)"

mkdir -p "$dest" "$HOME/Library/Logs/collecta"
(cd "$repo" && CGO_ENABLED=0 go build -o "$dest/opdeals-server.new" ./cmd/server)
mv "$dest/opdeals-server.new" "$dest/opdeals-server"
cp "$here/coletor-run.sh" "$dest/coletor-run.sh"
chmod 755 "$dest" "$dest/opdeals-server" "$dest/coletor-run.sh"

cp "$here/com.collecta.coletor.plist" "$plist"
launchctl bootout "gui/$uid/com.collecta.coletor" 2>/dev/null || true
launchctl bootstrap "gui/$uid" "$plist"

echo "Coletor instalado: $dest/opdeals-server, log em ~/Library/Logs/collecta/coletor.log"
echo "Confira: launchctl list | grep com.collecta.coletor"
