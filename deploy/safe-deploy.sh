#!/usr/bin/env bash
set -euo pipefail

# Zero-downtime safe deployment script for The Accountant (AWS EC2)
# Protects all runtime JSON databases, .env, backend/data/, invoices/, and backend/.venv/
# Usage:
#   ./deploy/safe-deploy.sh --dry-run
#   DEPLOY_HOST=ubuntu@your-server-ip ./deploy/safe-deploy.sh
#   DEPLOY_HOST=ubuntu@your-server-ip ./deploy/safe-deploy.sh --frontend-only   # UI change: no backend install/restart

DRY_RUN=0
FRONTEND_ONLY=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --frontend-only) FRONTEND_ONLY=1 ;;
    *) echo "ERROR: unknown option $arg" >&2; exit 1 ;;
  esac
done

DEPLOY_HOST="${DEPLOY_HOST:-}"
DEPLOY_SSH_KEY="${DEPLOY_SSH_KEY:-}"
DEPLOY_DIR="${DEPLOY_DIR:-/opt/the-accountant}"
SERVICE_NAME="${SERVICE_NAME:-theaccountant.service}"
LIVE_URL="${LIVE_URL:-https://your-domain.example}"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=10)
if [[ -n "$DEPLOY_SSH_KEY" ]]; then
  SSH_OPTS+=(-i "$DEPLOY_SSH_KEY")
fi
RSYNC_RSH="ssh ${SSH_OPTS[*]}"

if [[ "$DRY_RUN" -eq 0 && -z "$DEPLOY_HOST" ]]; then
  echo "ERROR: Set DEPLOY_HOST (e.g. DEPLOY_HOST=ubuntu@<ec2-ip> ./deploy/safe-deploy.sh) or pass --dry-run." >&2
  exit 1
fi

RSYNC_FILTERS=(
  --exclude='.git/'
  --exclude='.codegraph/'
  --exclude='.github/context-mode/'
  --exclude='__pycache__/'
  --exclude='*.log'
  --exclude='.DS_Store'
  --exclude='node_modules/'
  --exclude='backend/node_modules/'
  --exclude='frontend/node_modules/'
  --exclude='backend/.env'
  --exclude='backend/.env.*'
  --include='backend/package.json'
  --include='backend/package-lock.json'
  --include='backend/openapi.json'
  --exclude='backend/*.json'
  --exclude='backend/data/'
  --exclude='backend/.venv/'
  --exclude='invoices/'
  --exclude='backups/'
  --exclude='frontend/dist/'
  --exclude='frontend/dist.prev/'
  --exclude='frontend/dist.next/'
)

echo "[safe-deploy] Step 1/5: Local regression gate (lint + tests + build)..."
npm --prefix frontend run lint
npm --prefix backend run lint
npm --prefix backend test
npm --prefix frontend test
npm --prefix frontend run build

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "[safe-deploy] DRY-RUN mode: verifying rsync filter list against local tree (no SSH changes)..."
  TMP_DRY="$(mktemp -d)"
  trap 'rm -rf "$TMP_DRY"' EXIT
  rsync -av --dry-run "${RSYNC_FILTERS[@]}" ./ "$TMP_DRY/" > "$TMP_DRY/plan.txt"
  if grep -E '(^|/)backend/(users|system_secrets|feedback_reports|accountant_links|settings_|parsed_data|created_invoices_|custom_partners_|payment_status_|ksef_sync_|monthly_closing_|auth_ephemeral|billing_|audit_|team_).*\.json$' "$TMP_DRY/plan.txt" >/dev/null; then
    echo "FATAL: Runtime JSON leaked into rsync plan!" >&2
    exit 1
  fi
  if grep -E '(^|/)backend/\.env(\.|$)|(^|/)backend/\.venv/|(^|/)backend/data/|(^|/)invoices/' "$TMP_DRY/plan.txt" >/dev/null; then
    echo "FATAL: Protected path (.env/.venv/data/invoices) leaked into rsync plan!" >&2
    exit 1
  fi
  if ! grep -E '(^|/)backend/package\.json$' "$TMP_DRY/plan.txt" >/dev/null; then
    echo "FATAL: Tracked backend/package.json was excluded unexpectedly!" >&2
    exit 1
  fi
  echo "[safe-deploy] DRY-RUN PASS: tracked manifests included; runtime JSONs, .env, .venv, data/, invoices/ strictly excluded."
  exit 0
fi

echo "[safe-deploy] Step 2/5: Pre-deploy runtime backup & app.prev snapshot on $DEPLOY_HOST..."
ssh "${SSH_OPTS[@]}" "$DEPLOY_HOST" bash -s -- "$DEPLOY_DIR" <<'REMOTE_SNAP'
set -euo pipefail
DEPLOY_DIR="$1"
cd "$DEPLOY_DIR"
mkdir -p backups/app.prev
shopt -s nullglob
RAW_RUNTIME_ITEMS=(
  backend/users.json backend/system_secrets.json backend/feedback_reports.json
  backend/platform_events.json backend/platform_status.json
  backend/accountant_links.json backend/auth_ephemeral.json
  backend/settings_*.json backend/parsed_data.json backend/parsed_data_*.json
  backend/created_invoices_*.json backend/custom_partners_*.json
  backend/payment_status_*.json backend/ksef_sync_*.json
  backend/monthly_closing_*.json backend/billing_*.json
  backend/audit_*.json backend/team_*.json backend/demo_stats.json backend/page_stats.json
  backend/data invoices
)
RUNTIME_ITEMS=()
for item in "${RAW_RUNTIME_ITEMS[@]}"; do
  [ -e "$item" ] && RUNTIME_ITEMS+=("$item")
