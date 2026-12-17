#!/usr/bin/env bash
# Deploy the latest origin/main into the Bramblewatch VM (host-side helper).
set -euo pipefail

instance="${BRAMBLEWATCH_VM:-bramblewatch}"

limactl shell "$instance" -- sudo -u bramble -H bash -lc '
  set -euo pipefail
  cd /srv/bramblewatch/app
  lock=/srv/bramblewatch/data/deploy.lock
  exec 9>"$lock"
  flock 9

  before=$(git rev-parse HEAD)
  git fetch origin main
  git merge --ff-only --quiet origin/main
  after=$(git rev-parse HEAD)
  if [ "$before" = "$after" ]; then
    echo "Already at $(git rev-parse --short HEAD); no restart needed."
  else
    sudo -n /usr/bin/systemctl restart bramblewatch.service
    echo "Restarted bramblewatch at $(git rev-parse --short HEAD)"
  fi
'
