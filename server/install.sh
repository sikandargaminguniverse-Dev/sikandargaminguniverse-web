#!/usr/bin/env bash
# ============================================================================
#  SGU Voice — one-shot installer for a fresh Ubuntu VM (Oracle free tier).
#
#  Usage:
#    sudo bash install.sh voice.example.com you@example.com
#
#  What it does:
#    1. installs Docker (+ compose plugin) and certbot
#    2. gets a real TLS certificate for voice / turn / tokens
#    3. generates a LiveKit API key + secret and an admin key
#    4. fills in livekit.yaml, Caddyfile, docker-compose.yml and .env
#    5. starts the stack and prints exactly what to paste into the website
#
#  Safe to re-run — it will reuse an existing certificate.
# ============================================================================
set -euo pipefail

VOICE_HOST="${1:-}"
EMAIL="${2:-}"
SITE_ORIGIN="${SITE_ORIGIN:-https://sikandar.in,https://www.sikandar.in,https://sikandargaminguniverse-web.universesikandargaming.workers.dev,http://localhost:8000}"

say() { printf '\n\033[1;36m▶ %s\033[0m\n' "$1"; }
ok()  { printf '\033[1;32m  ✓ %s\033[0m\n' "$1"; }
bad() { printf '\033[1;31m  ✗ %s\033[0m\n' "$1" >&2; }

[ "$(id -u)" = 0 ] || { bad "Run with sudo: sudo bash install.sh <hostname> <email>"; exit 1; }

if [ -z "$VOICE_HOST" ]; then
  read -r -p "Hostname for voice (e.g. voice.example.com): " VOICE_HOST
fi
if [ -z "$EMAIL" ]; then
  read -r -p "Email for TLS certificate warnings: " EMAIL
fi
[ -n "$VOICE_HOST" ] && [ -n "$EMAIL" ] || { bad "Hostname and email are both required."; exit 1; }

# turn.<rest> and tokens.<rest> — works for real domains and for ip-based
# hostnames like voice.1.2.3.4.nip.io
DOMAIN_TAIL="${VOICE_HOST#*.}"
TURN_HOST="turn.${DOMAIN_TAIL}"
TOKENS_HOST="tokens.${DOMAIN_TAIL}"
REPO_DIR="/opt/sgu-voice/site"

say "1/6 Installing Docker and certbot"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq docker.io docker-compose-plugin certbot curl openssl jq >/dev/null
systemctl enable --now docker >/dev/null 2>&1 || true
ok "docker + certbot ready"

say "2/6 Fetching the site repo (for the server files)"
mkdir -p /opt/sgu-voice
if [ -d "$REPO_DIR/.git" ]; then
  git -C "$REPO_DIR" pull --quiet
elif [ -d /opt/sgu-voice/server ]; then
  REPO_DIR=/opt/sgu-voice
else
  git clone --depth 1 https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web.git "$REPO_DIR" >/dev/null 2>&1
fi
cd "$REPO_DIR/server"
ok "server files in $(pwd)"

say "Checking DNS before we ask for a certificate"
PUBLIC_IP="$(curl -fsS --max-time 6 https://api.ipify.org 2>/dev/null || true)"
[ -n "$PUBLIC_IP" ] && ok "this VM's public IP is ${PUBLIC_IP}"
DNS_OK=1
for host in "$VOICE_HOST" "$TURN_HOST" "$TOKENS_HOST"; do
  resolved="$(getent hosts "$host" 2>/dev/null | awk '{print $1}' | head -n1 || true)"
  if [ -z "$resolved" ]; then
    bad "$host does not resolve yet — add its A record and wait a minute"
    DNS_OK=0
  elif [ -n "$PUBLIC_IP" ] && [ "$resolved" != "$PUBLIC_IP" ]; then
    bad "$host points to $resolved, but this VM is $PUBLIC_IP"
    DNS_OK=0
  else
    ok "$host → $resolved"
  fi
done
if [ "$DNS_OK" = 0 ]; then
  printf '\n'
  bad "DNS is not ready. Fix the A records, then run this script again."
  bad "Using Cloudflare? Set these three records to DNS-only (grey cloud) —"
  bad "the orange proxy only handles HTTP/HTTPS and will break WebRTC + TURN."
  if [ -t 0 ]; then
    read -r -p "Continue anyway? [y/N] " reply
    case "$reply" in [yY]*) ;; *) exit 1;; esac
  else
    exit 1
  fi
