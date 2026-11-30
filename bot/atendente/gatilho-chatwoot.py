#!/usr/bin/env python3
"""Acorda o Atendente quando uma conversa do Chatwoot espera. NÃO INSTALADO.

Pergunta ao servidor da loja quantas conversas esperam e, se houver, chama a rotina
do Atendente pelo gatilho local do OpenBot (só neste Mac). Não há endereço público que
acorde o agente. Só lê quantidade e hora: nenhum telefone, nome ou texto.

Se falhar, a rodada normal do Atendente olha as conversas do mesmo jeito.

uso: gatilho-chatwoot.py ARQUIVO.env            (roda de verdade)
     gatilho-chatwoot.py ARQUIVO.env --teste    (só mostra o que faria)

ARQUIVO.env: LIGADO=1, POSTSALE_AGENT_TOKEN, ATENDENTE_ROTINA, ESTADO e LOG.
Sem LIGADO=1 não faz nada.
"""
import json
import os
import sys
import time
import urllib.request
from datetime import datetime

PAINEL = "https://collecta-deals-production.up.railway.app"
AUTOMACAO = os.path.expanduser("~/Library/Application Support/OpenBot/automation")
ATENDENTE = "agent-d9a81719-259c-4cb0-b60b-c1bdec9ef8df"
INTERVALO = 3 * 60  # o OpenBot aceita 30 chamadas por hora
REPETE = 15 * 60  # a mesma espera não acorda de novo antes disso
HORAS = range(8, 22)


def ler_env(caminho):
    env = {}
    with open(caminho) as f:
        for linha in f:
            if "=" in linha and not linha.lstrip().startswith("#"):
                chave, valor = linha.split("=", 1)
                env[chave.strip()] = valor.strip().strip('"')
    return env


def decidir(resposta, estado, agora, hora):
    """Devolve se acorda, e por quê."""
    if hora not in HORAS:
        return False, "fora do horário"
    if not resposta.get("recebendo") or resposta.get("canal") not in ("teste", "chatwoot"):
        return False, "canal desligado"
    if resposta.get("esperando", 0) < 1:
        return False, "nada esperando"
    passou = agora - estado.get("quando", 0)
    if passou < INTERVALO:
        return False, "acordado há pouco"
    if resposta.get("desde") == estado.get("desde") and passou < REPETE:
        return False, "mesma espera"
    return True, "conversa esperando"


def perguntar(token):
    req = urllib.request.Request(PAINEL + "/api/postsale/agent/chatwoot",
                                 headers={"Authorization": "Bearer " + token, "User-Agent": "collecta-gatilho"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def acordar(rotina, quantas):
    url = open(os.path.join(AUTOMACAO, "url")).read().strip()
    headers = {"Content-Type": "application/json"}
    for linha in open(os.path.join(AUTOMACAO, "headers")):
        if ":" in linha:
            k, v = linha.split(":", 1)
            headers[k.strip()] = v.strip()
    corpo = json.dumps({"payload": f"Chatwoot: {quantas} conversa(s) esperando"}).encode()
    req = urllib.request.Request(f"{url}/v1/agents/{ATENDENTE}/routines/{rotina}/run", data=corpo, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.status


def main(argv):
    env = ler_env(argv[1])
    if env.get("LIGADO") != "1":
        return
    estado = {}
    if os.path.exists(env["ESTADO"]):
        estado = json.load(open(env["ESTADO"]))
    agora = datetime.now()
    try:
        resposta = perguntar(env["POSTSALE_AGENT_TOKEN"])
        sim, motivo = decidir(resposta, estado, time.time(), agora.hour)
        if "--teste" in argv:
            print("acordaria" if sim else "não acordaria", "-", motivo)
            return
        if not sim:
            return
        status = acordar(env["ATENDENTE_ROTINA"], resposta["esperando"])
        json.dump({"quando": time.time(), "desde": resposta.get("desde")}, open(env["ESTADO"], "w"))
        nota = f"acordou ({status})"
    except Exception as e:  # noqa: BLE001
        # Só o tipo: o texto do erro pode trazer endereço.
        nota = f"falhou: {type(e).__name__}"
    with open(env["LOG"], "a") as f:
        f.write(f"{agora.strftime('%Y-%m-%d %H:%M')} {nota}\n")


if __name__ == "__main__":
    main(sys.argv)
