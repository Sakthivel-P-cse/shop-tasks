#!/usr/bin/env sh
# Usage: scripts/restore.sh backups/file.dump   (REPLACES the current data)
set -eu
test -s "$1"
printf 'This replaces all current data with %s. Type yes to continue: ' "$1"
read -r answer
[ "$answer" = yes ] || exit 1
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres pg_restore -U shop -d shoptasks --clean --if-exists <"$1"
echo "Restored"
