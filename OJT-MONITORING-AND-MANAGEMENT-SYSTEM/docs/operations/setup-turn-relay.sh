#!/usr/bin/env bash
# Sets up the coturn relay for Video Calls (ADR 0014) on a fresh Ubuntu/Debian VPS. Run it ON THE VPS, as root.
# Usage:  sudo bash setup-turn-relay.sh turn.example.com you@example.com [existing-secret]
#   $1 DNS name that already points at this server (A record), $2 email for Let's Encrypt, $3 optional shared secret.
# Not verified on a real server in the build session; read the output and run the test at the end.
# Needs port 80 free and open for the certificate. Re-running is safe: the old turnserver.conf is saved first.
set -euo pipefail

DOMAIN="${1:?usage: setup-turn-relay.sh <dns-name> <email> [secret]}"
EMAIL="${2:?usage: setup-turn-relay.sh <dns-name> <email> [secret]}"
SECRET="${3:-$(openssl rand -hex 32)}"
[ "$(id -u)" -eq 0 ] || { echo "Run as root (sudo)."; exit 1; }

echo "== Checking DNS for $DOMAIN"
PUBLIC_IP="$(curl -fsS https://api.ipify.org)"
DNS_IP="$(getent hosts "$DOMAIN" | awk '{print $1; exit}')"
if [ "$DNS_IP" != "$PUBLIC_IP" ]; then
  echo "DNS for $DOMAIN is '$DNS_IP' but this server's public IP is '$PUBLIC_IP'. Fix the A record, wait, and re-run."; exit 1
fi

echo "== Installing coturn and certbot"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq coturn certbot

echo "== Getting a certificate (needs port 80)"
certbot certonly --standalone -d "$DOMAIN" -m "$EMAIL" --agree-tos --non-interactive

# coturn runs as the 'turnserver' user and cannot read /etc/letsencrypt, so copy the certificate on every renewal.
mkdir -p /etc/coturn/certs
cat > /etc/letsencrypt/renewal-hooks/deploy/coturn.sh <<HOOK
#!/bin/sh
cp /etc/letsencrypt/live/$DOMAIN/fullchain.pem /etc/coturn/certs/fullchain.pem
cp /etc/letsencrypt/live/$DOMAIN/privkey.pem /etc/coturn/certs/privkey.pem
chown turnserver:turnserver /etc/coturn/certs/*.pem
chmod 640 /etc/coturn/certs/*.pem
systemctl restart coturn
HOOK
chmod +x /etc/letsencrypt/renewal-hooks/deploy/coturn.sh
RENEWED_LINEAGE=x /etc/letsencrypt/renewal-hooks/deploy/coturn.sh || true

echo "== Writing /etc/turnserver.conf"
[ -f /etc/turnserver.conf ] && cp /etc/turnserver.conf "/etc/turnserver.conf.bak.$(date +%s)"
# Cloud servers often sit behind NAT: the relay must advertise the public address.
LOCAL_IPS="$(hostname -I)"
EXTERNAL=""
case " $LOCAL_IPS " in *" $PUBLIC_IP "*) ;; *) EXTERNAL="external-ip=$PUBLIC_IP/$(echo "$LOCAL_IPS" | awk '{print $1}')";; esac
cat > /etc/turnserver.conf <<CONF
listening-port=3478
tls-listening-port=5349
fingerprint
use-auth-secret
static-auth-secret=$SECRET
realm=$DOMAIN
cert=/etc/coturn/certs/fullchain.pem
pkey=/etc/coturn/certs/privkey.pem
min-port=49152
max-port=49252
no-cli
# The relay must never reach into private networks.
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
$EXTERNAL
CONF
chmod 640 /etc/turnserver.conf && chown root:turnserver /etc/turnserver.conf

# Older packages ship coturn disabled until this line is set.
[ -f /etc/default/coturn ] && sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn

echo "== Opening ports (only if ufw is active)"
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 3478/udp; ufw allow 3478/tcp; ufw allow 5349/tcp; ufw allow 49152:49252/udp; ufw allow 80/tcp
fi

systemctl enable coturn >/dev/null
systemctl restart coturn
sleep 2
systemctl is-active --quiet coturn && echo "coturn is running" || { echo "coturn FAILED to start:"; journalctl -u coturn -n 30 --no-pager; exit 1; }

# A throwaway credential made the same way the app makes them, valid for 1 hour, for the Trickle ICE test.
TEST_USER="$(( $(date +%s) + 3600 )):relay-test"
TEST_CRED="$(printf %s "$TEST_USER" | openssl dgst -sha1 -hmac "$SECRET" -binary | base64)"

cat <<DONE

==================== DONE ====================
IMPORTANT: your cloud provider's own firewall (security group) must also allow:
  UDP+TCP 3478, TCP 5349, UDP 49152-49252, TCP 80 (certificate renewals).

Put these in Vercel (Preview first, then Production):
  VIDEO_CALL_TURN_URLS   = turn:$DOMAIN:3478?transport=udp,turns:$DOMAIN:5349
  VIDEO_CALL_TURN_SECRET = $SECRET        (mark Sensitive; save it now, it is not stored anywhere else)
  VIDEO_CALL_STUN_URLS   = stun:$DOMAIN:3478   (optional)

Test the relay from any computer: open
  https://webrtc.github.io/samples/src/content/peerconnection/trickle-ice/
Add server:  turn:$DOMAIN:3478
  Username:  $TEST_USER
  Credential: $TEST_CRED
Click "Gather candidates". You must see at least one candidate of type "relay". No relay line = the relay is not working.
==============================================
DONE
