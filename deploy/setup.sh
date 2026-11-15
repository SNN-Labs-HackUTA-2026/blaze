#!/usr/bin/env bash
# One-time server setup for Ubuntu 24.04. Run as root AFTER the repo is cloned to /opt/blaze:
#   sudo bash /opt/blaze/deploy/setup.sh
# It installs the tools, builds the app, and registers the services. It does not start them
# and it does not touch your secrets: create /opt/blaze/.env first. (The voice agent stays on your laptop.)
set -euo pipefail
cd /opt/blaze

apt-get update -y
apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https ufw git build-essential

# Caddy (reverse proxy + automatic HTTPS)
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

# Service user and app ownership
id blaze >/dev/null 2>&1 || useradd --system --create-home --shell /bin/bash blaze
chown -R blaze:blaze /opt/blaze

# Python env (uv), as the service user
sudo -u blaze bash -c 'command -v ~/.local/bin/uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh'
sudo -u blaze bash -c 'cd /opt/blaze && ~/.local/bin/uv sync'

# Services and web server
cp deploy/blaze-api.service /etc/systemd/system/
cp deploy/Caddyfile /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable blaze-api
systemctl reload caddy || systemctl restart caddy

# Firewall: SSH + web only (the API itself listens on 127.0.0.1 only)
ufw allow OpenSSH && ufw allow 80,443/tcp && ufw --force enable

echo "Setup done. Start the site with: sudo systemctl start blaze-api"
