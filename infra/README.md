# Bramblewatch VM

The shared server, the sandboxed OpenCode web UI and the git checkout all live inside one Lima VM named `bramblewatch`. The macOS host only runs the hypervisor and forwards TCP ports 8443 (game) and 8444 (OpenCode web UI). Nothing from the host filesystem is mounted into the VM.

## What runs inside the VM

- `bramblewatch.service`: `node server.mjs --https` from `/srv/bramblewatch/app` on port 8443, as user `bramble`.
  - `BRAMBLEWATCH_ENV_FILE=/srv/bramblewatch/config/.env`
  - `BRAMBLEWATCH_STATE=/srv/bramblewatch/data/state.json`
  - `BRAMBLEWATCH_CERTS=/srv/bramblewatch/certs`
- `opencode.service`: `opencode serve --hostname 127.0.0.1 --port 4096` in `/srv/bramblewatch/app`, as user `bramble`. The web UI uses HTTP Basic auth (username `opencode`) with the separate random password in `OPENCODE_PASSWORD` at `/srv/bramblewatch/config/opencode.env`. Fetch it with `limactl shell bramblewatch sudo cat /srv/bramblewatch/config/opencode.env`.
- `opencode-proxy.service`: Caddy listening on HTTPS 8444 with the existing `bramblewatch.sparfeld.eu` certificate, forwarding to OpenCode on `127.0.0.1:4096`.
- `bramblewatch-sync.timer` / `bramblewatch-sync.service`: every 60 seconds, fetch `origin/main` as `bramble`; when `/srv/bramblewatch/app` is clean `main` with no local commits ahead, fast-forward it and restart `bramblewatch.service` if the commit changed. It skips a dirty tree, local commits, or a held deploy lock, and never pushes.
- VM-only GitHub deploy key in `/home/bramble/.ssh/id_ed25519` (write access to `niklas-sparfeld/DoToDeKo`).

Game users reach the game at `https://bramblewatch.sparfeld.eu:8443` and the OpenCode web UI at `https://bramblewatch.sparfeld.eu:8444`. Public access requires the router to forward host ports 8443 and 8444 to this Mac, as 8443 already is.

To sign a browser in for the first time, open the UI with the OpenCode password once (URL-encode special characters):

```text
https://bramblewatch.sparfeld.eu:8444/?password=<OPENCODE_PASSWORD>
```

The UI stores the token and strips the query; afterwards plain `https://bramblewatch.sparfeld.eu:8444/` works in that browser. HTTP Basic auth also works with username `opencode` and the same password. OpenCode's interactive background service is disabled inside the VM so only `opencode.service` (`127.0.0.1:4096`) runs; `opencode pair` is not used.

## Deploying changes

Changes pushed to `origin/main` reach the game automatically: `bramblewatch-sync.timer` checks every ~60 seconds and fast-forwards the VM checkout when it is clean `main` with no local commits ahead, then restarts `bramblewatch.service` if `HEAD` changed. Uncommitted edits in `/srv/bramblewatch/app` pause auto-sync, so run `bramble-deploy` when finished.

From the host checkout, for an immediate sync after integrating into `main` and pushing (optional; auto-sync would pick it up):

```bash
bash infra/vm-deploy.sh
```

This fast-forwards `origin/main` inside the VM and restarts the game server only if `HEAD` changed.

From inside the VM (OpenCode web UI terminal as `bramble`, or from the host shell):

```bash
bramble-deploy "Describe the change"
```

```bash
limactl shell bramblewatch sudo -u bramble -H bash -lc 'cd /srv/bramblewatch/app && bramble-deploy "Describe the change"'
```

`bramble-deploy` runs `node catalog.mjs` and `node tools/check.mjs`, commits any changes, rebases onto `origin/main`, retests, pushes `main`, and restarts `bramblewatch.service`. On clean `main` it also pushes existing local commits ahead of `origin/main`. If a rebase conflicts, resolve and stage the files, run `git rebase --continue`, then run `bramble-deploy` again.

