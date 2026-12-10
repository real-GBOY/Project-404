#!/usr/bin/env bash
#
# Runs ON the Workspace server as root after a fresh build was shipped into /opt/workspace (see
# scripts/deploy-workspace-local.sh). Installs production dependencies when the lockfile changed, applies database
# migrations as the owner, (re)provisions the restricted RLS login roles, restarts the service and waits for health.
# Never touches /opt/workspace/.env. Idempotent:  sudo bash /opt/workspace/deploy-vps.sh
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVICE=workspace
HEALTH_URL="http://127.0.0.1:3100/api/health"
ENTRY="$APP_DIR/dist/workspace/backend"
cd "$APP_DIR"

STAMP=".deploy-lockfile.sha256"
NEW_SUM="$(sha256sum package-lock.json | awk '{print $1}')"
if [[ -f "$STAMP" && "$(cat "$STAMP")" == "$NEW_SUM" ]] && node -e "require('argon2')" >/dev/null 2>&1; then
  echo "→ dependencies unchanged"
else
  echo "→ npm ci --omit=dev (a few minutes on a micro server)"
  npm ci --omit=dev --no-audit --no-fund --unsafe-perm --foreground-scripts >/dev/null
  npm rebuild --omit=dev argon2 prisma @prisma/engines >/dev/null 2>&1 || true
  echo "$NEW_SUM" > "$STAMP"
fi
node -e "require('argon2')" || { echo "✗ argon2 failed to load" >&2; exit 1; }
chown -R auric:auric "$APP_DIR"

# The app connects as auric_workspace_app / _system, which only exist after the migrations (parent roles) and the
# role provisioning. Run both as the auric user with the box .env, before the restart.
echo "→ migrations"
sudo -u auric bash -c "cd '$APP_DIR' && node '$ENTRY/scripts/migrate.js' up"
echo "→ RLS login roles"
sudo -u auric bash -c "cd '$APP_DIR' && set -a && . ./.env && set +a && node '$ENTRY/scripts/provision-workspace-roles.js'"

echo "→ restarting $SERVICE"
systemctl restart "$SERVICE"
for i in $(seq 1 45); do
  if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then echo "✓ $SERVICE healthy"; exit 0; fi
  sleep 2
done
echo "✗ $SERVICE not healthy — recent logs:" >&2
journalctl -u "$SERVICE" --no-pager -n 60 >&2 || true
exit 1
