#!/usr/bin/env bash
# Deploy the latest origin/main into the Bramblewatch VM (host-side helper).
set -euo pipefail

instance="${BRAMBLEWATCH_VM:-bramblewatch}"

limactl shell "$instance" -- sudo -u bramble -H bash -lc '
  set -euo pipefail
  cd /srv/bramblewatch/app
  git fetch origin main
  git pull --ff-only origin main
  sudo -n /usr/bin/systemctl restart bramblewatch.service
  echo "Restarted bramblewatch at $(git rev-parse --short HEAD)"
'
