#!/usr/bin/env bash
# One-time setup on an Oracle Cloud "Always Free" Ubuntu 24.04 VM (Ampere A1 ARM recommended).
# Usage: sudo REPO_URL=https://github.com/<you>/<repo>.git DOMAIN=trade.example.com bash setup.sh
set -euo pipefail

: "${REPO_URL:?Set REPO_URL to your git clone URL (use a deploy key or token for a private repo)}"
: "${DOMAIN:?Set DOMAIN to the hostname that points at this VM}"
BRANCH="${BRANCH:-main}"

apt-get update
apt-get install -y curl git debian-keyring debian-archive-keyring apt-transport-https ca-certificates gnupg

# Node.js 22 LTS
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

# Caddy (automatic HTTPS)
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update && apt-get install -y caddy
fi

id tradesage >/dev/null 2>&1 || useradd --system --create-home --home-dir /opt/tradesage --shell /usr/sbin/nologin tradesage
mkdir -p /opt/tradesage
if [ ! -d /opt/tradesage/app/.git ]; then
  sudo -u tradesage git clone --branch "$BRANCH" "$REPO_URL" /opt/tradesage/app
fi

if [ ! -f /opt/tradesage/.env ]; then
  grep -v '^AUTH_SECRET=' /opt/tradesage/app/.env.example > /opt/tradesage/.env
  echo "CRON_SECRET=$(openssl rand -hex 32)" >> /opt/tradesage/.env
  echo "AUTH_SECRET=$(openssl rand -hex 32)" >> /opt/tradesage/.env
  chmod 600 /opt/tradesage/.env
  chown tradesage:tradesage /opt/tradesage/.env
  echo ">>> Edit /opt/tradesage/.env (DATABASE_URL, GROQ_API_KEY, NEXT_PUBLIC_SITE_URL=https://$DOMAIN), then run deploy/oracle/update.sh"
fi

install -m 644 /opt/tradesage/app/deploy/oracle/tradesage.service /etc/systemd/system/
install -m 644 /opt/tradesage/app/deploy/oracle/tradesage-sweep.service /etc/systemd/system/
install -m 644 /opt/tradesage/app/deploy/oracle/tradesage-sweep.timer /etc/systemd/system/
sed "s/tradesage.example.com/$DOMAIN/" /opt/tradesage/app/deploy/oracle/Caddyfile > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable tradesage tradesage-sweep.timer
systemctl reload caddy || systemctl restart caddy

# Oracle images ship with iptables rules that block 80/443 even when the VCN security list allows them.
if command -v iptables >/dev/null && ! iptables -C INPUT -p tcp --dport 443 -j ACCEPT 2>/dev/null; then
  iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
  iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
  command -v netfilter-persistent >/dev/null && netfilter-persistent save || true
fi
echo "Setup done. Next: edit /opt/tradesage/.env, then: sudo bash /opt/tradesage/app/deploy/oracle/update.sh"
