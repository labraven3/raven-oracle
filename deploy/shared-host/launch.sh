#!/usr/bin/env bash
# Installed root-owned; execute only as the unprivileged staging account.
set -euo pipefail
umask 077
[[ "$(id -un)" == raven-staging ]] || { echo "Dedicated staging account required"; exit 1; }
dir=/opt/raven-staging/control
release="$dir/approved-release.env"
secrets="$dir/staging.env"
uid="$(id -u)"
for f in "$release" "$secrets" "$dir/compose.yml"; do
  [[ -f "$f" && ! -L "$f" && "$(stat -c %u "$f")" == 0 && ! -w "$f" ]] || { echo "Missing or writable administrator configuration"; exit 1; }
done
[[ "$(wc -l < "$release")" == 2 ]]
grep -qxE 'APP_IMAGE=ghcr\.io/labraven3/raven-oracle-staging@sha256:[a-f0-9]{64}' "$release"
grep -qxE 'DB_IMAGE=docker\.io/library/postgres@sha256:[a-f0-9]{64}' "$release"
[[ "$(wc -l < "$secrets")" == 3 ]]
grep -qx 'STAGING_ORIGIN=https://staging.ravenoracle.xyz' "$secrets"
grep -qxE 'STAGING_DB_PASSWORD=[a-f0-9]{48}' "$secrets"
grep -qxE 'JWT_SECRET=[a-f0-9]{96}' "$secrets"
export HOME=/opt/raven-staging/home
export PATH=/opt/raven-staging/runtime/bin:/usr/bin:/bin
export XDG_RUNTIME_DIR="/run/user/$uid"
export DOCKER_HOST="unix://$XDG_RUNTIME_DIR/docker.sock"
unset DOCKER_CONTEXT COMPOSE_FILE COMPOSE_PROJECT_NAME APP_IMAGE DB_IMAGE STAGING_ORIGIN STAGING_DB_PASSWORD JWT_SECRET
dc(){ env -i HOME="$HOME" PATH="$PATH" XDG_RUNTIME_DIR="$XDG_RUNTIME_DIR" DOCKER_HOST="$DOCKER_HOST" docker compose --env-file "$release" --env-file "$secrets" -f "$dir/compose.yml" "$@"; }
case "${1:-}" in
  pull)
    [[ "$(df -Pm / | awk 'NR==2 {print $4}')" -ge 10240 ]] || { echo "Insufficient free disk"; exit 1; }
    dc pull
    ;;
  up)
    [[ "$(df -Pm / | awk 'NR==2 {print $4}')" -ge 6144 ]] || { echo "Insufficient free disk"; exit 1; }
    [[ "$(awk '/MemAvailable:/ {print $2}' /proc/meminfo)" -ge 850000 ]] || { echo "Insufficient host memory"; exit 1; }
    [[ -z "$(dc ps -q --status running)" ]] || { echo "Existing live staging must be stopped and backed up before updating"; exit 1; }
    trap 'dc stop >/dev/null 2>&1 || true' ERR
    dc up -d --no-build --pull never --wait --wait-timeout 600
    ;;
  maintenance)
    dc stop web api migrate
    dc up -d --no-build --pull never --wait --wait-timeout 180 db
    ;;
  status) dc ps ;;
  stop) dc stop ;;
  admin)
    [[ $# == 2 ]] || exit 2
    # Bootstrap is a maintenance operation: never compete with the running API/web.
    [[ -z "$(dc ps -q --status running api web)" ]] || { echo "Stop staging web and API before admin bootstrap."; exit 1; }
    [[ -n "$(dc ps -q --status running db)" ]] || { echo "Start the staging database only first."; exit 1; }
    [[ "$(awk '/MemAvailable:/ {print $2}' /proc/meminfo)" -ge 850000 ]] || { echo "Insufficient host memory for bootstrap"; exit 1; }
    dc run --rm -T --no-deps --pull never admin "$2"
    ;;
  backup)
    dc exec -T db pg_dump -U raven_staging -d raven_collab_staging -Fc
    ;;
  *) echo "Commands: pull, up, maintenance, status, stop, admin EMAIL, backup"; exit 2 ;;
esac
