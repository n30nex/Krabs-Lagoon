"""Generate local-only initial credentials for the optional Heltec build. Never prints values."""
import os
from pathlib import Path
import secrets
import subprocess
import sys


def main(root):
    if not (root / "variants/heltec_v3/platformio.ini").is_file():
        raise SystemExit("Expected a MeshCore source checkout")
    target = "lagoon-private/credentials.h"
    if subprocess.run(["git","-C",str(root),"check-ignore","-q","--",target]).returncode:
        raise SystemExit("Apply the adapter first: its private credentials path must be ignored and untracked")
    folder = root / "lagoon-private"
    if folder.is_symlink():
        raise SystemExit("Refusing a symlinked credential folder")
    folder.mkdir(mode=0o700, exist_ok=True)
    file = folder / "credentials.h"
    admin, room = secrets.token_hex(7), secrets.token_hex(7)
    while room == admin:
        room = secrets.token_hex(7)
    with os.fdopen(os.open(file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as out:
        out.write(f'#pragma once\n#define LAGOON_PRIVATE_CONFIGURED 1\n#define ADMIN_PASSWORD "{admin}"\n#define ROOM_PASSWORD "{room}"\n')
    print("Created lagoon-private/credentials.h. Keep this file and built firmware private.")


if __name__ == "__main__":
    if len(sys.argv)!=2:
        raise SystemExit("Usage: python firmware/make_local_config.py PATH_TO_PATCHED_MESHCORE")
    main(Path(sys.argv[1]).resolve(strict=True))
