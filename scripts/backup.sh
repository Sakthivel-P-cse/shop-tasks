#!/usr/bin/env sh
# Usage: scripts/backup.sh [folder]   (run daily from cron)
set -eu
dir=${1:-backups}
mkdir -p "$dir"
file="$dir/shoptasks-$(date +%Y%m%d-%H%M%S).dump"
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres pg_dump -U shop -Fc shoptasks >"$file"
test -s "$file"
echo "Saved $file"
