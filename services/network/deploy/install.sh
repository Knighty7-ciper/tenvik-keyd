#!/usr/bin/env bash
# Install the Tenvik network binaries and systemd units.
#
# Usage: sudo ./install.sh cloud      # cloud VPN host: serve + read-only worker
#        sudo ./install.sh gateway    # ISP site gateway relay
set -euo pipefail

ROLE="${1:-}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$(cd "$HERE/.." && pwd)"
UNITS="$HERE/systemd"
BIN_DIR=/usr/local/bin

if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root: sudo $0 cloud|gateway" >&2
  exit 1
fi
case "$ROLE" in
  cloud|gateway) ;;
  *) echo "Usage: $0 cloud|gateway" >&2; exit 2 ;;
esac
if ! command -v go >/dev/null 2>&1; then
  echo "Go 1.24 is required to build the binaries." >&2
  exit 1
fi

install -d -m 0755 "$BIN_DIR" /etc/systemd/system

if [ "$ROLE" = "cloud" ]; then
  (cd "$SRC" && go build -o "$BIN_DIR/tenvik-networkd" ./cmd/tenvik-networkd)
  install -d -m 0700 /etc/tenvik/networkd /etc/wireguard
  if [ ! -f /etc/tenvik/networkd/networkd.env ]; then
    install -m 0600 "$HERE/networkd.env.example" /etc/tenvik/networkd/networkd.env
  fi
  install -m 0644 "$UNITS/tenvik-networkd.service" /etc/systemd/system/
  install -m 0644 "$UNITS/tenvik-networkd-worker.service" /etc/systemd/system/
  systemctl daemon-reload
  cat <<'EOF'
Installed tenvik-networkd and tenvik-networkd-worker.

1. Edit /etc/tenvik/networkd/networkd.env (keep mode 0600) and place the
   WireGuard private key and router CA certificate as configured there.
2. Start the services: systemctl enable --now tenvik-networkd tenvik-networkd-worker
3. Create an enrollment token, enroll the gateway, then run:
   tenvik-networkd worker -once
EOF
else
  (cd "$SRC" && go build -o "$BIN_DIR/tenvik-site-gateway" ./cmd/tenvik-site-gateway)
  install -d -m 0700 /var/lib/tenvik/site-gateway
  install -m 0644 "$UNITS/tenvik-site-gateway-wg.service" /etc/systemd/system/
  install -m 0644 "$UNITS/tenvik-site-gateway.service" /etc/systemd/system/
  systemctl daemon-reload
  cat <<'EOF'
Installed tenvik-site-gateway.

1. Enroll the gateway with a one-time token file:
   tenvik-site-gateway enroll -control-url <url> -token-file <file> \
     -gateway-name <name> -state-dir /var/lib/tenvik/site-gateway -interface wg0
2. Start WireGuard and the relay now and at every boot:
   systemctl enable --now tenvik-site-gateway-wg tenvik-site-gateway
   The relay requires tenvik-site-gateway-wg, which brings up wg0 from
   /var/lib/tenvik/site-gateway/wg0.conf before the relay starts.
EOF
fi
