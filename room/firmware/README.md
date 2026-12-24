# Optional Heltec V3 room exporter

The companion viewer listens for the original **KLJSON v1** local event
protocol. Stock room firmware that doesn't emit these events won't generate a
chat feed merely by plugging in USB. Use an already compatible exporter, or
build this explicitly opt-in variant for your **own** intentionally published
room. No firmware binary, room identity or production configuration ships here.
The ordinary upstream environments are unchanged unless this environment is
selected.

**Reference source:** [agessaman/MeshCore at 706d1c7](https://github.com/agessaman/MeshCore/tree/706d1c7ea28ad852aadc48c4c3d1ae9def669b07).
The patch is version-specific; do not force it onto another tree or downgrade
a running node without reviewing your operator's firmware requirements.

From `Krabs-Lagoon/room/` (POSIX shell, Git, Python 3.11+, PlatformIO),
keep the firmware checkout outside the Lagoon repository:

```sh
viewer="$PWD"
fw="$viewer/../../MeshCore-lagoon"
git clone https://github.com/agessaman/MeshCore.git "$fw"
git -C "$fw" checkout --detach 706d1c7ea28ad852aadc48c4c3d1ae9def669b07
git -C "$fw" apply --check "$viewer/firmware/heltec-v3-room-export.patch"
git -C "$fw" apply "$viewer/firmware/heltec-v3-room-export.patch"
python3 firmware/make_local_config.py "$fw"
pio run --project-dir "$fw" --environment Heltec_v3_lagoon_room
```

The generator creates **two independent random initial passwords** in the
firmware checkout's ignored `lagoon-private/credentials.h`; it refuses to
overwrite the file. The adapter environment requires this private header.
Protect the header and built image. Existing radio settings may override
build defaults. Before going on air, configure your region's radio settings
and verify actual access controls using the firmware project's normal tools.
Building does **not** flash a device. No upload or RF test is part of CI.

The exporter hooks the accepted **room post**, not the general decrypted
message handler. It emits packet *metadata* (sampled at most four times per
second) and advert *role* records, without payload bytes, station names,
positions, private keys or Wi-Fi settings. The USB records have short identity
prefixes for correlation; the viewer replaces these with session pseudonyms.
The patch does not add a network publisher or change radio routing.

This patch includes small MIT-licensed context excerpts from MeshCore; see
[the upstream notice](MeshCore-LICENSE.txt). Other firmware components and
toolchains keep their own licenses.