fi

say "3/6 Getting a TLS certificate"
# Stop anything that might be holding port 80 (fresh VMs are usually clean).
systemctl stop apache2 2>/dev/null || true
systemctl stop nginx 2>/dev/null || true
if [ -f "/etc/letsencrypt/live/${VOICE_HOST}/fullchain.pem" ]; then
  ok "certificate already present, reusing it"
else
  certbot certonly --standalone --non-interactive --agree-tos \
    --email "$EMAIL" \
    -d "$VOICE_HOST" -d "$TURN_HOST" -d "$TOKENS_HOST"
  ok "certificate issued"
fi
CERT_DIR="/etc/letsencrypt/live/${VOICE_HOST}"

# Auto-renewal: nightly check, restart containers when certbot renews.
cat >/etc/cron.d/sgu-voice-renew <<CRON
0 4 * * * root certbot renew --quiet --deploy-hook "cd ${REPO_DIR}/server && docker compose restart caddy livekit"
CRON
ok "renewal cron installed"

say "4/6 Writing configuration"
API_KEY="API$(openssl rand -hex 5 | tr 'a-f' 'A-F')"
API_SECRET="$(openssl rand -hex 16)"
ADMIN_KEY="$(openssl rand -hex 12)"

sed -i "s/turn\.REPLACE_ME\.com/${TURN_HOST}/" livekit.yaml
sed -i "s/REPLACE_KEY: REPLACE_SECRET/${API_KEY}: ${API_SECRET}/" livekit.yaml
sed -i "s/voice\.REPLACE_ME\.com/${VOICE_HOST}/; s/tokens\.REPLACE_ME\.com/${TOKENS_HOST}/" Caddyfile
sed -i "s|REPLACE_ME\.com|${VOICE_HOST#*.}|g" docker-compose.yml

cat >.env <<ENV
LIVEKIT_API_KEY=${API_KEY}
LIVEKIT_API_SECRET=${API_SECRET}
LIVEKIT_URL=wss://${VOICE_HOST}
VOICE_ADMIN_KEY=${ADMIN_KEY}
VOICE_ALLOWED_ORIGINS=${SITE_ORIGIN},http://localhost:8000
VOICE_PORT=8787
VOICE_TOKEN_TTL=3600
ENV
chmod 600 .env
ok "keys generated"

say "5/6 Starting the stack"
docker compose up -d
sleep 6
docker compose ps

say "6/6 Checking the token server"
for attempt in 1 2 3 4 5; do
  if curl -fsS "https://${TOKENS_HOST}/api/health" >/tmp/sgu-health.json 2>/dev/null; then
    ok "token server is live"
    cat /tmp/sgu-health.json; echo
    break
  fi
  sleep 4
  [ "$attempt" = 5 ] && bad "health check failed — run: docker compose logs --tail 50"
done

cat <<SUMMARY

\033[1;32m================ DONE ================\033[0m

Hostnames
  voice   ${VOICE_HOST}      (media)
  turn    ${TURN_HOST}       (relay for strict networks)
  tokens  ${TOKENS_HOST}     (room passwords)

Paste this into content/voice.json on the website:

  {
    "serverUrl": "https://${TOKENS_HOST}",
    "livekitUrl": "wss://${VOICE_HOST}"
  }

Admin key (change the OG Corner key from voice-admin.html):
  ${ADMIN_KEY}

Room key right now:  sikandar_gaming_universe
Change it:           node set-password.mjs og-corner NEWKEY
                     (in ${REPO_DIR}/server)

Useful commands
  cd ${REPO_DIR}/server
  docker compose logs -f livekit     # live media logs
  docker compose restart livekit     # after editing livekit.yaml
  docker compose down                # stop everything

If nobody can hear each other, the usual cause is closed UDP ports
(3478 udp, 50000-60000 udp, 5349 tcp, 7881 tcp, 80/443 tcp).
\033[1;32m======================================\033[0m
SUMMARY
