#!/bin/bash
# Abre o coletor (com.collecta.coletor) por baixo do /bin/bash, como o sync-up.
# Motivo: o macOS pede permissão para ler a pasta Documentos (onde fica data/)
# em nome do programa que o launchd abre. O /bin/bash já tem essa permissão
# (o sync-up das 8h30 lê data/tracking sem pedir nada). O opdeals-server é
# recompilado a cada instalação e, aberto direto, fica parado no pedido de
# acesso, sem log e sem porta, até alguém clicar na tela.
# Por isso o bash fica vivo como pai (sem exec) e só repassa o sinal de parada.
set -u
bin=/Users/Shared/collecta-bot/coletor/opdeals-server
"$bin" "$@" &
pid=$!
trap 'kill -TERM "$pid" 2>/dev/null' TERM INT HUP
wait "$pid"
rc=$?
# wait volta antes da hora quando chega um sinal: espera o coletor sair de fato.
while kill -0 "$pid" 2>/dev/null; do
    wait "$pid"
    rc=$?
done
exit "$rc"
