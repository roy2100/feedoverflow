#!/usr/bin/env bash
set -euo pipefail

# Check Docker Hub for a newer official diygod/rsshub:latest digest.
# When a new digest is available, pull it, verify the entrypoint, update
# scripts/rsshub/{Dockerfile,compose.yml} and scripts/README.md, recreate the
# local OrbStack container, and verify health — rolling back automatically if
# the new container fails to become healthy.
#
# Usage:
#   scripts/rsshub/update.sh              # check and upgrade if newer
#   scripts/rsshub/update.sh --check-only # check only; exit 0 (up-to-date or update available)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
DOCKERFILE="$SCRIPT_DIR/Dockerfile"
COMPOSE_FILE="$SCRIPT_DIR/compose.yml"
README_FILE="$REPO_ROOT/scripts/README.md"
HEALTH_URL="http://127.0.0.1:1200/"
HUB_TAG_URL="https://hub.docker.com/v2/repositories/diygod/rsshub/tags/latest"
KEEP_IMAGES="${KEEP_IMAGES:-3}"

CHECK_ONLY=0
if [[ "${1:-}" == "--check-only" || "${1:-}" == "--dry-run" ]]; then
  CHECK_ONLY=1
elif [[ -n "${1:-}" ]]; then
  echo "Usage: $0 [--check-only]" >&2
  exit 2
fi

log() {
  printf '%s [rsshub-update] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"
}

health_check() {
  local i
  for i in $(seq 1 30); do
    if curl -sf --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then
      local state
      state="$(docker inspect rsshub --format '{{.State.Status}}:{{.State.OOMKilled}}' 2>/dev/null || true)"
      if [[ "$state" == "running:false" ]]; then
        return 0
      fi
    fi
    sleep 1
  done
  return 1
}

if ! docker info >/dev/null 2>&1; then
  log "ERROR: Docker/OrbStack daemon is not reachable" >&2
  exit 1
fi

current_digest="$(sed -n 's/^FROM diygod\/rsshub@\(sha256:[0-9a-f]\{64\}\).*/\1/p' "$DOCKERFILE")"
if [[ -z "$current_digest" ]]; then
  log "ERROR: Could not parse pinned digest from $DOCKERFILE" >&2
  exit 1
fi

