#!/usr/bin/env bash
set -euo pipefail

public_key=${ORCA_SSH_PUBLIC_KEY:?ORCA_SSH_PUBLIC_KEY is required}
install -d -m 700 -o orca -g orca /home/orca/.ssh
install -m 600 -o orca -g orca /dev/null /home/orca/.ssh/authorized_keys
printf '%s\n' "$public_key" > /home/orca/.ssh/authorized_keys

mkdir -p /run/sshd
ssh-keygen -A >&2
exec /usr/sbin/sshd -D -e \
  -o AllowUsers=orca \
  -o AuthenticationMethods=publickey \
  -o PasswordAuthentication=no \
  -o KbdInteractiveAuthentication=no \
  -o PermitRootLogin=no \
  -o HostKey=/etc/ssh/ssh_host_ed25519_key
