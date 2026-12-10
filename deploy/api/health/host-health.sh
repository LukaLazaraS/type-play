#!/bin/bash
# The host's numbers for the API's daily health report (apps/server/src/notify/health-report.ts, 2026-12-04): what the API
# container can't see itself. Run by root every 15 minutes (typeplay-host-health.timer, beside this file; installed by the
# open launch Part 2 deploy, deploy/README.md "Build capacity"). Writes <compose folder>/data/host-health.json, which the
# API reads as /data/host-health.json. Read only otherwise; never prints a secret.
#   kernelOomKills24h  the kernel's "Out of memory: Killed process" lines in the last 24 h (journalctl -k)
#   runnerOomKills     the runner container's memory.events oom_kill count since it started (cgroup v2)
#   containerRestarts  each container's RestartCount; startedLast24h: the ones (re)started in the last 24 h
#   api5xx24h          5xx answers in Caddy's access log of the last 24 h
#   diskUsedPct, memUsedPct
#   buildCacheGB       Docker's build cache (docker system df), GB; `deploy.mjs api` prunes it to 10 GB after each build
set -uo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)" # the compose folder (deploy/api on the server)
OUT="$DIR/data/host-health.json"
cd "$DIR" || exit 1
num() { [[ "$1" =~ ^[0-9]+$ ]] && echo "$1" || echo null; }
oom=$(journalctl -k --since "-24h" --no-pager 2>/dev/null | grep -c "Out of memory: Killed process")
runner=$(docker compose ps -q runner 2>/dev/null | head -1)
rkills=null
if [ -n "$runner" ]; then
  ev=$(find /sys/fs/cgroup -maxdepth 3 -type d -name "docker-${runner}*.scope" 2>/dev/null | head -1)
  [ -n "$ev" ] && rkills=$(num "$(awk '/^oom_kill /{print $2}' "$ev/memory.events")")
fi
since=$(date -u -d "-24 hours" +%s)
restarts=""; started=""
for id in $(docker compose ps -aq 2>/dev/null); do
  read -r name count at < <(docker inspect -f '{{.Config.Labels}} {{.RestartCount}} {{.State.StartedAt}}' "$id" 2>/dev/null |
    sed -E 's/.*com\.docker\.compose\.service:([^ ]+).*\] ([0-9]+) (.*)/\1 \2 \3/')
  [ -z "${name:-}" ] && continue
  restarts+="\"$name\":$(num "$count"),"
  [ "$(date -u -d "$at" +%s 2>/dev/null || echo 0)" -gt "$since" ] && started+="\"$name\","
done
caddy=$(docker compose ps -q caddy 2>/dev/null | head -1)
fivexx=null
[ -n "$caddy" ] && fivexx=$(docker logs --since 24h "$caddy" 2>&1 | grep -cE '"status":5[0-9]{2}')
disk=$(df -P / | awk 'NR==2 { sub("%", "", $5); print $5 }')
# docker system df prints sizes as 1.5kB / 107.3GB / 0B: to GB with one decimal.
cache=$(docker system df --format '{{.Type}}\t{{.Size}}' 2>/dev/null | awk -F'\t' '$1 == "Build Cache" {
  v = $2; u = $2; gsub(/[0-9.]/, "", u); sub(/[A-Za-z]+$/, "", v)
  m = (u == "TB") ? 1000 : (u == "GB") ? 1 : (u == "MB") ? 0.001 : (u == "kB" || u == "KB") ? 0.000001 : 0
  printf "%.1f", v * m }')
[[ "$cache" =~ ^[0-9]+(\.[0-9])?$ ]] || cache=null
mem=$(free | awk '/^Mem:/ { printf "%d", ($2 - $7) * 100 / $2 }')
printf '{"at":"%s","kernelOomKills24h":%s,"runnerOomKills":%s,"containerRestarts":{%s},"startedLast24h":[%s],"api5xx24h":%s,"diskUsedPct":%s,"memUsedPct":%s,"buildCacheGB":%s}\n' \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(num "$oom")" "$rkills" "${restarts%,}" "${started%,}" "$(num "$fivexx")" "$(num "$disk")" "$(num "$mem")" "$cache" > "$OUT.tmp" &&
  mv "$OUT.tmp" "$OUT"
