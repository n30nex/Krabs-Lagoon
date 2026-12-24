# Krabs Lagoon Room

A read-only MeshCore room chat viewer in an illustrated underwater radio
desk. Open a monitor to enlarge it, switch to **Readable** for a transcript,
or use the chat-first layout on a phone. The [Beacon network map](../README.md)
runs independently at the repository root.

This directory includes the history of [Krabs-Lagoon-Room through commit
5f9b5b1](https://github.com/n30nex/Krabs-Lagoon-Room/commit/5f9b5b19b98d4177d6f3eb4810da4b0d556cd645).

![Desktop room viewer with explicitly synthetic demo messages](docs/room-demo.png)

## Try it without a radio

```sh
git clone https://github.com/n30nex/Krabs-Lagoon.git
cd Krabs-Lagoon/room
docker compose up --build
```

Open **[localhost:8000](http://localhost:8000)**. The demo runs locally
with invented messages, packet samples and heard stations. No sign-in,
radio, MQTT broker, external tile server or cloud API is needed. After the
initial dependency download, the demo works offline. Stop with Ctrl+C.

Run all viewer commands from `room/`. If the map is already using port 8000,
set `LAGOON_PORT=8001` for Docker Compose or use `--port 8001` with Uvicorn,
then open [localhost:8001](http://localhost:8001).

Without Docker (Python 3.11+, Linux/macOS):

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

On Windows PowerShell, use `py -m venv .venv` and substitute
`.\.venv\Scripts\python.exe` for `.venv/bin/python` in the last two commands.

## Connect your own room

Use a compatible MeshCore room server that emits **KLJSON v1 over USB at
115200 baud**. Ordinary companion firmware and the public Beacon API are not
substitutes. The [optional Heltec V3 adapter and build guide](firmware/README.md)
are included for operators who do not already have a compatible exporter.

Example for Linux with Docker Compose; replace the placeholder with your own
device. The base Compose file maps **no hardware** and binds only to loopback.

```sh
export LAGOON_DEVICE=/dev/serial/by-id/YOUR-ROOM-RADIO
export LAGOON_DEVICE_GID="$(stat -Lc %g "$LAGOON_DEVICE")"
docker compose -f compose.yaml -f compose.serial.yaml up --build
```

This shows packet activity and pseudonymous heard nodes but **does not share
real room text**. Only after participants agree to the web audience, set
`LAGOON_PUBLISH_CHAT=1` in your environment and recreate the viewer with
the same Compose command. The viewer cannot write to the room. To run natively,
set `LAGOON_MODE=serial` and `LAGOON_DEVICE` to a local serial path (or
Windows COM port) before starting Uvicorn. Don't share the device with another
serial program. Run one Uvicorn worker per radio. A disconnected device shows
as waiting and retries locally.

## What is visible

The chat monitor shows up to 100 accepted posts. Packet Watch shows up to 120
metadata samples, and Heard Nodes shows up to 80 recent station pseudonyms.
Times are local receipt times displayed in the browser's timezone. Counters
are **retained items**, not lifetime traffic totals. Restarting clears the
history and rotates the station pseudonyms. No raw-console, administration,
transmission or database-download API is provided. See [SECURITY.md](SECURITY.md)
before publishing your viewer; loopback is the intended starting point.

Public read-only endpoints: `/api/page/state`, `/api/health`,
`/api/room/messages`, `/api/packets`, and `/api/nodes`. The following is an
*invented* example of a complete USB input line, **not** an HTTP upload:

```text
KLJSON {"schema":1,"source":"room_server","type":"room_message","sender_key_prefix":"a0a1","text":"Radio check from the demo dock."}
```

The viewer is a portable edition of the original Canadaverse room UI and art.
It does not include the historical deployment, site-specific setup scripts,
logs or user data. [MIT license](LICENSE); upstream firmware notices are retained separately.

## Verify

```sh
python -m unittest discover -v
python tools/check_public_tree.py
```

The Linux suite also drives a simulated USB serial port through the real HTTP
service. CI checks the Docker demo, phone/desktop layouts and builds the
optional adapter from pinned public firmware source. No real radio is needed.
