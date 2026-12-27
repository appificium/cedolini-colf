#!/bin/sh
# Backup giornaliero del database cedolini: dump compresso con rotazione 14 giorni.
# Da schedulare sulla VPS, es. crontab: 30 3 * * * /root/cedolini-colf/scripts/backup.sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p backups
stamp=$(date +%Y%m%d-%H%M%S)
docker compose exec -T db pg_dump -U "${POSTGRES_USER:-cedolini}" "${POSTGRES_DB:-cedolini}" \
  | gzip > "backups/cedolini-$stamp.sql.gz"
find backups -name 'cedolini-*.sql.gz' -mtime +14 -delete
echo "backup ok: backups/cedolini-$stamp.sql.gz"
