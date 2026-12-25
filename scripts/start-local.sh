#!/usr/bin/env bash
# Local launcher: Postgres + Next.js dev server.
# Safe to re-run: starts Postgres if stopped and re-applies the (idempotent) schema.
set -euo pipefail
cd "$(dirname "$0")/.."

PG_VERSION="${PG_VERSION:-15}"
export DATABASE_URL="${DATABASE_URL:-postgres://dropzone:dropzone@127.0.0.1:5432/dropzone}"
# lib/auth.ts trusts V0_RUNTIME_URL in development; point it at the preview
# hostname so login works through the preview link as well as localhost.
if [[ -n "${FREECODE_PREVIEW_HOST:-}" ]]; then
  export V0_RUNTIME_URL="https://${FREECODE_PREVIEW_HOST}"
  export BETTER_AUTH_URL="${V0_RUNTIME_URL}"
else
  export BETTER_AUTH_URL="${BETTER_AUTH_URL:-http://localhost:3000}"
fi

# A restored VM may not have Postgres or dependencies yet; put them back.
if ! command -v pg_ctlcluster >/dev/null 2>&1; then
  sudo -n DEBIAN_FRONTEND=noninteractive apt-get update -qq
  sudo -n DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql postgresql-contrib
fi
if [[ ! -x node_modules/.bin/next ]]; then
  pnpm install --frozen-lockfile --prefer-offline >/dev/null
fi

if ! sudo -n pg_ctlcluster "$PG_VERSION" main status >/dev/null 2>&1; then
  sudo -n pg_ctlcluster "$PG_VERSION" main start
fi

sudo -n -u postgres psql -qtc "SELECT 1 FROM pg_roles WHERE rolname='dropzone'" | grep -q 1 ||
  sudo -n -u postgres psql -qc "CREATE ROLE dropzone LOGIN PASSWORD 'dropzone'"
sudo -n -u postgres psql -qtc "SELECT 1 FROM pg_database WHERE datname='dropzone'" | grep -q 1 ||
  sudo -n -u postgres psql -qc "CREATE DATABASE dropzone OWNER dropzone"

PGPASSWORD=dropzone psql -h 127.0.0.1 -U dropzone -d dropzone -q -v ON_ERROR_STOP=1 -f drizzle/0000_init.sql

# A real session secret (the default one is dev-only and Next warns about it
# in a production build). Kept outside the project so it is not committed.
if [[ -z "${BETTER_AUTH_SECRET:-}" ]]; then
  secret_file="${HOME}/.config/dropzone/auth-secret"
  mkdir -p "$(dirname "$secret_file")"
  [[ -s "$secret_file" ]] || (umask 077; openssl rand -hex 32 > "$secret_file")
  export BETTER_AUTH_SECRET="$(cat "$secret_file")"
fi

PORT="${PORT:-3000}"
# DROPZONE_SERVE=prod: build and serve the production app (no Next dev-tools
# overlay or hot-reload console errors in the preview panel). Default: dev.
if [[ "${DROPZONE_SERVE:-dev}" == "prod" ]]; then
  echo "Building production bundle…"
  ./node_modules/.bin/next build
  exec ./node_modules/.bin/next start -p "$PORT" -H 0.0.0.0
fi
exec ./node_modules/.bin/next dev -p "$PORT" -H 0.0.0.0