`bramblewatch-sync`, `bramble-deploy`, and `vm-deploy.sh` coordinate through the shared deploy lock `/srv/bramblewatch/data/deploy.lock`. Auto-sync never pushes; only `bramble-deploy` or a host push updates `origin/main`. Concurrent host pushes can still race with a VM push — rerun `bramble-deploy` to rebase again, or `git pull --ff-only`/`vm-deploy.sh` after a host push.

## One-time setup / migration

Prerequisites on the host: `lima` (`brew install lima`), `.env`, `.certs/`, `.bramblewatch-state.json`, and OpenCode credentials (`opencode auth export deepseek`). The repo must already be pushed to `main` because provisioning clones it.

```bash
limactl create --name bramblewatch --tty=false infra/lima.yaml
# stop the old host game server first if it is still listening on 8443
bash infra/setup-vm.sh
```

`setup-vm.sh` copies secrets/certs/state into the VM, imports the host OpenCode DeepSeek credential, configures the default model, starts OpenCode and the proxy, starts the game server and prints the VM's public deploy key. Add that key to the GitHub repo under **Settings → Deploy keys** with **Allow write access** enabled.

Optional autostart at login:

```bash
limactl autostart enable bramblewatch
```

## Operations

The default Lima login is the unprivileged `lima` user. For checkout commands use
`limactl shell bramblewatch sudo -u bramble -H bash -lc 'cd /srv/bramblewatch/app && git status -sb'`.
On the host, verify that Lima forwards both ports. These listeners should be Lima forwarders.

```bash
lsof -nP -iTCP:8443 -sTCP:LISTEN
lsof -nP -iTCP:8444 -sTCP:LISTEN
```

```bash
limactl list
limactl shell bramblewatch
limactl shell bramblewatch sudo systemctl status bramblewatch opencode opencode-proxy bramblewatch-sync.timer
limactl shell bramblewatch sudo systemctl list-timers bramblewatch-sync.timer
limactl shell bramblewatch sudo journalctl -u bramblewatch -f
limactl shell bramblewatch sudo journalctl -u bramblewatch-sync -f
limactl shell bramblewatch sudo journalctl -u opencode -f
limactl stop bramblewatch
limactl start bramblewatch
```

OpenCode web UI logs show the password-protected server URL locally at `http://127.0.0.1:4096`; from the host use `limactl tunnel` or `limactl shell` to check it. For a host-side check of the proxied UI:

```bash
pw=$(limactl shell bramblewatch sudo sed -n 's/^OPENCODE_PASSWORD=//p' /srv/bramblewatch/config/opencode.env)
curl --resolve bramblewatch.sparfeld.eu:8444:127.0.0.1 -u "opencode:$pw" https://bramblewatch.sparfeld.eu:8444/api/info
```

(`--resolve` avoids relying on NAT hairpinning; from outside the LAN the normal hostname works once port 8444 is forwarded.)

The `opencode-proxy-reload.path` systemd unit restarts Caddy when `cert.mjs` atomically replaces the certificate, so renewals are picked up automatically.

The game server's automatic A-record update uses the internet.bs API. internet.bs only accepts API calls from IPs listed in **My Account → My Profile → Reseller Settings → API allowed IP address(es)**, so when the ISP changes the Mac's public IPv4, update that allowlist too. Until then `journalctl -u bramblewatch` shows `NOT allowed to access your account` and the public hostname keeps resolving to the old IP; the sync succeeds on its next 15-minute tick after the allowlist is updated.

To back up the authoritative state (the host `.bramblewatch-state.json` is now only a stale pre-migration copy; `setup-vm.sh` copies state only when the VM has none):

```bash
limactl copy bramblewatch:/srv/bramblewatch/data/state.json .bramblewatch-state.json
```

