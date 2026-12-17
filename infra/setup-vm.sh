#!/usr/bin/env bash
# One-time bootstrap of the Bramblewatch Lima VM from the host checkout.
# Run from the host after the repo has been pushed to main.
set -euo pipefail

instance="${BRAMBLEWATCH_VM:-bramblewatch}"
root="$(cd "$(dirname "$0")/.." && pwd)"
vm() { limactl shell "$instance" -- "$@"; }

if ! limactl list --format '{{.Name}}' 2>/dev/null | grep -qx "$instance"; then
  limactl create --name "$instance" --tty=false "$root/infra/lima.yaml"
fi
limactl start --tty=false "$instance"

vm sudo install -d -o bramble -g bramble -m 700 /srv/bramblewatch/config /srv/bramblewatch/data /srv/bramblewatch/certs /srv/bramblewatch/logs
vm sudo install -o bramble -g bramble -m 600 /dev/null /srv/bramblewatch/data/deploy.lock

# Runtime config and certificate material (never committed; copied once).
if [ -f "$root/.env" ]; then
  limactl copy "$root/.env" "$instance:/tmp/bramblewatch.env"
  vm sudo install -o bramble -g bramble -m 600 /tmp/bramblewatch.env /srv/bramblewatch/config/.env
  vm rm -f /tmp/bramblewatch.env
fi

# Separate random password for the OpenCode web UI; keep it across reruns.
vm sudo -u bramble -H bash -c '
  set -euo pipefail
  umask 077
  if [ ! -s /srv/bramblewatch/config/opencode.env ]; then
    password="$(openssl rand -base64 24 | tr "+/" "-_" | tr -d "=\n")"
    printf "OPENCODE_PASSWORD=%s\n" "$password" > /srv/bramblewatch/config/opencode.env
  fi
  chmod 600 /srv/bramblewatch/config/opencode.env
'

if [ -d "$root/.certs" ]; then
  limactl copy -r "$root/.certs" "$instance:/tmp/bramblewatch-certs"
  vm sudo bash -c '
    set -euo pipefail
    cp -a /tmp/bramblewatch-certs/. /srv/bramblewatch/certs/
    chown -R bramble:bramble /srv/bramblewatch/certs
    chmod 700 /srv/bramblewatch/certs
    rm -rf /tmp/bramblewatch-certs
  '
fi

# Copy game state only on first setup; never overwrite the live VM's state on a rerun.
if [ -f "$root/.bramblewatch-state.json" ] && ! vm sudo test -f /srv/bramblewatch/data/state.json; then
  limactl copy "$root/.bramblewatch-state.json" "$instance:/tmp/bramblewatch-state.json"
  vm sudo install -o bramble -g bramble -m 600 /tmp/bramblewatch-state.json /srv/bramblewatch/data/state.json
  vm rm -f /tmp/bramblewatch-state.json
fi

# Default model for the OpenCode web UI.
vm sudo -u bramble -H bash -c '
  set -euo pipefail
  mkdir -p /home/bramble/.config/opencode
  cat > /home/bramble/.config/opencode/opencode.json <<EOF
{
  "\$schema": "https://opencode.ai/config.json",
  "model": "deepseek/deepseek-flash"
}
EOF
'

# Import the host OpenCode provider credentials into the VM (stdin only).
if command -v opencode >/dev/null 2>&1; then
  opencode --standalone auth export deepseek | vm sudo -u bramble -H env HOME=/home/bramble bash -c '
    set -euo pipefail
    cd /home/bramble
    umask 077
    opencode auth import --standalone >/dev/null
  '
fi

# Only the systemd opencode.service (127.0.0.1:4096) should run; keep the
# interactive background service disabled so pairing/CLI calls use it.
vm sudo -u bramble -H env HOME=/home/bramble bash -c '
  cd /home/bramble
  opencode service set disabled true >/dev/null 2>&1 || true
  opencode service stop >/dev/null 2>&1 || true
'

vm sudo systemctl daemon-reload
vm sudo systemctl restart opencode.service opencode-proxy.service
vm sudo systemctl enable --now bramblewatch.service opencode-proxy-reload.path bramblewatch-sync.timer
echo
echo "Deploy key (add to GitHub repo Settings -> Deploy keys, allow write access):"
vm sudo cat /home/bramble/.ssh/id_ed25519.pub
