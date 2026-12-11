#!/usr/bin/env bash
#
# One-time setup of a fresh Ubuntu 24.04+ server (AWS EC2 Free Tier, t3.micro / t4g.micro) for AURIC Workspace:
# Node 24, PostgreSQL, nginx, Let's Encrypt, a 2 GB swap file, the `workspace` systemd service and the nginx site.
# Idempotent: safe to run again. Never prints secrets.
#
#   sudo DOMAIN=workspace.auric404.me bash provision.sh
#   sudo DOMAIN=1-2-3-4.sslip.io bash provision.sh      # before the real domain points here
#
# Secrets are generated on the box into /opt/workspace/.env (mode 600, owner auric). R2 and SMTP values are left
# as placeholders for the owner to fill in by hand:  sudo nano /opt/workspace/.env  then  sudo systemctl restart workspace
set -euo pipefail

DOMAIN="${DOMAIN:?set DOMAIN, e.g. DOMAIN=workspace.auric404.me}"
APP_DIR=/opt/workspace
WEB_ROOT=/var/www/workspace
PORT=3100
DB=auric_workspace
DB_OWNER=workspace_owner

[[ $EUID -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "→ swap (the Free Tier box has 1 GB RAM)"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "→ packages"
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg xz-utils build-essential python3 nginx postgresql postgresql-contrib certbot python3-certbot-nginx openssl >/dev/null
# Node 24 from the official nodejs.org build (works on any Ubuntu release, x64 or arm64).
if ! command -v node >/dev/null || [[ "$(node -v)" != v24* ]]; then
  case "$(uname -m)" in x86_64) NARCH=x64 ;; aarch64) NARCH=arm64 ;; *) echo "unsupported CPU" >&2; exit 1 ;; esac
  NVER="$(curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt | grep -oE 'node-v24\.[0-9]+\.[0-9]+-linux-'"$NARCH"'\.tar\.xz' | head -1)"
  curl -fsSL "https://nodejs.org/dist/latest-v24.x/$NVER" -o /tmp/node.tar.xz
  curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt | grep " $NVER\$" | sed "s# $NVER# /tmp/node.tar.xz#" | sha256sum -c - >/dev/null
  tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1 && rm -f /tmp/node.tar.xz
  ln -sf /usr/local/bin/node /usr/bin/node; ln -sf /usr/local/bin/npm /usr/bin/npm; ln -sf /usr/local/bin/npx /usr/bin/npx
fi
echo "  node $(node -v), $(psql --version)"

echo "→ user and folders"
id auric >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin auric
mkdir -p "$APP_DIR/dist" "$APP_DIR/storage" "$WEB_ROOT"
chown -R auric:auric "$APP_DIR"

rand() { openssl rand -base64 36 | tr -d '/+=\n' | cut -c1-40; }

echo "→ database"
if [[ ! -f "$APP_DIR/.env" ]]; then
  OWNER_PW="$(rand)"; APP_PW="$(rand)"; SYS_PW="$(rand)"; JWT="$(openssl rand -hex 48)"; ADMIN_PW="$(rand)"
  sudo -u postgres psql -qtAc "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='$DB_OWNER') THEN CREATE ROLE $DB_OWNER LOGIN SUPERUSER; END IF; END \$\$;"
  sudo -u postgres psql -qtAc "ALTER ROLE $DB_OWNER WITH LOGIN SUPERUSER PASSWORD '$OWNER_PW';"
  sudo -u postgres psql -qtAc "SELECT 1 FROM pg_database WHERE datname='$DB'" | grep -q 1 || sudo -u postgres createdb -O "$DB_OWNER" "$DB"
  umask 077
  cat > "$APP_DIR/.env" <<EOF
NODE_ENV=production
AURIC_PORT=$PORT
AURIC_LOG_LEVEL=info
AURIC_APP_NAME="AURIC Workspace"
AURIC_APP_URL=https://$DOMAIN
AURIC_DEFAULT_LOCALE=en
AURIC_SUPPORTED_LOCALES=en,ar

