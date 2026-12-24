import json
import unittest
from unittest.mock import Mock

from app.receiver import Lines, Receiver
from app.room import MAX_LINE, Room, seed_demo


def record(kind, **fields):
    return b"KLJSON " + json.dumps(dict(schema=1, source="room_server", type=kind, **fields)).encode()


class PrivacyTests(unittest.TestCase):
    def test_demo_is_separate_from_live(self):
        demo=Room()
        seed_demo(demo)
        self.assertEqual((demo.snapshot()["mode"],len(demo.snapshot()["messages"])),("demo",3))
        live=Room("serial")
        with self.assertRaises(ValueError):
            seed_demo(live)
        self.assertFalse(live.ingest(record("room_message",text="withheld")))
        self.assertFalse(live.snapshot()["messages"])
        self.assertIsNone(live.snapshot()["last_event"])

    def test_only_accepted_posts_and_metadata_are_projected(self):
        room=Room("serial",True,clock=lambda:100)
        fields={"lat":43.123456,"raw":"PRIVATE_FIXTURE","name":"PRIVATE_FIXTURE",
                "sender":"PRIVATE_FIXTURE","ssid":"PRIVATE_FIXTURE","password":"PRIVATE_FIXTURE"}
        key="abcdef9876543210"
        self.assertTrue(room.ingest(record("room_message",text="A < B & C",sender_key_prefix=key,**fields)))
        self.assertTrue(room.ingest(record("packet",direction="rx",packet_type=2,snr=-2.5,rssi=-91,**fields)))
        self.assertTrue(room.ingest(record("node_seen",public_key_prefix=key,role="repeater",**fields)))
        s=room.snapshot()
        self.assertEqual(s["messages"][0]["sender"],s["nodes"][0]["label"])
        self.assertEqual(s["messages"][0]["text"],"A < B & C")
        self.assertEqual(s["packets"][0]["rssi"],-91)
        self.assertEqual(s["last_event"],100)
        for forbidden in ("PRIVATE_FIXTURE", key, "43.123456", "ssid", "password", "latitude"):
            self.assertNotIn(forbidden,json.dumps(s))

    def test_unknown_lines_direct_messages_and_diagnostics_drop(self):
        r=Room("serial",True)
        for bad in [b"ROOM: private console text", b"prefix "+record("room_message",text="no"),
                    record("direct_message",text="no"),record("room_message",text="no",retry=True),
                    record("room_message",text="no",diagnostic=True),b"KLJSON []",
                    b"KLJSON "+b"["*1200+b"]"*1200,record("room_message",text="a"*4096),
                    b'KLJSON {"type":"room_message","schema":true,"source":"room_server","text":"ignored"}',
                    b'KLJSON {"type":"room_message","schema":1,"source":"console","text":"ignored"}']:
            with self.subTest(size=len(bad)):
                self.assertFalse(r.ingest(bad))
        self.assertEqual(r.sequence,0)

    def test_limits_pseudonyms_and_untrusted_values(self):
        r=Room("serial",True)
        for i in range(170):
            r.ingest(record("room_message",text="word "*80))
            r.ingest(record("node_seen",public_key_prefix=f"{i:08x}",role={"bad":"ignored"}))
            r.ingest(record("packet",direction="rx",packet_type=3,rssi="n/a",snr=float("nan")))
        s=r.snapshot()
        self.assertEqual((len(s["messages"]),len(s["nodes"]),len(s["packets"])),(100,80,120))
        self.assertLessEqual(len(s["messages"][0]["text"]),240)
        self.assertIsNone(s["packets"][0]["snr"])
        self.assertIsNone(s["packets"][0]["rssi"])
        self.assertEqual(s["nodes"][0]["role"],"node")
        self.assertNotEqual(r.alias("abcd"),Room("serial").alias("abcd"))

    def test_reader_never_treats_a_truncated_tail_as_a_record(self):
        r=Room("serial",True)
        line=record("room_message",text="allowed")
        reader=Lines(r.ingest)
        reader.feed(b"x"*MAX_LINE+b"x")
        reader.feed(line+b"\n"+line[:10])
        self.assertEqual(r.sequence,0)
        reader.feed(line[10:]+b"\r\n")
        self.assertEqual(r.sequence,1)

    def test_passive_open(self):
        module=Mock()
        p=Receiver(Room("serial"),"fixture-port").open_device(module)
        self.assertEqual(p.port,"fixture-port")
        self.assertFalse(p.dtr or p.rts)
        p.open.assert_called_once_with()
        p.write.assert_not_called()
