#!/bin/bash
set -euxo pipefail

export DEBIAN_FRONTEND=noninteractive

apt-get update -y
apt-get install -y --no-install-recommends ca-certificates curl git openssh-client sudo caddy

# Node.js 24 (the game has no package dependencies).
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt-get install -y nodejs

# OpenCode 2 CLI, which also serves the web UI.
npm install --global @opencode/cli@2.6.1
ln -sf "$(command -v opencode)" /usr/local/bin/opencode
opencode --version

if ! id bramble >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash bramble
fi
install -d -m 700 -o bramble -g bramble /home/bramble/.ssh

install -d -o bramble -g bramble /srv/bramblewatch/{app,config,data,certs,logs}

if [ ! -d /srv/bramblewatch/app/.git ]; then
  sudo -u bramble git clone --branch main https://github.com/niklas-sparfeld/DoToDeKo.git /srv/bramblewatch/app
fi
sudo -u bramble git -C /srv/bramblewatch/app config user.name "Bramblewatch Forge"
sudo -u bramble git -C /srv/bramblewatch/app config user.email "forge@bramblewatch.local"
sudo -u bramble git -C /srv/bramblewatch/app remote set-url origin git@github.com:niklas-sparfeld/DoToDeKo.git

# VM-only deploy key with write access to the game repository.
if [ ! -f /home/bramble/.ssh/id_ed25519 ]; then
  sudo -u bramble ssh-keygen -q -t ed25519 -N "" -C "bramblewatch-forge" -f /home/bramble/.ssh/id_ed25519
fi
ssh-keyscan github.com 2>/dev/null > /home/bramble/.ssh/known_hosts
chown -R bramble:bramble /home/bramble/.ssh
chmod 700 /home/bramble/.ssh
chmod 600 /home/bramble/.ssh/id_ed25519 /home/bramble/.ssh/known_hosts

install -m 644 /srv/bramblewatch/app/infra/systemd/bramblewatch.service /etc/systemd/system/bramblewatch.service
install -m 644 /srv/bramblewatch/app/infra/systemd/opencode.service /etc/systemd/system/opencode.service
install -m 644 /srv/bramblewatch/app/infra/systemd/opencode-proxy.service /etc/systemd/system/opencode-proxy.service
install -m 644 /srv/bramblewatch/app/infra/systemd/opencode-proxy-reload.path /etc/systemd/system/opencode-proxy-reload.path
install -m 644 /srv/bramblewatch/app/infra/systemd/opencode-proxy-reload.service /etc/systemd/system/opencode-proxy-reload.service
install -m 644 /srv/bramblewatch/app/infra/systemd/bramblewatch-sync.service /etc/systemd/system/bramblewatch-sync.service
install -m 644 /srv/bramblewatch/app/infra/systemd/bramblewatch-sync.timer /etc/systemd/system/bramblewatch-sync.timer
install -m 755 /srv/bramblewatch/app/infra/bramble-deploy /usr/local/bin/bramble-deploy
install -m 755 /srv/bramblewatch/app/infra/bramblewatch-sync /usr/local/bin/bramblewatch-sync
install -o bramble -g bramble -m 600 /dev/null /srv/bramblewatch/data/deploy.lock
install -o bramble -g bramble -m 644 /srv/bramblewatch/app/infra/Caddyfile /srv/bramblewatch/config/Caddyfile

cat > /etc/sudoers.d/bramble-deploy <<'EOF'
bramble ALL=(root) NOPASSWD: /usr/bin/systemctl restart bramblewatch.service
EOF
chmod 440 /etc/sudoers.d/bramble-deploy

# The stock caddy unit listens on port 80; only our 8444 proxy is used.
systemctl disable --now caddy.service 2>/dev/null || true
systemctl daemon-reload
systemctl enable bramblewatch.service opencode.service opencode-proxy.service opencode-proxy-reload.path bramblewatch-sync.timer
