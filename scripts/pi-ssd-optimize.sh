#!/usr/bin/env bash
#
# pi-ssd-optimize.sh — reduce SSD/NVMe write wear on a Raspberry Pi host.
#
# HomeVault's own write volume is handled inside the application (WAL journaling,
# split backups, capped container logs). This script covers the writes the OS
# makes underneath it, which on a stock Raspberry Pi OS install are larger than
# the application's:
#
#   1. journald writes system logs to /var/log/journal on every boot, forever.
#   2. dphys-swapfile puts swap on the SSD; swapping there is heavy, sustained
#      write traffic exactly when the machine is already struggling.
#   3. The root/data filesystem records an access time for every file READ.
#
# Runs in dry-run mode by default and prints what it would change.
#   ./pi-ssd-optimize.sh            # show what would change
#   ./pi-ssd-optimize.sh --apply    # make the changes
#
set -euo pipefail

APPLY=0
[[ "${1:-}" == "--apply" ]] && APPLY=1

info()  { printf '\033[1;34m▸\033[0m %s\n' "$*"; }
ok()    { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
warn()  { printf '\033[1;33m!\033[0m %s\n' "$*"; }
plan()  { printf '\033[1;35m→\033[0m %s\n' "$*"; }

run() {
  if [[ $APPLY -eq 1 ]]; then
    eval "$@"
  else
    plan "would run: $*"
  fi
}

if [[ $APPLY -eq 1 && $EUID -ne 0 ]]; then
  echo "This script needs root to apply changes. Re-run with: sudo $0 --apply" >&2
  exit 1
fi

echo
info "HomeVault — Raspberry Pi SSD write-reduction"
[[ $APPLY -eq 0 ]] && warn "DRY RUN — nothing will be changed. Re-run with --apply (as root) to commit."
echo

# ── 1. journald: keep system logs in RAM ────────────────────────────────────
# Storage=volatile keeps the journal in /run (tmpfs) instead of /var/log/journal.
# RuntimeMaxUse bounds how much RAM it may consume, which is what keeps this
# from trading disk wear for memory pressure. Logs are lost across reboots —
# that is the trade. Use Storage=persistent if you need boot-to-boot history.
info "journald — move the system journal to RAM (bounded at 32M)"
JOURNALD_CONF=/etc/systemd/journald.conf
if [[ -f $JOURNALD_CONF ]]; then
  if grep -qE '^\s*Storage\s*=\s*volatile' "$JOURNALD_CONF"; then
    ok "already volatile"
  else
    run "cp $JOURNALD_CONF ${JOURNALD_CONF}.bak.\$(date +%Y%m%d%H%M%S)"
    run "sed -i -E 's/^#?\s*Storage\s*=.*/Storage=volatile/; s/^#?\s*RuntimeMaxUse\s*=.*/RuntimeMaxUse=32M/' $JOURNALD_CONF"
    run "grep -q '^Storage=' $JOURNALD_CONF || echo 'Storage=volatile' >> $JOURNALD_CONF"
    run "grep -q '^RuntimeMaxUse=' $JOURNALD_CONF || echo 'RuntimeMaxUse=32M' >> $JOURNALD_CONF"
    run "systemctl restart systemd-journald"
    # Reclaim whatever the persistent journal already wrote.
    run "rm -rf /var/log/journal"
  fi
else
  warn "$JOURNALD_CONF not found — skipping"
fi
echo

# ── 2. swap: get it off the SSD ─────────────────────────────────────────────
# A swapfile on the SSD is the single worst wear source under memory pressure.
# zram gives back a safety margin as compressed RAM instead: roughly 2-3x
# compression on typical workloads, no disk writes at all.
info "swap — disable the on-disk swapfile, use compressed RAM (zram) instead"
if systemctl is-enabled dphys-swapfile &>/dev/null; then
  run "dphys-swapfile swapoff"
  run "systemctl disable --now dphys-swapfile"
  ok "dphys-swapfile will be disabled"
else
  ok "dphys-swapfile already disabled"
fi

if [[ -f /etc/default/zramswap ]] || command -v zramswap &>/dev/null; then
  ok "zram-tools already present"
else
  plan "install zram: apt-get install -y zram-tools"
  run "apt-get install -y zram-tools"
fi
# Size zram at ~50% of RAM; the kernel only allocates pages actually in use, so
# this is a ceiling rather than a reservation.
run "sed -i -E 's/^#?\s*PERCENT=.*/PERCENT=50/' /etc/default/zramswap 2>/dev/null || true"
run "systemctl restart zramswap 2>/dev/null || true"
echo

# ── 3. filesystem: stop writing an access timestamp on every read ───────────
# relatime (the default) still writes atime once a day per file. noatime turns
# that class of write off entirely. commit=60 batches ext4 journal flushes,
# trading up to 60s of writes on power loss for far fewer journal commits.
info "filesystem — noatime + commit=60 on the data filesystem"
DATA_MOUNT=$(df --output=target "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" 2>/dev/null | tail -1 || echo /)
FSTYPE=$(findmnt -no FSTYPE "$DATA_MOUNT" 2>/dev/null || echo unknown)
CURRENT_OPTS=$(findmnt -no OPTIONS "$DATA_MOUNT" 2>/dev/null || echo "")

echo "    mount:   $DATA_MOUNT ($FSTYPE)"
echo "    options: $CURRENT_OPTS"

if [[ "$CURRENT_OPTS" == *noatime* ]]; then
  ok "noatime already set"
else
  warn "noatime is NOT set — every file read writes an access timestamp"
  echo
  echo "    /etc/fstab is not edited automatically: a malformed entry can make"
  echo "    the Pi unbootable. Add these options to the line for $DATA_MOUNT:"
  echo
  if [[ "$FSTYPE" == ext4 ]]; then
    echo "        defaults,noatime,commit=60"
  else
    echo "        defaults,noatime"
    echo "    (commit=60 is ext4-specific; this filesystem is $FSTYPE)"
  fi
  echo
  echo "    Then verify without rebooting:  sudo mount -o remount $DATA_MOUNT"
  echo "                                    findmnt -no OPTIONS $DATA_MOUNT"
fi
echo

# ── 4. report ───────────────────────────────────────────────────────────────
info "Current disk write totals (for a before/after comparison)"
if command -v iostat &>/dev/null; then
  iostat -d -k | head -20
else
  awk '{printf "    %-12s %10.1f MB written\n", $3, $10*512/1024/1024}' /proc/diskstats 2>/dev/null \
    | grep -vE '\s+0\.0 MB' | head -12 || true
  echo "    (install sysstat for richer output: apt-get install sysstat)"
fi
echo

if command -v smartctl &>/dev/null; then
  info "NVMe health"
  smartctl -A /dev/nvme0 2>/dev/null | grep -iE 'Percentage Used|Data Units Written|Power_On' || \
    warn "could not read SMART data (try: sudo smartctl -A /dev/sda)"
else
  plan "install smartmontools to track drive wear: apt-get install smartmontools"
fi
echo

if [[ $APPLY -eq 0 ]]; then
  warn "Dry run complete. Re-run with: sudo $0 --apply"
else
  ok "Applied. Re-check write volume in a few days with: $0"
fi
