#!/usr/bin/env bash
# One-time VPS bootstrap for ApRouter (Ubuntu/Debian).
#
# Installs Docker + Compose plugin and Caddy, opens only ports 22/80/443,
# creates /opt/aprouter/.env with random secrets, installs the production
# compose file, and writes /etc/caddy/Caddyfile for the given domain.
#
# Usage (from a clone of this repo on the VPS):
#   sudo bash scripts/vps-bootstrap.sh <router-domain> [acme-email]
#
# Example:
#   sudo bash scripts/vps-bootstrap.sh router.example.com admin@example.com
#
# Safe to re-run: an existing /opt/aprouter/.env is never overwritten.
set -Eeuo pipefail

DOMAIN="${1:-}"
ACME_EMAIL="${2:-}"

if [[ -z "$DOMAIN" ]]; then
  echo "Usage: sudo bash scripts/vps-bootstrap.sh <router-domain> [acme-email]" >&2
  exit 1
fi
if [[ $EUID -ne 0 ]]; then
  echo "Run as root: sudo bash $0 $*" >&2
  exit 1
fi
if [[ ! "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || [[ "$DOMAIN" != *.* ]]; then
  echo "Invalid domain: $DOMAIN (expected something like router.example.com)" >&2
  exit 1
fi
ACME_EMAIL="${ACME_EMAIL:-admin@$DOMAIN}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_DIR="/opt/aprouter"
ENV_FILE="$APP_DIR/.env"

. /etc/os-release
case "${ID:-}" in
  ubuntu|debian) ;;
  *)
    echo "Unsupported distro: ${ID:-unknown}. This script supports Ubuntu/Debian." >&2
    exit 1
    ;;
esac
ARCH="$(dpkg --print-architecture)"

if [[ ! -f "$REPO_DIR/.env.production.example" || ! -f "$REPO_DIR/Caddyfile" || ! -f "$REPO_DIR/docker-compose.prod.yml" ]]; then
  echo "Run this script from a checkout of the ApRouter repo (missing deployment files in $REPO_DIR)." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive

echo "==> Installing base packages"
apt-get update -y
apt-get install -y ca-certificates curl gnupg openssl

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  echo "==> Installing Docker Engine + Compose plugin"
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/${ID}/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker

if ! command -v caddy >/dev/null 2>&1; then
  echo "==> Installing Caddy"
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

echo "==> Preparing $APP_DIR"
install -d -m 700 "$APP_DIR"
install -m 644 "$REPO_DIR/docker-compose.prod.yml" "$APP_DIR/docker-compose.prod.yml"
install -m 644 "$REPO_DIR/Caddyfile" "$APP_DIR/Caddyfile"

GENERATED_PASSWORD=""
if [[ -f "$ENV_FILE" ]]; then
  echo "    Keeping existing $ENV_FILE"
else
  echo "==> Creating $ENV_FILE with random secrets"
  cp "$REPO_DIR/.env.production.example" "$ENV_FILE"
  JWT_SECRET="$(openssl rand -hex 32)"
  API_KEY_SECRET="$(openssl rand -hex 32)"
  MACHINE_ID_SALT="$(openssl rand -hex 32)"
  GENERATED_PASSWORD="$(openssl rand -base64 18 | tr -d '/+=')"
  sed -i \
    -e "s|^JWT_SECRET=.*|JWT_SECRET=${JWT_SECRET}|" \
    -e "s|^API_KEY_SECRET=.*|API_KEY_SECRET=${API_KEY_SECRET}|" \
    -e "s|^MACHINE_ID_SALT=.*|MACHINE_ID_SALT=${MACHINE_ID_SALT}|" \
    -e "s|^INITIAL_PASSWORD=.*|INITIAL_PASSWORD=${GENERATED_PASSWORD}|" \
    -e "s|^BASE_URL=.*|BASE_URL=https://${DOMAIN}|" \
    -e "s|^NEXT_PUBLIC_BASE_URL=.*|NEXT_PUBLIC_BASE_URL=https://${DOMAIN}|" \
    "$ENV_FILE"
  chmod 600 "$ENV_FILE"
fi

echo "==> Writing /etc/caddy/Caddyfile for $DOMAIN"
install -d -m 755 /etc/caddy
if [[ -f /etc/caddy/Caddyfile ]]; then
  cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.bak.$(date +%Y%m%d%H%M%S)"
fi
sed \
  -e "s|router\.example\.com|${DOMAIN}|g" \
  -e "s|admin@example\.com|${ACME_EMAIL}|g" \
  "$REPO_DIR/Caddyfile" > /etc/caddy/Caddyfile
chmod 644 /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
systemctl enable --now caddy
systemctl reload caddy 2>/dev/null || systemctl restart caddy

if command -v ufw >/dev/null 2>&1; then
  echo "==> Configuring UFW (allow 22/80/443 only)"
  ufw allow 22/tcp >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
else
  echo "==> ufw not found; ensure only 22/80/443 are open in your firewall / VPS panel"
fi

REAL_USER="${SUDO_USER:-}"
if [[ -n "$REAL_USER" && "$REAL_USER" != "root" ]]; then
  echo "==> Adding $REAL_USER to docker group (re-login SSH to apply)"
  usermod -aG docker "$REAL_USER"
fi

echo
echo "=============================================="
echo " ApRouter VPS bootstrap complete"
echo "=============================================="
echo " Domain:         https://$DOMAIN"
echo " App dir:        $APP_DIR"
echo " Env file:       $ENV_FILE (chmod 600)"
echo " Caddy config:   /etc/caddy/Caddyfile"
if [[ -n "$GENERATED_PASSWORD" ]]; then
  echo
  echo " Dashboard password (INITIAL_PASSWORD, shown once — save it now):"
  echo "   $GENERATED_PASSWORD"
fi
echo
echo " Next steps:"
echo "  1. Add GitHub repo secrets: VPS_HOST, VPS_USER, VPS_SSH_KEY (optional VPS_PORT)."
echo "  2. Make the GHCR package public, or run 'docker login ghcr.io' on this VPS with a read:packages PAT."
echo "  3. Merge development -> master (or run the 'Deploy to VPS' workflow) to deploy."
echo "  4. Open the dashboard through an SSH tunnel:"
echo "       ssh -L 20128:127.0.0.1:20128 <user>@<vps-ip>"
echo "     then browse http://localhost:20128, add a provider, and create an API key."
