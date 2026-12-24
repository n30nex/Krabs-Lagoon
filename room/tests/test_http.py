import contextlib
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import unittest
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from tests.test_room import record

ROOT = Path(__file__).resolve().parents[1]


def get(base, path):
    with urlopen(base+path, timeout=3) as r:
        return json.load(r)


@contextlib.contextmanager
def running(**config):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0)); port=sock.getsockname()[1]
    env={k:v for k,v in os.environ.items() if not k.startswith("LAGOON_")}
    env.update(config)
    base=f"http://127.0.0.1:{port}"
    process=subprocess.Popen([sys.executable,"-m","uvicorn","app.main:app","--host","127.0.0.1",
                              "--port",str(port),"--no-access-log"],cwd=ROOT,env=env,
                             stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        for _ in range(180):
            if process.poll() is not None:
                raise RuntimeError("Viewer did not start")
            try:
                get(base,"/api/health");break
            except (URLError,OSError):
                time.sleep(.1)
        else:
            raise RuntimeError("Viewer did not become ready")
        yield base
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill();process.wait()


class HttpTests(unittest.TestCase):
    def test_clean_demo_and_read_only_surface(self):
        with running() as base:
            state=get(base,"/api/page/state")
            self.assertEqual(state["mode"],"demo")
            self.assertEqual(len(get(base,"/api/room/messages?limit=1")["messages"]),1)
            with urlopen(base+"/") as response:
                self.assertIn("frame-ancestors 'none'",response.headers["Content-Security-Policy"])
                self.assertIn("Krabs Lagoon",response.read().decode())
            for path,method,code in [("/api/room/messages","POST",405),("/api/nodes","DELETE",405),
                                     ("/api/events","GET",404),("/app/room.py","GET",404),
                                     ("/api/packets?limit=121","GET",422)]:
                with self.subTest(path=path), self.assertRaises(HTTPError) as exc:
                    urlopen(Request(base+path,method=method),timeout=3)
                self.assertEqual(exc.exception.code,code)
            with urlopen(base+"/api/health") as r:
                self.assertEqual(r.headers["Cache-Control"],"no-store")
            with urlopen(Request(base+"/api/health",method="HEAD")) as r:
                self.assertEqual((r.status,r.read()),(200,b""))

    @unittest.skipUnless(os.name=="posix","PTYs require POSIX")
    def test_serial_pipeline_with_no_hardware_or_rf(self):
        import pty
        master,slave=pty.openpty()
        try:
            for enabled in ("0","1"):
                with self.subTest(enabled=enabled), running(LAGOON_MODE="serial",LAGOON_DEVICE=os.ttyname(slave),
                                                           LAGOON_PUBLISH_CHAT=enabled) as base:
                    for _ in range(40):
                        if get(base,"/api/health")["serial"]=="connected":break
                        time.sleep(.05)
                    self.assertEqual(get(base,"/api/health")["serial"],"connected")
                    self.assertFalse(get(base,"/api/page/state")["messages"])
                    os.write(master, record("direct_message",text="PRIVATE_FIXTURE")+b"\n")
                    os.write(master, record("room_message",text="Hello from a synthetic serial port")+b"\r\n")
                    os.write(master, record("packet",direction="rx",packet_type=2,snr=-3,rssi=-82,raw="PRIVATE_FIXTURE")+b"\n")
                    os.write(master, record("node_seen",public_key_prefix="b7b7b7b7",role="room")+b"\n")
                    for _ in range(50):
                        s=get(base,"/api/page/state")
                        if s["nodes"]:break
                        time.sleep(.05)
                    self.assertNotIn("PRIVATE_FIXTURE",json.dumps(s))
                    self.assertEqual(len(s["packets"]),1)
                    self.assertEqual(len(s["nodes"]),1)
                    self.assertEqual(len(s["messages"]),int(enabled))
        finally:
            os.close(master);os.close(slave)
