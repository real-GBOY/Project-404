#!/usr/bin/env bash
#
# Build AURIC Workspace (API + web app) on this PC and ship it to its server.
#
#   SSH_HOST=1.2.3.4 SSH_KEY=~/.ssh/auric-workspace.pem bash scripts/deploy-workspace-local.sh
#   SKIP_BUILD=1 ...   ship the existing builds
#
# The server must have been set up once with workspace/deploy/provision.sh.
set -euo pipefail
SSH_HOST="${SSH_HOST:?set SSH_HOST to the server IP}"
SSH_KEY="${SSH_KEY:?set SSH_KEY to the .pem key file}"
SSH_USER="${SSH_USER:-ubuntu}"
APP_DIR=/opt/workspace
WEB_ROOT=/var/www/workspace

cd "$(dirname "${BASH_SOURCE[0]}")/.."
SSH=(ssh -i "$SSH_KEY" -o StrictHostKeyChecking=accept-new "$SSH_USER@$SSH_HOST")
SCP=(scp -i "$SSH_KEY" -o StrictHostKeyChecking=accept-new)
REV="$(git rev-parse --short HEAD)"
[[ -n "$(git status --porcelain -- workspace)" ]] && echo "⚠ workspace/ has uncommitted changes — deploying them anyway" >&2

if [[ -z "${SKIP_BUILD:-}" ]]; then
  echo "→ building API ($REV)"
  ( cd workspace/backend && npm run -s build )
  echo "→ building web app"
  ( cd workspace/web && MSYS_NO_PATHCONV=1 MSYS2_ENV_CONV_EXCL="VITE_API_URL" VITE_API_URL=/api npx vite build --mode production >/dev/null )
  # The dev test-accounts card must never ship.
  if grep -rqE "VITE_DEV_ACCOUNTS|@auric\.local|demo-client\.test" workspace/web/dist; then
    echo "✗ dev test accounts found in the web build — aborting" >&2; exit 1
  fi
  grep -rq "Program Files" workspace/web/dist && { echo "✗ API path was rewritten by Git Bash — aborting" >&2; exit 1; }
fi
[[ -f workspace/backend/dist/workspace/backend/main.js && -f workspace/web/dist/index.html ]] || { echo "✗ build missing" >&2; exit 1; }

echo "→ shipping to $SSH_HOST"
tar -czf - -C workspace/backend/dist . | "${SSH[@]}" "cat > /tmp/ws-api.tgz"
tar -czf - -C workspace/web/dist . | "${SSH[@]}" "cat > /tmp/ws-web.tgz"
"${SCP[@]}" -q package.json package-lock.json workspace/deploy/deploy-vps.sh "$SSH_USER@$SSH_HOST:/tmp/"

echo "→ releasing"
"${SSH[@]}" "set -e
  sudo mkdir -p '$APP_DIR/dist' '$WEB_ROOT'
  sudo find '$APP_DIR/dist' -mindepth 1 -delete
  sudo tar --no-same-owner -xzf /tmp/ws-api.tgz -C '$APP_DIR/dist'
  sudo cp /tmp/package.json /tmp/package-lock.json /tmp/deploy-vps.sh '$APP_DIR/'
  sudo find '$WEB_ROOT' -mindepth 1 -delete
  sudo tar --no-same-owner -xzf /tmp/ws-web.tgz -C '$WEB_ROOT'
  rm -f /tmp/ws-api.tgz /tmp/ws-web.tgz /tmp/package.json /tmp/package-lock.json /tmp/deploy-vps.sh
  sudo bash '$APP_DIR/deploy-vps.sh'
"
echo "✓ AURIC Workspace $REV deployed"
