#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
config="$PWD/deploy/staging/.env.staging"
action="${1:-}"
if [[ "$action" == init ]]; then
  [[ $# == 2 ]] || { echo "Usage: bash deploy/staging/staging.sh init https://staging.example.org"; exit 2; }
  [[ ! -e "$config" ]] || { echo "Staging config already exists; refusing to overwrite."; exit 1; }
  command -v openssl >/dev/null
  command -v node >/dev/null
  # Validate origin before writing it to an env file.
  node --input-type=module -e 'import {validOrigin} from "./deploy/staging/validate-env.mjs";if(!validOrigin(process.argv[1]))process.exit(1)' "$2"
  (set -o noclobber; cat > "$config" <<EOF
STAGING_ORIGIN=$2
STAGING_DB_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 48)
COLLAB_PLANNING_ENABLED=true
COLLAB_SNAPSHOT_ENABLED=false
COLLAB_EVIDENCE_ENABLED=false
COLLAB_SETTLEMENT_ENABLED=false
COLLAB_RECOVERY_ENABLED=false
COLLAB_AUTO_APPROVAL_ENABLED=false
COLLAB_AI_DRAFT_ENABLED=false
COLLAB_MINT_OBSERVATION_ENABLED=false
EOF
  )
  echo "Created private staging configuration. No infrastructure started."
  exit
fi
[[ -f "$config" && ! -L "$config" ]] || { echo "Run staging init first."; exit 1; }
command -v node >/dev/null
command -v docker >/dev/null
# Use only the dedicated env file; inherited production flags are not accepted.
env -i PATH="$PATH" HOME="$HOME" node --env-file="$config" deploy/staging/validate-env.mjs
dc(){ env -i PATH="$PATH" HOME="$HOME" RAVEN_STAGING_ENV_FILE="$config" docker compose --project-name raven-collab-staging --env-file "$config" -f deploy/staging/compose.yml "$@"; }
case "$action" in
  up) dc up -d --build --wait --wait-timeout 300; echo "Staging web bound to 127.0.0.1:3300. Configure your separate HTTPS reverse proxy before OAuth." ;;
  status) dc ps; curl -fsS http://127.0.0.1:3300/api/health; echo ;;
  stop) dc stop ;;
  preflight) dc exec -T api node deploy/staging/provider-preflight.mjs ;;
  admin)
    [[ $# == 2 ]] || { echo "Usage: bash deploy/staging/staging.sh admin admin@example.org"; exit 2; }
    dc exec -T api node_modules/.bin/tsx deploy/staging/bootstrap-admin.ts "$2"
    ;;
  backup)
    [[ $# == 2 ]] || { echo "Usage: bash deploy/staging/staging.sh backup /private/path/staging.dump"; exit 2; }
    [[ ! -e "$2" ]] || { echo "Backup exists; refusing to overwrite."; exit 1; }
    tmp="$(mktemp "$2.tmp.XXXXXXXX")"
    trap 'rm -f "$tmp"' EXIT
    dc exec -T db pg_dump -U raven_staging -d raven_collab_staging -Fc > "$tmp"
    test -s "$tmp"
    ln "$tmp" "$2"
    echo "Staging backup created at $2"
    ;;
  *) echo "Commands: init, up, status, admin, preflight, backup, stop"; exit 2 ;;
esac
