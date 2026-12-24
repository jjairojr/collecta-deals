# Deploying opdeals to Railway (serve-only)

Prod runs **one** service (`collecta-deals`) that only serves — it never scrapes.
Scraping needs the heavy local setup (FlareSolverr for Cloudflare, Chrome for
MyPCards) and shares a Liga IP reputation a stray prod scrape could get banned, so
it stays on your machine. You scrape locally, then push the results onto the prod
volume with the scripts in `scripts/`.

No FlareSolverr service is deployed — prod does no Cloudflare fetching. Card art
still works because `images.json` holds resolved CDN URLs and the bytes come from
`repositorio.sbrauble.com` (a non-Cloudflare host), which prod can fetch directly.

**Data ownership** (the two sides never touch each other's files):

- **Prod-owned** — edited live via the UI: `trades*.json`, `quotes*.json`,
  `accessories.json` (the game-independent accessories ledger).
  Pulled **down** with `scripts/sync-down.sh`.
- **Local-owned** — produced by your scrapes: `snapshot*.json`, `tracking*` dirs
  (day snapshots + each dir's `images.json`). Pushed **up** with `scripts/sync-up.sh`.

---

## One-time setup

```sh
cd /Users/jjairo/Documents/www/opdeals

# 1. CLI + auth
brew install railway
railway login
railway link                       # pick the existing project + service

# 2. Register an SSH key (required for volume file transfer)
railway ssh keys add               # registers ~/.ssh/id_*.pub

# 3. Create the persistent volume mounted at /app/data
railway volume add -m /app/data

# 4. Env vars on the service
railway variable set "TZ=America/Sao_Paulo"
railway variable set "ADMIN_TOKEN=$(openssl rand -hex 24)"   # save this value
```

`PORT` is injected by Railway; the app reads it from the env var (the start
command in `railway.toml` passes no `-addr`, so no shell `$PORT` expansion is
needed). The domain's target port must match the app's listen port (8080 by
default — leave it unless you set a `PORT` var).

Then fill `scripts/deploy.env` (copy from `scripts/deploy.env.example`):

```sh
OPDEALS_URL=https://<your-app>.up.railway.app   # railway domain
ADMIN_TOKEN=<same secret you set above>
RAILWAY_SERVICE=collecta-deals
RAILWAY_VOLUME=                                  # blank = auto-detect /app/data volume
```

## Deploy + seed

```sh
railway up                         # or push to the linked GitHub repo
```

Watch logs for `cache loaded: …` (per game), `scheduler off …`, and
`listening on :8080`. There must be **no** "starting initial scan" line.

Then seed the volume with your current local data (one-time):

```sh
scripts/seed-prod.sh
```

This uploads `snapshot*.json`, the `tracking*` dirs, and your initial
`trades*/quotes*/accessories.json` (minus `*.bak*`/`*.old*`), then reloads. Verify:

```sh
railway volume files -v <volume> list /
```

Hit the domain — the SPA loads, the portfolio is populated and editable.

---

## Ongoing workflow (every time you scrape)

1. Scrape locally as usual (`docker compose up` — runs `-schedule` with
   FlareSolverr, unchanged).
2. **Optional, nicer prices:** `scripts/sync-down.sh` first, so local held-card
   live-pricing reflects the real prod portfolio. (Not required — a pushed
   snapshot already carries the full price index and values any held card.)
3. `scripts/sync-up.sh` — uploads `snapshot*.json` + `tracking*` dirs, then calls
   `POST /api/admin/reload` (guarded by `ADMIN_TOKEN`). That reload swaps the deals
   snapshots **and** the card-image cache in memory — no restart, no session blip.
   Tracking day data is read from disk per request, so it's live immediately.
   - `scripts/sync-up.sh -s` pushes only the (tiny) snapshots and skips the heavy
     tracking re-upload — use it when you just want fresh deals/portfolio prices.

`scripts/sync-down.sh` pulls `trades*.json`, `quotes*.json` and `accessories.json`
back down (backing up the local copies to `data/.sync-bak/` first).

---

## Post-sale over WhatsApp Web (OpenBot)

Post-sale is off until these env vars are set. With `POSTSALE_TRANSPORT=openbot` the server never sends WhatsApp
messages nor calls Claude: it queues offers, approved replies and tracking notices, and the OpenBot agent on the
owner's Mac delivers them through WhatsApp Web via `cmd/atendente-mcp` (setup in `bot/atendente/SETUP.md`).

```sh
railway variable set "POSTSALE_TRANSPORT=openbot"
railway variable set "POSTSALE_AGENT_TOKEN=$(openssl rand -hex 32)"   # also goes in the OpenBot MCP env
railway variable set "NTFY_TOPIC=<owner topic>"                       # drafts, handoffs, "OpenBot parado"
```

- The agent token must be 32+ characters and different from `ADMIN_TOKEN`, otherwise post-sale stays off (see the
  `POSVENDA` log line at boot). It only opens `/api/postsale/agent/*`.
- `POSTSALE_AUTOSEND=true` skips the owner's approval of AI replies. Leave it unset at first.
- Leaving `POSTSALE_TRANSPORT` unset keeps the Cloud API mode (`WHATSAPP_*`, `ANTHROPIC_API_KEY`).

---

## Deploys and the 502 gap (G531)

Every server deploy leaves the API unreachable for about 15 to 22 seconds, and
Railway answers 502 meanwhile. Measured from the logs on 21/12: the old process
gets SIGTERM and exits in 0 to 3 s, the new one is listening about 3 s after
that, and Railway still sends 502 for another 12 to 17 s until it routes to the
new deployment. This cannot be removed from the app side while the service has
a volume:

- **No overlap with a volume.** Railway never runs two deployments mounted on the
  same volume ("there will be a small amount of downtime when re-deploying a
  service that has a volume attached, even if there is a healthcheck endpoint
  configured", docs.railway.com/reference/volumes). `overlapSeconds` /
  `RAILWAY_DEPLOYMENT_OVERLAP_SECONDS` does nothing here.
- **Healthcheck** is `/api/games`. The server only starts listening after every
  store is loaded, so a 200 there already means ready.
- **Draining.** On SIGTERM the server stops accepting connections and waits up to
  `shutdownGrace` (15 s, `cmd/server/httpserver.go`) for requests and background
  work. `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` (service variable, default 0) is the
  SIGTERM-to-SIGKILL window; keep it at 20 or more so Railway never kills a slow
  drain. Changing it is a panel/variable change for the owner.
- **Config cutoff.** Railway stops reading `railway.toml` on 2027-01-01
  (docs.railway.com/infrastructure-as-code). The image's own command is
  serve-only for that reason; `TestDockerCMDMatchesRailway` keeps it equal to
  `startCommand`. Healthcheck, restart policy and `watchPatterns` still need to
  move to the dashboard or to Railway IaC (`railway config migrate`) before then.
- **Fewer 502s seen by users** come from fewer server deploys and from callers
  retrying idempotent GETs on 502/503 (the storefront calls `/api/storefront/*`
  from Vercel).

---

## Transport notes / gotchas

- **`railway volume files` needs a registered SSH key** (`railway ssh keys add`)
  and occasionally flakes with a transient `SSH authentication failed` /
  SFTP timeout — the scripts retry uploads/downloads a few times automatically.
- **Remote paths are relative to the volume root**, which is the `/app/data`
  mount — i.e. `/snapshot.json` on the volume is `/app/data/snapshot.json` in the
  container.
- **Every upload/download needs `--overwrite`.** Without it the CLI aborts as soon
  as the destination exists, i.e. on every sync after the initial seed.
- **Upload targets the volume ROOT (`/`), not `/<name>`.** With `--overwrite` the
  CLI has `cp -r` semantics, so uploading a directory onto an existing one nests it
  (`/tracking/tracking`) — which then shows up as a phantom set in the UI. The
  scripts always pass `/` for this reason. If a phantom appears, remove it with
  `railway volume files delete --volume <vol> /<dir>/<dir>` (agents are blocked
  from deleting, so this one is manual).
- **macOS bash is 3.2** — no `mapfile`/`readarray`. The scripts stick to
  3.2-compatible constructs.
- **Single replica only.** Never scale past 1 — the app owns one `/app/data`
  volume; a second replica would fight over the writes (see `railway.toml`).
- **Missing snapshot → no scan.** In serve-only, a missing `snapshot*.json` is not
  auto-scraped (by design). If a game shows no deals/portfolio prices, its snapshot
  never got seeded — re-run `seed-prod.sh` or `sync-up.sh`.
