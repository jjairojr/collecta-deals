# Config da Railway em código (G941)

A Railway para de ler o `railway.toml` em 2027-01-01 (hard cutoff):
https://docs.railway.com/infrastructure-as-code

Este `railway.ts` tem a mesma config do `railway.toml`, mais `drainingSeconds: 20` (G531).
O teste `TestRailwayTSMatchesToml` (cmd/server) mantém os dois iguais.

## O que a Railway faz com este arquivo

- **Nada no deploy.** A Railway não lê `.railway/` ao fazer deploy. O arquivo só vale quando alguém roda `railway config apply`.
- **Cutover não é preciso.** O serviço não tem caminho de config salvo, porque o `railway.toml` é achado sozinho na raiz (`railway config migrate status`). A doc diz que o cutover não lista esse caso.

## Para aplicar (só o Jairo)

Rode na raiz do repositório, com a pasta ligada ao projeto (`railway link`):

```
cd .railway && npm ci && cd ..
railway config plan     # só mostra o plano, não grava nada
railway config apply    # mostra o plano de novo e pede confirmação
```

O plano certo (lido em 21/12) tem **0 to add, 2 to change, 0 to destroy**. Ele só muda:

- `build.builder` e `build.watchPatterns`;
- `deploy.drainingSeconds` (null → 20);
- `deploy.healthcheckPath`, `deploy.healthcheckTimeout` e `deploy.startCommand`.

Se o plano mostrar `destroy`, "destructive", o volume ou variáveis, **não confirme**.

## Depois do apply

- Um PR apaga o `railway.toml` e o `TestRailwayTSMatchesToml`. A doc diz para não apagar o toml antes do apply, porque o próximo deploy perderia a config.
- Não declare variáveis aqui. Com `managed: false`, a Railway não lê nem grava variáveis por este arquivo.
