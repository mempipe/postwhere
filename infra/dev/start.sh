#!/bin/sh
# Runs Postwhere from source on this machine, laid out as standalone is. Run it
# as `pnpm dev`, which puts varlock on the path.
set -eu
cd "$(dirname "$0")/../.."
umask 077

for tool in docker cargo openssl caddy process-compose nc; do
    command -v "$tool" >/dev/null || { echo "pnpm dev needs $tool. See \"Develop\" in the README." >&2; exit 1; }
done

# varlock would read it too, and its WEB_URL would replace development's.
if [ -e .env ]; then
    echo "pnpm dev does not use the .env in the root, which an earlier Compose setup read. Move it out of this checkout, then try again." >&2
    exit 1
fi
# A second copy shares the first one's containers, and stops them when it exits.
if nc -z localhost 4380 2>/dev/null; then
    echo "Port 4380 is in use. If pnpm dev is already running, stop it first." >&2
    exit 1
fi

pnpm install --frozen-lockfile

# Generated once, per 00015 D2. CREDENTIALS_KEY decrypts stored channel access,
# so a value already there is never replaced.
secret() { grep -qs "^$2=." "$1" || printf '\n%s=%s\n' "$2" "$(openssl rand -hex "$3")" >> "$1"; }
secret .env.local CREDENTIALS_KEY 32
secret .env.local AUTH_DB_PASSWORD 24
secret .env.local API_DB_PASSWORD 24
secret apps/auth/.env.local BETTER_AUTH_SECRET 24

for app in auth api worker web; do
    varlock load --path "apps/$app/" >/dev/null
done

# The data belongs to this checkout, as the key that decrypts it does.
export COMPOSE_PROJECT_NAME="postwhere-dev-$(basename "$PWD" | tr 'A-Z' 'a-z' | tr -c 'a-z0-9\n' '-')"
export COMPOSE_FILE=infra/standalone/compose.yaml:infra/dev/compose.yaml
docker compose up --detach --wait postgres restate rustfs
varlock run --inject vars -- sh -c 'docker compose exec -T postgres psql -q -U postgres -d pipewhere \
    -v auth_password="$AUTH_DB_PASSWORD" -v api_password="$API_DB_PASSWORD"' < infra/postgres/setup.sql

tui=false
[ ! -t 1 ] || tui=true
exec process-compose up --config=infra/process-compose.yaml --config=infra/dev/process-compose.yaml \
    --tui=$tui --no-server --ordered-shutdown --disable-dotenv
