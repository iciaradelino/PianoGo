#!/usr/bin/env bash
# Runs Audiveris in the test image on one scanned PDF, the way the processing
# service does (src/processing/omr/audiveris.ts), under a CPU and memory limit,
# and prints the wall time, peak memory and whether a project was saved.
#
#   measure.sh <scan.pdf> <cpus> <memory> <out-dir>
#   measure.sh scans/Dichterliebe01-scan.pdf 1 2g results/1cpu-2g
set -euo pipefail

pdf=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
cpus=$2
memory=$3
out=$4
mkdir -p "$out"
out=$(cd "$out" && pwd)
name=$(basename "$pdf" .pdf)

start=$(date +%s)
set +e
docker run --rm --platform linux/amd64 --cpus "$cpus" --memory "$memory" --memory-swap "$memory" \
  -v "$pdf:/in/score.pdf:ro" -v "$out:/out" pianogo-audiveris-spike sh -c '
    /opt/audiveris/bin/Audiveris -batch -transcribe -save -output /out/omr -- /in/score.pdf > /out/log.txt 2>&1
    echo "exit=$?" > /out/status.txt
    echo "peak_bytes=$(cat /sys/fs/cgroup/memory.peak)" >> /out/status.txt
    grep -E "^oom_kill " /sys/fs/cgroup/memory.events >> /out/status.txt
  '
docker_exit=$?
set -e
end=$(date +%s)

project=no
[ -f "$out/omr/score.omr" ] && project=yes
peak=$(grep peak_bytes "$out/status.txt" 2>/dev/null | cut -d= -f2 || echo 0)
printf '%s cpus=%s mem=%s time=%ss peak=%sMiB %s project=%s docker_exit=%s\n' \
  "$name" "$cpus" "$memory" "$((end - start))" "$((peak / 1048576))" \
  "$(grep -E 'exit=|oom_kill' "$out/status.txt" 2>/dev/null | tr '\n' ' ')" "$project" "$docker_exit"
