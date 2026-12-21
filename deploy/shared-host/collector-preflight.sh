#!/usr/bin/env bash
# Local administrator, EC2 Instance Connect only. No service or release changes.
# Pin the installed control files and the prior release before collecting proof.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
export LC_ALL=C
gate=identity
trap 'printf "PREFLIGHT FAILED gate=%s line=%s\n" "$gate" "$LINENO" >&2' ERR
check() { if ! "$@"; then printf 'PREFLIGHT FAILED gate=%s\n' "$gate" >&2; exit 1; fi; }
check test "$(id -u)" = 0
check test "$#" = 0
check test "$(id -u raven-staging)" = 1001
root=/opt/raven-staging
control=$root/control
gate=ownership
for f in "$root" "$control" "$control"/{launch.sh,compose.yml,approved-release.env,guard.sha256,staging.env}; do
  check test ! -L "$f"
  check test "$(stat -c %u "$f")" = 0
  mode=$(stat -c %a "$f")
  check test "$((8#$mode & 022))" = 0
done
gate=lock
install -d -m 0700 /run/raven-staging-control
exec 9>/run/raven-staging-control/deploy.lock
check flock -n 9
gate=guard
check systemctl is-active --quiet raven-staging-guard.service
check test "$(nft -s list table inet raven_staging | sha256sum | cut -d' ' -f1)" = "$(cat "$control/guard.sha256")"
check test "$(awk -F: '$1=="raven-staging"{print $2":"$3}' /etc/subuid)" = 165536:65536
check test "$(awk -F: '$1=="raven-staging"{print $2":"$3}' /etc/subgid)" = 165536:65536
gate=control
cd "$control"
sha256sum -c - <<'CHECKSUMS'
999402481bc2a547784482ae4032355ce26ba6f1814cfe0b2045b9ad799adf58  launch.sh
8d94a197e1db502723a39a8598d7e10b9bd14e48b02d82cc26c85433a7ec86bf  compose.yml
CHECKSUMS
app=ghcr.io/labraven3/raven-oracle-staging@sha256:482095be0a31ba688ed7466832256c970080fb653be3a28613c96c1b4e85decf
db=docker.io/library/postgres@sha256:cd0e9518bda5f2ea667ff84d22795d089720c883f288e215d97ce57437e8ef37
gate=previous_manifest
printf 'APP_IMAGE=%s\nDB_IMAGE=%s\n' "$app" "$db" | cmp -s - approved-release.env
printf 'previous=3d7da40caa53e53c270417ab4a9d8513480db075\napp=%s\ndb=%s\n' "$app" "$db"

capacity() {
  gate=capacity
  local free memory
  free=$(df -Pm / | awk 'NR==2{print $4}')
  memory=$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)
  printf 'free_MiB=%s memory_available_kB=%s\n' "$free" "$memory"
  check test "$free" -ge 10240
  check test "$memory" -ge 850000
}
capacity
gate=rootless
runtime=/run/user/1001
check test -S "$runtime/docker.sock"
check test "$(stat -c %u "$runtime/docker.sock")" = 1001
staging() {
  (cd / && runuser -u raven-staging -- env -i HOME="$root/home" USER=raven-staging LOGNAME=raven-staging \
    PATH="$root/runtime/bin:/usr/bin:/bin" XDG_RUNTIME_DIR="$runtime" DBUS_SESSION_BUS_ADDRESS="unix:path=$runtime/bus" \
    systemd-run --user --wait --pipe --collect --quiet --property=RuntimeMaxSec=600 \
    /usr/bin/env -i HOME="$root/home" USER=raven-staging LOGNAME=raven-staging PATH="$root/runtime/bin:/usr/bin:/bin" \
    XDG_RUNTIME_DIR="$runtime" DOCKER_HOST="unix://$runtime/docker.sock" "$@")
}
engine() { staging docker "$@"; }
check test "$(engine info --format '{{.CgroupVersion}}')" = 2
security=$(engine info --format '{{json .SecurityOptions}}')
check grep -q 'name=rootless' <<<"$security"
gate=running_images
for svc in db api web; do
  id=$(engine ps -q --filter label=com.docker.compose.project=raven-shared-staging --filter label=com.docker.compose.service="$svc")
  check grep -qxE '[a-f0-9]{12}' <<<"$id"
  ref=$app
  limit=268435456
  case "$svc" in db) ref=$db; database=$id ;; web) limit=335544320 ;; esac
  expected=$(engine image inspect "$ref" --format '{{.Id}}')
  live=$(engine inspect "$id" --format '{{.Image}} {{.State.Health.Status}} {{.State.OOMKilled}} {{.HostConfig.Memory}}')
  printf '%s %s\n' "$svc" "$live"
  check test "$live" = "$expected healthy false $limit"
  if [[ $svc == api ]]; then
    engine exec "$id" node -e 'const e=process.env;if(e.RAVEN_STAGING_MODE!=="true"||e.NODE_ENV!=="production"||e.WEB_ORIGIN!=="https://staging.ravenoracle.xyz"||Object.keys(e).some(k=>/^COLLAB_.*_ENABLED$/.test(k)&&k!=="COLLAB_PLANNING_ENABLED"&&e[k]==="true"))process.exit(1)'
  fi
done
gate=staging_health
curl -q --noproxy '*' --max-time 12 -fsS http://127.0.0.1:3300/api/health |
  python3 -c 'import json,sys; sys.exit(0 if json.load(sys.stdin).get("success") is True else 1)'
gate=tester_auth
status=$(curl -q --noproxy '*' --resolve staging.ravenoracle.xyz:443:127.0.0.1 --max-time 15 -sS -o /dev/null -w '%{http_code}' https://staging.ravenoracle.xyz/__raven_preview_login)
check test "$status" != 401
check test "$status" -lt 500
printf 'guard=active staging_health=passed tester_login=%s\n' "$status"

gate=backup_directory
if [[ ! -e $root/backups ]]; then install -d -m 0700 "$root/backups"; fi
check test ! -L "$root/backups"
check test "$(stat -c %u "$root/backups")" = 0
check test "$(stat -c %a "$root/backups")" = 700
check test "$(df -Pm "$root/backups" | awk 'NR==2{print $4}')" -ge 10240
# Reject oversized DBs before streaming a bounded custom archive.
gate=database_size
size=$(engine exec "$database" psql -XAt -U raven_staging -d raven_collab_staging -c 'select pg_database_size(current_database())')
check test "$size" -gt 0
check test "$size" -le 536870912
gate=backup
out="$root/backups/pre-release-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -m 0700 "$out"
cp -p approved-release.env compose.yml launch.sh "$out/"
cd "$out"
(ulimit -f 1048576; staging "$control/launch.sh" backup > staging.dump)
gate=archive
check test -s staging.dump
engine exec -i "$database" pg_restore --list < staging.dump > archive.list
check grep -q 'TABLE DATA public _prisma_migrations ' archive.list
engine exec -i "$database" pg_restore --file=/dev/null < staging.dump
sha256sum approved-release.env compose.yml launch.sh staging.dump archive.list > SHA256SUMS
sha256sum --check SHA256SUMS
capacity
printf 'BACKUP VERIFIED path=%s bytes=%s toc_lines=%s\n' "$out" "$(stat -c %s staging.dump)" "$(wc -l <archive.list)"
sha256sum staging.dump
echo 'No image was pulled or promoted. Recheck capacity and guard before promotion.'
