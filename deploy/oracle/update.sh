#!/usr/bin/env bash
# Pull, migrate, build and restart. Run with sudo after every push you want live.
set -euo pipefail
cd /opt/tradesage/app
sudo -u tradesage git pull --ff-only
sudo -u tradesage bash -c 'set -a; . /opt/tradesage/.env; set +a; npm ci --no-audit --no-fund && npm run db:migrate && npm run build'
systemctl restart tradesage
systemctl start tradesage-sweep.timer
echo "Deployed $(git rev-parse --short HEAD)."
