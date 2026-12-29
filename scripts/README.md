# scripts — ops, deploy & service management

All ops scripts for FeedOverflow. Deploy/service scripts run the Go backend
(`server-go/`) in production as the launchd job `com.feedoverflow.app` →
`~/Deploy/feedoverflow/feedoverflow`, serving `~/Deploy/feedoverflow/server/rss.db` and
`client/dist` behind the tunnel/Caddy front end. Deploy responsibilities are split so a
rollout never touches the service definition and a one-time setup never rebuilds.

## Scripts

| Script | What it does |
|--------|--------------|
| `deploy.sh` | Build client + cgo Go binary on the Mac, sync into `~/Deploy/feedoverflow`, then bootstrap, start, and health-check the installed service. Errors if its plist has not been installed. |
| `install-service.sh` | Write the launchd plist pointing at the deployed binary. It does **not** bootstrap or start the service. Run once before the first `deploy.sh`. |
| `uninstall-service.sh` | Stop + remove the launchd plist. Deployed files under `~/Deploy/feedoverflow` are kept. |
| `service-stats-mac.sh` | Read the backend's NDJSON `resource sample` records into an aligned table (RSS, heap, DB size, CPU%, uptime). |
| `lib.sh` | Shared config vars + launchd helpers (`reload_service`, `kickstart_service`, `health_check`) sourced by the deploy/service scripts. |
| `burst-latency.sh` | Concurrent-burst latency smoke test against a running server (loopback `:4002`). |
| `loc.sh` | Lines-of-code report for the repo. |
| `rsshub/compose.yml` | Local OrbStack RSSHub container (pinned official image on `127.0.0.1:1200`, 320 MiB memory cap, replaces the VPS SSH tunnel). |
| `rsshub/update.sh` | Check Docker Hub for a newer `diygod/rsshub:latest` digest; pull, rebuild, health-check, and auto-rollback on failure (`--check-only` for dry run). |
| `rsshub/install-updater.sh` | Install and load the daily `com.feedoverflow.rsshub-update` launchd job (default 04:00, logs to `~/Deploy/feedoverflow/logs/rsshub-update.log`). |

## Local RSSHub

Build and start from the repository root:

```bash
docker compose -f scripts/rsshub/compose.yml up -d --build
```

Check and apply upstream updates manually, or install the daily 04:00 launchd job:

```bash
scripts/rsshub/update.sh              # or --check-only
scripts/rsshub/install-updater.sh     # installs com.feedoverflow.rsshub-update
```

`rsshub/Dockerfile` pins official release `2026-12-29` (commit `a965ca054f39`) by digest, with no
route patches. The container runs Node directly because upstream `npm start` overwrites
`NODE_OPTIONS` and discards the configured 256 MiB heap cap.

Upstream Xiaoyuzhou links carry no `?utm_source=rss`, and article IDs hash the full link. The
two podcast subscriptions were therefore deleted and re-added under the unpatched image, which
gives them new feed IDs and article IDs; only the five episodes still in the feed had their
playback positions restored. Jiemian's category load-more API may return intermittent 404s
without the removed fallback.

See `docs/plan-rsshub-upgrade-fetch-repair.md` for validation, remaining risks, and rollback.

## Env the Go plist sets

- `PORT=3002`, `LOCAL_API_PORT=4002`
- `RSS_DB=~/Deploy/feedoverflow/server/rss.db` (the production DB — unchanged schema)
- `CLIENT_DIST=~/Deploy/feedoverflow/client/dist`
- `LOG_DIR=~/Deploy/feedoverflow/logs` (NDJSON → `app.log`)
- `RSS_ENV_FILE=~/Deploy/feedoverflow/server/.env` (loads `AUTH_USER`/`AUTH_PASS`)

## Fresh-box bootstrap

The first setup needs both scripts once, in order:

1. `scripts/install-service.sh` — writes the plist without starting the service.
2. `scripts/deploy.sh` — builds the binary + client, then bootstraps and starts the
   service.

Thereafter, roll out new builds with `scripts/deploy.sh` alone.

The binary is cgo (`mattn/go-sqlite3`), so it must be **built on the Mac**
(`CGO_ENABLED=1`, Xcode command-line tools) — no cross-compile.
