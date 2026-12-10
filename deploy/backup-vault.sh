#!/usr/bin/env bash
set -euo pipefail

# Daily off-host backup script for The Accountant encrypted JSON vaults & invoice files.
# Strictly excludes backend/.env so DATA_ENCRYPTION_KEY is NEVER co-located with backups (AGENTS.md §2).
# Example cron (03:15 UTC daily):
#   15 3 * * * S3_BUCKET=s3://your-eu-north-1-backups/the-accountant /opt/the-accountant/deploy/backup-vault.sh

DEPLOY_DIR="${DEPLOY_DIR:-/opt/the-accountant}"
S3_BUCKET="${S3_BUCKET:-}"
LOCAL_KEEP_DAYS="${LOCAL_KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
BACKUP_DIR="$DEPLOY_DIR/backups/daily"
ARCHIVE="$BACKUP_DIR/vault-$STAMP.tar.gz"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

cd "$DEPLOY_DIR"
shopt -s nullglob
RAW_ITEMS=(
  backend/users.json backend/system_secrets.json backend/feedback_reports.json
  backend/platform_events.json backend/platform_status.json
  backend/accountant_links.json backend/auth_ephemeral.json
  backend/settings_*.json backend/parsed_data.json backend/parsed_data_*.json
  backend/created_invoices_*.json backend/custom_partners_*.json
  backend/payment_status_*.json backend/ksef_sync_*.json
  backend/monthly_closing_*.json backend/billing_*.json
  backend/audit_*.json backend/team_*.json
  backend/data invoices
)
ITEMS=()
for item in "${RAW_ITEMS[@]}"; do
  [ -e "$item" ] && ITEMS+=("$item")
done

if [ ${#ITEMS[@]} -eq 0 ]; then
  echo "[backup-vault] Nothing to archive in $DEPLOY_DIR."
  exit 0
fi

tar -czf "$ARCHIVE" "${ITEMS[@]}"
chmod 600 "$ARCHIVE"
echo "[backup-vault] Created $ARCHIVE ($(du -h "$ARCHIVE" | cut -f1))"

if [[ -n "$S3_BUCKET" ]]; then
  aws s3 cp "$ARCHIVE" "${S3_BUCKET%/}/vault-$STAMP.tar.gz" --region eu-north-1 --sse AES256
  echo "[backup-vault] Uploaded to ${S3_BUCKET%/}/vault-$STAMP.tar.gz (SSE-AES256)"
fi

find "$BACKUP_DIR" -name 'vault-*.tar.gz' -type f -mtime +"$LOCAL_KEEP_DAYS" -delete
