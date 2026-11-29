#!/usr/bin/env bash
# Ubuntu 24.04 LTS — Birçil Finans deploy betiği.
# Sunucuda ÇALIŞTIRILIR (cd /opt/bircil && bash deploy/deploy_ubuntu.sh)
#
# Varsayılanlar (değiştirmek için env ile ez): 
#   APP_DIR=/opt/bircil
#   REPO_URL=https://github.com/kirazhub/bircil.git
#   APP_USER=bircil
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/bircil}"
REPO_URL="${REPO_URL:-https://github.com/kirazhub/bircil.git}"
APP_USER="${APP_USER:-bircil}"
DB_NAME="${DB_NAME:-bircil}"
DB_USER="${DB_USER:-bircil}"
DB_BAK="${DB_BAK:-backup.sql.gz}"

echo "==> Paketler kuruluyor (Node 20, PostgreSQL, nginx, git)"
sudo apt-get update -y
sudo apt-get install -y curl git nginx postgresql postgresql-contrib ca-certificates
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

echo "==> Uygulama kullanıcısı"
sudo id -u "$APP_USER" &>/dev/null || sudo useradd -m -s /bin/bash "$APP_USER"

echo "==> Kod çekiliyor"
sudo mkdir -p "$APP_DIR"
sudo chown "$APP_USER":"$APP_USER" "$APP_DIR"
if [ -d "$APP_DIR/.git" ]; then
  cd "$APP_DIR" && sudo -u "$APP_USER" git pull
else
  sudo -u "$APP_USER" git clone "$REPO_URL" /tmp/bircil-clone
  sudo -u "$APP_USER" sh -c "cp -rf /tmp/bircil-clone/. $APP_DIR/"
  rm -rf /tmp/bircil-clone
fi

echo "==> .env ayarlanıyor"
if [ ! -f "$APP_DIR/server/.env" ]; then
  # Rastgele güçlü JWT secret
  JWT=$(openssl rand -hex 32)
  sudo -u "$APP_USER" bash -c "cat > \"$APP_DIR/server/.env\" <<ENVEOF
NODE_ENV=production
PORT=4000
DATABASE_URL=postgres://${DB_USER}@localhost:5432/${DB_NAME}
JWT_SECRET=${JWT}
JWT_EXPIRES_IN=12h
ADMIN_EMAIL=bircil@lollo.si
ADMIN_PASSWORD=$(openssl rand -base64 12 | tr -d '/+=' | head -c 14)
ADMIN_NAME=Sahip
UPLOAD_DIR=./uploads
CORS_ORIGINS=https://lollo.si
ENVEOF
"
  echo "!! ADMIN_PASSWORD bilgilerini /opt/bircil/server/.env den öğren"
fi

echo "==> Veritabanı"
sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname='${DB_USER}'" | grep -q 1 || \
  sudo -u postgres psql -c "CREATE ROLE ${DB_USER} LOGIN PASSWORD '${DB_USER}';"
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" | grep -q 1 || \
  sudo -u postgres createdb -O "${DB_USER}" "${DB_NAME}"

echo "==> Migration + Seed"
cd "$APP_DIR/server"
sudo -u "$APP_USER" npm ci
sudo -u "$APP_USER" npm run migrate
# Seed sadece yönetici yoksa oluşturur
sudo -u "$APP_USER" npm run seed || true

echo "==> Build (ön yüz)"
cd "$APP_DIR/web"
sudo -u "$APP_USER" npm ci
sudo -u "$APP_USER" npm run build

echo "==> systemd servisi (api)"
sudo bash -c "cat > /etc/systemd/system/bircil-api.service <<EOF
[Unit]
Description=Bircil API
After=network.target
[Service]
Type=simple
User=${APP_USER}
WorkingDirectory=${APP_DIR}/server
ExecStart=/usr/bin/node src/index.js
Restart=always
Environment=NODE_ENV=production
[Install]
WantedBy=multi-user.target
EOF"
sudo systemctl daemon-reload
sudo systemctl enable --now bircil-api

echo "==> nginx"
sudo bash -c "cat > /etc/nginx/sites-available/bircil <<EOF
server {
  listen 80;
  server_name lollo.si www.lollo.si;
  client_max_body_size 30M;
  # API
  location /api/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }
  # Ön yüz (PWA)
  location / {
    root ${APP_DIR}/web/dist;
    try_files \$uri /index.html;
  }
}
EOF"
sudo ln -sf /etc/nginx/sites-available/bircil /etc/nginx/sites-enabled/bircil
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx

echo "==> Yedek cron (günlük pg_dump)"
sudo bash -c "cat > /etc/cron.d/bircil-backup <<EOF
0 3 * * * ${APP_USER} pg_dump ${DB_NAME} | gzip > ${APP_DIR}/${DB_BAK}
EOF"
chmod 644 /etc/cron.d/bircil-backup

echo ""
echo "================================"
echo " KURULUM TAMAM."
echo " Şimdi HTTPS için (opsiyonel başlatma):"
echo "   sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx -d lollo.si"
echo " API servisi: sudo systemctl status bircil-api"
echo "================================"