The server loads current format 5 directly. When the development campaign
cutover (`BRAMBLEWATCH_PARTY_MAP=1`) loads a format 4 file, it validates the
whole file and every run and nested checkpoint, writes the untouched original
beside it as `<stateFile>.v4.bak` (for example
`/srv/bramblewatch/data/state.json.v4.bak`), then atomically replaces the state
file. Production without the switch keeps format 4 directly until the final
launch. Corrupt, older than 4, future or partially invalid files stop startup
with a diagnostic and are never overwritten or replaced by a fresh run.

To recover, stop the service, check `journalctl -u bramblewatch`, and restore
the matching previous release together with the untouched `.v4.bak` backup.
Restoring that backup discards every write made after the conversion, including
chat and later campaign progress; keep a copy of the newer rejected or
migrated state before replacing it. Check the backup matches the release's
format before starting, then start the service and verify runs load without
rewriting the file.

To rebuild, remove the instance (`limactl delete --force bramblewatch`), recreate it, and rerun `infra/setup-vm.sh`.

### Game and OpenCode resources

The [game](systemd/bramblewatch.service) and [OpenCode](systemd/opencode.service)
use disjoint guest CPU sets. Check both against [lima.yaml](lima.yaml) before
resizing. Node uses the effective CPU count to size its default test pool.
OpenCode shells and their CI workers share one memory budget. Above
`MemoryHigh` the kernel applies reclaim pressure. At `MemoryMax` it may kill
a process in that service, including OpenCode itself. CPU and IO weights
favor the game where the guest scheduler supports them. Host load, disk and
network are still shared. A deployment can still restart the game.

Direct Lima shells run outside OpenCode's limits. To run a manual check with
the same CPU placement, use the following inside the guest. This creates a
**separate** memory budget, so avoid overlapping it with another full suite.

```bash
sudo systemd-run --wait --pipe --collect --uid=bramble --working-directory=/srv/bramblewatch/app \
  -p AllowedCPUs="$(systemctl show opencode -p EffectiveCPUs --value)" \
  -p MemoryHigh="$(systemctl show opencode -p MemoryHigh --value)" \
  -p MemoryMax="$(systemctl show opencode -p MemoryMax --value)" node tools/check.mjs
```

Provisioning installs the units. Git sync alone does not update installed
service files. For resource-only changes, review installed differences first
and check current usage before lowering limits. From a clean, reviewed VM
checkout, install and verify without restarting the running processes.

```bash
cd /srv/bramblewatch/app
sudo systemd-analyze verify infra/systemd/{bramblewatch,opencode}.service
sudo install -m 644 infra/systemd/{bramblewatch,opencode}.service /etc/systemd/system/
sudo systemctl daemon-reload
systemctl show bramblewatch opencode -p MainPID -p EffectiveCPUs -p MemoryCurrent -p MemoryPeak -p MemoryHigh -p MemoryMax
sudo journalctl -k -b -g 'oom-kill:'
```

For lag reports, record the time and compare kernel events with the game
service's restart log. Compare changes in `cpu.pressure`, `memory.events` and
`io.pressure` under `/sys/fs/cgroup/system.slice/<unit>.service/` over the
play window. Lifetime counters alone cannot identify the cause of one stall.
Use the [World 12 benchmark](../docs/development.md#remote-play-performance)
in an isolated checkout to compare the same battle with idle and busy CPUs.

## Isolation notes

- `infra/lima.yaml` sets `mounts: []`; keep it that way. Never mount the host checkout, home directory, SSH agent or Docker socket into this VM.
- OpenCode and the game share the VM user `bramble` and can read the VM's `.env`, certs and state by design. None of that is on the host filesystem.
- The VM's deploy key is generated inside the VM and only grants write access to this repository.
- Ports 8443 and 8444 are bound on `0.0.0.0` on the host by Lima's port forwarder; OpenCode itself binds only to `127.0.0.1` inside the VM behind Caddy.
