"""Manage the known_hosts entry for an SSH port published by local Docker."""

import fcntl
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory


def update_known_hosts(action, record, endpoint=None, public_key=None, resource=None):
    if action == "forget" and not record.exists():
        return

    ssh_dir = Path.home() / ".ssh"
    ssh_dir.mkdir(mode=0o700, exist_ok=True)
    known_hosts = (ssh_dir / "known_hosts").resolve()
    with (ssh_dir / ".orca-docker-known-hosts.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        previous = json.loads(record.read_text()) if record.exists() else {}
        contents = known_hosts.read_bytes() if known_hosts.exists() else b""
        lines = contents.splitlines(keepends=True)
        if previous:
            managed_line = previous["line"].encode()
            lines = [line for line in lines if line.rstrip(b"\r\n") != managed_line]

        with TemporaryDirectory(dir=known_hosts.parent) as directory:
            updated = Path(directory) / "known_hosts"
            updated.touch(mode=0o600)
            updated.write_bytes(b"".join(lines))
            if action == "remember":
                key_type, key_data, *_ = public_key.split()
                if key_type != "ssh-ed25519" or not key_data:
                    raise ValueError("Docker did not return an Ed25519 SSH host key")

                # ssh-keygen also removes obsolete hashed entries for a recycled port.
                lookup = subprocess.run(
                    ["ssh-keygen", "-F", endpoint, "-f", updated],
                    stdout=subprocess.DEVNULL,
                )
                if lookup.returncode == 0:
                    subprocess.run(
                        ["ssh-keygen", "-R", endpoint, "-f", updated],
                        stdout=subprocess.DEVNULL, check=True,
                    )
                entry = f"{endpoint} {key_type} {key_data} orca-docker:{resource}"
                with updated.open("ab") as output:
                    if updated.stat().st_size and not updated.read_bytes().endswith(b"\n"):
                        output.write(b"\n")
                    output.write(entry.encode() + b"\n")
                record.write_text(json.dumps({"line": entry}) + "\n")

            if updated.read_bytes() != contents:
                updated.replace(known_hosts)
        if action == "forget":
            record.unlink(missing_ok=True)


if __name__ == "__main__":
    action, record_file, *target = sys.argv[1:]
    update_known_hosts(action, Path(record_file), *target)