remote_digest="$(curl -fsSL --max-time 15 "$HUB_TAG_URL" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("digest",""))')"
if [[ ! "$remote_digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
  log "ERROR: Failed to fetch valid latest digest from Docker Hub (got: ${remote_digest:-empty})" >&2
  exit 1
fi

if [[ "$remote_digest" == "$current_digest" ]]; then
  log "Up to date ($current_digest)"
  exit 0
fi

log "New RSSHub digest available: $current_digest -> $remote_digest"
if [[ "$CHECK_ONLY" -eq 1 ]]; then
  log "Check-only mode: skipping pull and container recreate"
  exit 0
fi

log "Pulling diygod/rsshub:latest..."
docker pull --quiet diygod/rsshub:latest >/dev/null

pulled_meta="$(docker inspect diygod/rsshub:latest --format '{{index .RepoDigests 0}}|{{index .Config.Labels "org.opencontainers.image.revision"}}|{{index .Config.Labels "org.opencontainers.image.created"}}')"
IFS='|' read -r repo_digest full_rev created_ts <<< "$pulled_meta"
pulled_digest="${repo_digest#*@}"

if [[ ! "$pulled_digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
  log "ERROR: Unexpected RepoDigest after pull: $repo_digest" >&2
  exit 1
fi

if [[ "$pulled_digest" == "$current_digest" ]]; then
  log "Pulled digest matches pinned digest ($current_digest); nothing to do"
  exit 0
fi

short_rev="${full_rev:0:12}"
if [[ -z "$short_rev" ]]; then
  short_rev="${pulled_digest:7:12}"
fi
release_date="${created_ts%%T*}"
if [[ ! "$release_date" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]; then
  release_date="$(date '+%Y-%m-%d')"
fi
new_tag="${release_date}-${short_rev:0:8}"

# Guard against upstream entrypoint changes before touching local config.
if ! docker run --rm --entrypoint sh diygod/rsshub:latest -c 'test -f /app/dist/index.mjs' >/dev/null 2>&1; then
  log "ERROR: Pulled image is missing /app/dist/index.mjs; aborting upgrade" >&2
  exit 1
fi

backup_dir="$(mktemp -d)"
cleanup() { rm -rf "$backup_dir"; }
trap cleanup EXIT
cp "$DOCKERFILE" "$backup_dir/Dockerfile"
cp "$COMPOSE_FILE" "$backup_dir/compose.yml"
cp "$README_FILE" "$backup_dir/README.md"

rollback() {
  log "Rolling back to previous RSSHub configuration..."
  cp "$backup_dir/Dockerfile" "$DOCKERFILE"
  cp "$backup_dir/compose.yml" "$COMPOSE_FILE"
  cp "$backup_dir/README.md" "$README_FILE"
  docker compose -f "$COMPOSE_FILE" up -d --build >/dev/null 2>&1 || true
}

python3 - "$DOCKERFILE" "$COMPOSE_FILE" "$README_FILE" "$release_date" "$short_rev" "$pulled_digest" "$new_tag" <<'PY'
import re, sys
from pathlib import Path

dockerfile, compose, readme, rel_date, short_rev, digest, new_tag = sys.argv[1:]

Path(dockerfile).write_text(
    f"# Official release {rel_date} (commit {short_rev}). Unpatched.\n"
    f"FROM diygod/rsshub@{digest}\n",
    encoding="utf-8",
)

compose_path = Path(compose)
compose_text = compose_path.read_text(encoding="utf-8")
updated_compose, n = re.subn(
    r"^(\s*image:\s*feedoverflow-rsshub:)\S+",
    rf"\g<1>{new_tag}",
    compose_text,
    count=1,
    flags=re.MULTILINE,
)
assert n == 1, "Failed to update image tag in compose.yml"
compose_path.write_text(updated_compose, encoding="utf-8")

readme_path = Path(readme)
readme_text = readme_path.read_text(encoding="utf-8")
updated_readme, n = re.subn(
    r"`rsshub/Dockerfile` pins official release `[^`]+`(?:\s*\(commit `[^`]+`\))? by digest",
    f"`rsshub/Dockerfile` pins official release `{rel_date}` (commit `{short_rev}`) by digest",
    readme_text,
    count=1,
)
if n == 1:
    readme_path.write_text(updated_readme, encoding="utf-8")
PY

log "Rebuilding and recreating rsshub container (tag: $new_tag)..."
if ! docker compose -f "$COMPOSE_FILE" up -d --build; then
  log "ERROR: docker compose up failed" >&2
  rollback
  exit 1
fi

if ! health_check; then
  log "ERROR: rsshub failed health check at $HEALTH_URL" >&2
  rollback
  exit 1
fi

mem_stat="$(docker stats --no-stream --format '{{.MemUsage}} ({{.MemPerc}})' rsshub 2>/dev/null || echo 'unknown')"
log "Upgrade succeeded: feedoverflow-rsshub:$new_tag ($pulled_digest), mem=$mem_stat"

# Prune older local feedoverflow-rsshub images beyond KEEP_IMAGES (keep recent for rollback).
old_images="$(docker images feedoverflow-rsshub --format '{{.Repository}}:{{.Tag}}' | grep -v '<none>' | tail -n +"$((KEEP_IMAGES + 1))" || true)"
if [[ -n "$old_images" ]]; then
  while IFS= read -r img; do
    [[ -n "$img" ]] && docker rmi "$img" >/dev/null 2>&1 || true
  done <<< "$old_images"
fi
