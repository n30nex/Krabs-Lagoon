"""Project USB export records onto the small public display schema."""
from collections import OrderedDict, deque
import hashlib
import json
import math
import re
import secrets
from threading import Lock
import time
import unicodedata

MAX_LINE = 2048
KEY = re.compile(r"(?:[0-9a-fA-F]{2}){2,32}")
ROLES = {"chat", "companion", "repeater", "room", "sensor", "node"}


def text(value):
    if not isinstance(value, str):
        return ""
    # Normalize control/format characters before handing free-form room text to the UI.
    return " ".join("".join(" " if unicodedata.category(c).startswith("C") else c
                            for c in value).split())[:240]


def numeric(value, low, high):
    if type(value) not in (float, int) or not low <= value <= high or not math.isfinite(value):
        return None
    return round(value, 1)


class Room:
    def __init__(self, mode="demo", share_chat=False, clock=time.time):
        self.mode = mode
        self.share_chat = mode == "demo" or share_chat
        self.clock = clock
        self.serial = "not used" if mode == "demo" else "waiting"
        self.messages = deque(maxlen=100)
        self.packets = deque(maxlen=120)
        self.nodes = OrderedDict()
        self.sequence = 0
        self.last_event = None
        self.salt = secrets.token_bytes(24)
        self.lock = Lock()

    def alias(self, prefix):
        if not isinstance(prefix, str) or not KEY.fullmatch(prefix):
            return None
        token = hashlib.blake2s(prefix.lower().encode(), key=self.salt, digest_size=5).hexdigest()
        return "Station " + token.upper()

    def set_serial(self, state):
        with self.lock:
            self.serial = state

    def ingest(self, line):
        if len(line) > MAX_LINE or not line.startswith(b"KLJSON "):
            return False
        try:
            event = json.loads(line[7:].decode("utf-8"))
        except (ValueError, UnicodeError, RecursionError):
            return False
        if not isinstance(event, dict) or type(event.get("schema")) is not int or event["schema"] != 1:
            return False
        if event.get("source") != "room_server" or event.get("diagnostic") or event.get("retry"):
            return False
        kind = event.get("type")
        with self.lock:
            stamp = int(self.clock())
            row = {"id": self.sequence + 1, "ts": stamp}
            if kind == "room_message" and self.share_chat:
                body = text(event.get("text"))
                if not body:
                    return False
                row.update(sender=self.alias(event.get("sender_key_prefix")) or "Room member", text=body)
                self.messages.appendleft(row)
            elif kind == "packet" and event.get("direction") in ("rx", "tx"):
                pkt = event.get("packet_type")
                if type(pkt) is not int or not 0 <= pkt <= 15:
                    return False
                row.update(direction=event["direction"], kind=pkt,
                           rssi=numeric(event.get("rssi"), -160, 0) if event["direction"] == "rx" else None,
                           snr=numeric(event.get("snr"), -40, 40) if event["direction"] == "rx" else None)
                self.packets.appendleft(row)
            elif kind == "node_seen":
                alias = self.alias(event.get("public_key_prefix"))
                if alias is None:
                    return False
                role = event.get("role")
                row.update(label=alias, role=role if isinstance(role, str) and role in ROLES else "node")
                self.nodes[alias] = row
                self.nodes.move_to_end(alias)
                if len(self.nodes) > 80:
                    self.nodes.popitem(last=False)
            else:
                return False
            self.sequence += 1
            self.last_event = stamp
            return True

    def snapshot(self):
        with self.lock:
            return {"schema": 1, "mode": self.mode, "chat_shared": self.share_chat,
                    "serial": self.serial, "last_event": self.last_event,
                    "messages": list(self.messages), "packets": list(self.packets),
                    "nodes": list(reversed(self.nodes.values()))}


def seed_demo(room):
    if room.mode != "demo":
        raise ValueError("Demo data must not enter a live room")
    lines = (
        ("node_seen", {"public_key_prefix": "a0a1", "role": "repeater"}),
        ("node_seen", {"public_key_prefix": "b0b1", "role": "companion"}),
        ("packet", {"direction": "rx", "packet_type": 4, "snr": 7.5, "rssi": -86}),
        ("room_message", {"sender_key_prefix": "a0a1", "text": "Radio check from the dock. Anybody reading?"}),
        ("packet", {"direction": "tx", "packet_type": 3}),
        ("room_message", {"sender_key_prefix": "b0b1", "text": "Loud and clear. The tide clock is still five minutes fast."}),
        ("packet", {"direction": "rx", "packet_type": 2, "snr": 5.5, "rssi": -93}),
        ("room_message", {"sender_key_prefix": "a0a1", "text": "Then we're right on time for the demo net."}),
    )
    for kind, fields in lines:
        room.ingest(b"KLJSON " + json.dumps({"schema": 1, "source": "room_server", "type": kind, **fields}).encode())