# Database (local only, 127.0.0.1): owner (superuser) runs migrations; the app runs as the restricted RLS roles below.
AURIC_DATABASE_URL=postgres://$DB_OWNER:$OWNER_PW@127.0.0.1:5432/$DB
AURIC_WORKSPACE_APP_DB_PASSWORD=$APP_PW
AURIC_WORKSPACE_SYSTEM_DB_PASSWORD=$SYS_PW
AURIC_APP_DATABASE_URL=postgres://auric_workspace_app:$APP_PW@127.0.0.1:5432/$DB
AURIC_SYSTEM_DATABASE_URL=postgres://auric_workspace_system:$SYS_PW@127.0.0.1:5432/$DB

AURIC_JWT_SECRET=$JWT
AURIC_ACCESS_TOKEN_TTL=900
AURIC_REFRESH_TOKEN_TTL=2592000

# First admin account, created on first start. Read the password with:
#   sudo grep BOOTSTRAP_ADMIN_PASSWORD /opt/workspace/.env
AURIC_BOOTSTRAP_ADMIN_EMAIL=admin@auric404.me
AURIC_BOOTSTRAP_ADMIN_PASSWORD=$ADMIN_PW

# Files. Starts on this server's disk; to use Cloudflare R2, fill in the four R2 values below,
# change the driver to r2, and restart (R2 API token with Object Read & Write on the bucket).
AURIC_FILE_STORAGE_DRIVER=local
AURIC_FILE_STORAGE_PATH=$APP_DIR/storage
AURIC_R2_ACCOUNT_ID=
AURIC_R2_ACCESS_KEY_ID=
AURIC_R2_SECRET_ACCESS_KEY=
AURIC_R2_BUCKET=
AURIC_R2_KEY_PREFIX=workspace
AURIC_FILE_MAX_UPLOAD_BYTES=26214400
AURIC_FILE_PRESIGN_TTL_SECONDS=900

# Email — optional; leave empty until SMTP is ready (e.g. Zoho: smtps://user:password@smtp.zoho.com:465)
AURIC_SMTP_URL=
AURIC_MAIL_FROM="AURIC Workspace <hello@auric404.me>"

AURIC_OUTBOX_POLL_INTERVAL_MS=2000
AURIC_OUTBOX_MAX_ATTEMPTS=8
AURIC_OUTBOX_BATCH_SIZE=50
EOF
  chown auric:auric "$APP_DIR/.env"; chmod 600 "$APP_DIR/.env"
  echo "  generated $APP_DIR/.env (secrets stay on this box)"
else
  echo "  $APP_DIR/.env exists — left as is"
fi

echo "→ systemd service"
cat > /etc/systemd/system/workspace.service <<EOF
[Unit]
Description=AURIC Workspace API
After=network.target postgresql.service
Requires=postgresql.service

[Service]
User=auric
WorkingDirectory=$APP_DIR
ExecStart=/usr/bin/node dist/workspace/backend/main.js
Restart=always
RestartSec=3
Environment=NODE_OPTIONS=--max-old-space-size=512
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable workspace >/dev/null 2>&1

echo "→ nginx"
cat > /etc/nginx/sites-available/workspace <<EOF
server {
  listen 80;
  server_name $DOMAIN;
  root $WEB_ROOT;
  index index.html;
  client_max_body_size 30m;

  location /api/ {
    proxy_pass http://127.0.0.1:$PORT;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_read_timeout 120s;
  }
  location /socket.io/ {
    proxy_pass http://127.0.0.1:$PORT;
    proxy_http_version 1.1;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host \$host;
  }
  location /assets/ { expires 1y; add_header Cache-Control "public, immutable"; try_files \$uri =404; }
  location / { try_files \$uri /index.html; add_header Cache-Control "no-cache"; }
}
EOF
# The PWA manifest must be served as application/manifest+json (nginx's mime.types lacks it).
echo "types { application/manifest+json webmanifest; }" > /etc/nginx/conf.d/webmanifest.conf
ln -sf /etc/nginx/sites-available/workspace /etc/nginx/sites-enabled/workspace
rm -f /etc/nginx/sites-enabled/default
nginx -t -q && systemctl reload nginx

echo "→ HTTPS"
if certbot certificates 2>/dev/null | grep -q "Domains: $DOMAIN"; then
  echo "  certificate already present"
else
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect -q \
    && echo "  certificate issued for $DOMAIN" \
    || echo "  ⚠ certbot failed — is $DOMAIN pointing at this server? Re-run later."
fi

echo "✓ server ready. Next: ship the app from your PC with  bash scripts/deploy-workspace-local.sh"
