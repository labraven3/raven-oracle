#!/usr/bin/env bash
# Local disposable planning preview; does not touch existing DBs or production.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "${1:-}" != "--disposable-local" ]]; then
  echo "Usage: bash scripts/collab-local-preview.sh --disposable-local"
  echo "Use a fresh checkout. Creates a disposable local PostgreSQL container."
  exit 2
fi
for cmd in docker node npm curl openssl; do command -v "$cmd" >/dev/null || { echo "Missing: $cmd"; exit 1; }; done
docker info >/dev/null 2>&1 || { echo "Start Docker Desktop first."; exit 1; }
if [[ "$(node -p 'Number(process.versions.node.split(".")[0])')" -lt 24 ]]; then echo "Node 24+ required for this preview."; exit 1; fi
# dotenv has override behavior in the legacy API; reject any existing env files.
for dir in . apps/api apps/web; do
  while IFS= read -r file; do
    case "$file" in *.example|*.sample|*.template) ;; *) echo "Refusing checkout with environment file: $file. Use a fresh checkout."; exit 1;; esac
  done < <(find "$dir" -maxdepth 1 -type f -name '.env*' -print)
done
for port in 3000 4000 55432; do
  node -e 'const net=require("node:net");const s=net.createServer();s.on("error",()=>process.exit(1));s.listen(Number(process.argv[1]),"127.0.0.1",()=>s.close());' "$port" || { echo "Local port $port is occupied. Refusing to reuse an existing service."; exit 1; }
done
db_pass="$(openssl rand -hex 24)"
jwt="$(openssl rand -hex 48)"
name="raven-collab-preview-$(openssl rand -hex 6)"
logs="$(mktemp -d)"
api_pid=""
web_pid=""
container_started=false
cleanup() {
  if [[ -n "$web_pid" ]]; then kill "$web_pid" 2>/dev/null || true; fi
  if [[ -n "$api_pid" ]]; then kill "$api_pid" 2>/dev/null || true; fi
  if [[ "$container_started" == true ]]; then docker stop "$name" >/dev/null 2>&1 || true; fi
  echo "Disposable database stopped. Local logs: $logs"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
docker run --rm -d --name "$name" -p 127.0.0.1:55432:5432 \
  -e POSTGRES_USER=raven_preview -e POSTGRES_PASSWORD="$db_pass" -e POSTGRES_DB=raven_collab_preview postgres:16 >/dev/null
container_started=true
for attempt in {1..60}; do
  if docker exec "$name" pg_isready -U raven_preview -d raven_collab_preview >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$name" pg_isready -U raven_preview -d raven_collab_preview >/dev/null
# Deliberately clear inherited application secrets/flags and use a dedicated DB.
# No real Discord, witness, RPC or AI provider credentials are supplied.
clean_env=(env -i PATH="$PATH" HOME="$HOME" TMPDIR="${TMPDIR:-/tmp}"
  NODE_ENV=production DATABASE_URL="postgresql://raven_preview:$db_pass@127.0.0.1:55432/raven_collab_preview" JWT_SECRET="$jwt"
  WEB_ORIGIN=http://127.0.0.1:3000 PORT=4000 API_BIND_HOST=127.0.0.1
  COLLAB_PLANNING_ENABLED=true COLLAB_SNAPSHOT_ENABLED=false COLLAB_EVIDENCE_ENABLED=false
  COLLAB_SETTLEMENT_ENABLED=false COLLAB_RECOVERY_ENABLED=false COLLAB_AUTO_APPROVAL_ENABLED=false
  COLLAB_AI_DRAFT_ENABLED=false COLLAB_MINT_OBSERVATION_ENABLED=false)
run_clean() { "${clean_env[@]}" "$@"; }
run_clean_exec() { exec "${clean_env[@]}" "$@"; }
run_clean npm ci --include=dev
run_clean npx prisma migrate deploy
run_clean npm run build
( run_clean_exec node apps/api/dist/server.js ) >"$logs/api.log" 2>&1 &
api_pid=$!
# Start Next directly rather than an npm parent, to retain the server PID.
( run_clean_exec node node_modules/next/dist/bin/next start apps/web --hostname 127.0.0.1 --port 3000 ) >"$logs/web.log" 2>&1 &
web_pid=$!
for attempt in {1..60}; do
  if curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then break; fi
  sleep 2
done
curl -fsS http://127.0.0.1:3000/api/health
echo
echo "Local planning preview: http://127.0.0.1:3000/collabs"
echo "Fresh empty database; actual sign-in and verified accounts are not configured."
echo "No real draw, settlement, AI or mint actions enabled. Ctrl-C stops and discards the preview database."
wait "$web_pid"