done
if [ ${#RUNTIME_ITEMS[@]} -gt 0 ]; then
  tar -czf "backups/pre-deploy-$(date +%Y%m%d-%H%M%S).tar.gz" "${RUNTIME_ITEMS[@]}"
  ls -1t backups/pre-deploy-*.tar.gz 2>/dev/null | tail -n +11 | xargs -r rm -f
fi
rsync -a --delete \
  --exclude='node_modules/' --exclude='backend/node_modules/' --exclude='frontend/node_modules/' \
  --exclude='backend/.venv/' --exclude='backend/.env' --exclude='backend/.env.*' \
  --include='backend/package.json' --include='backend/package-lock.json' --include='backend/openapi.json' \
  --exclude='backend/*.json' --exclude='backend/data/' --exclude='invoices/' \
  --exclude='backups/' --exclude='frontend/dist/' --exclude='frontend/dist.prev/' --exclude='frontend/dist.next/' \
  "$DEPLOY_DIR/" "$DEPLOY_DIR/backups/app.prev/"
REMOTE_SNAP

echo "[safe-deploy] Step 3/5: Syncing code & atomic frontend dist.next swap..."
if [[ "$FRONTEND_ONLY" -eq 1 ]]; then
  rsync -avz --delete -e "$RSYNC_RSH" --exclude='node_modules/' --exclude='dist/' --exclude='dist.prev/' --exclude='dist.next/' --exclude='.DS_Store' \
    ./frontend/ "$DEPLOY_HOST:$DEPLOY_DIR/frontend/"
else
  rsync -avz --delete -e "$RSYNC_RSH" "${RSYNC_FILTERS[@]}" ./ "$DEPLOY_HOST:$DEPLOY_DIR/"
fi
ssh "${SSH_OPTS[@]}" "$DEPLOY_HOST" "rm -rf '$DEPLOY_DIR/frontend/dist.next' && mkdir -p '$DEPLOY_DIR/frontend/dist.next'"
rsync -avz --delete -e "$RSYNC_RSH" ./frontend/dist/ "$DEPLOY_HOST:$DEPLOY_DIR/frontend/dist.next/"

echo "[safe-deploy] Step 4/5: Installing prod deps, swapping dist, restarting $SERVICE_NAME..."
ssh "${SSH_OPTS[@]}" "$DEPLOY_HOST" bash -s -- "$DEPLOY_DIR" "$SERVICE_NAME" "$FRONTEND_ONLY" <<'REMOTE_RESTART'
set -euo pipefail
DEPLOY_DIR="$1"
SERVICE_NAME="$2"
FRONTEND_ONLY="$3"
cd "$DEPLOY_DIR"
[ "$FRONTEND_ONLY" = 1 ] || npm --prefix backend ci --omit=dev
rm -rf frontend/dist.prev
if [ -d frontend/dist ]; then mv frontend/dist frontend/dist.prev; fi
mv frontend/dist.next frontend/dist
if [ "$FRONTEND_ONLY" != 1 ]; then
  sudo systemctl restart "$SERVICE_NAME"
  sleep 2
  sudo systemctl is-active --quiet "$SERVICE_NAME"
fi
REMOTE_RESTART

echo "[safe-deploy] Step 5/5: Running live smoke checks against $LIVE_URL..."
if ./deploy/smoke-check.sh "$LIVE_URL"; then
  echo "[safe-deploy] DEPLOY SUCCEEDED cleanly."
  exit 0
fi

echo "[safe-deploy] Smoke check FAILED — executing automatic rollback from backups/app.prev & dist.prev!" >&2
ssh "${SSH_OPTS[@]}" "$DEPLOY_HOST" bash -s -- "$DEPLOY_DIR" "$SERVICE_NAME" "$FRONTEND_ONLY" <<'REMOTE_ROLLBACK'
set -euo pipefail
DEPLOY_DIR="$1"
SERVICE_NAME="$2"
FRONTEND_ONLY="$3"
rsync -a --delete \
  --exclude='node_modules/' --exclude='backend/node_modules/' --exclude='frontend/node_modules/' \
  --exclude='backend/.venv/' --exclude='backend/.env' --exclude='backend/.env.*' \
  --include='backend/package.json' --include='backend/package-lock.json' --include='backend/openapi.json' \
  --exclude='backend/*.json' --exclude='backend/data/' --exclude='invoices/' \
  --exclude='backups/' --exclude='frontend/dist/' --exclude='frontend/dist.prev/' --exclude='frontend/dist.next/' \
  "$DEPLOY_DIR/backups/app.prev/" "$DEPLOY_DIR/"
if [ -d "$DEPLOY_DIR/frontend/dist.prev" ]; then
  rm -rf "$DEPLOY_DIR/frontend/dist"
  mv "$DEPLOY_DIR/frontend/dist.prev" "$DEPLOY_DIR/frontend/dist"
fi
if [ "$FRONTEND_ONLY" != 1 ]; then
  npm --prefix "$DEPLOY_DIR/backend" ci --omit=dev
  sudo systemctl restart "$SERVICE_NAME"
fi
REMOTE_ROLLBACK
exit 1
