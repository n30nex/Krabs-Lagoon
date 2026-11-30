import json
from pathlib import Path
import tempfile
import unittest

from snapshot import DAY, ENDPOINTS, normalize, public_id, publish


NOW = 1800000000000
A, B, C = ("a" * 64, "b" * 64, "c" * 64)


def node(i, key, name):
    return {"id": i, "publicKey": key, "name": name, "nodeTypeName": "repeater",
            "lastSeen": NOW - 1000, "iatas": [{"iata": "YKF", "lastHeard": NOW - 1000}],
            "lat": 43.12345, "lng": -80.12345, "owner": "private sentinel"}


def hop(i, key):
    return {"nodeId": i, "node": {"id": i, "publicKey": key}, "hashBytes": key[:2]}


def route(i, hops, at=NOW - 5000):
    return {"id": i, "lastSeen": at, "hops": hops, "observationCount": 993, "raw": "private sentinel"}


STATS = {"totalPackets": 110, "activeObservers": 6, "windowHours": 24, "since": NOW-DAY, "until": NOW}
DIR = {"items": [node("a", A, "Same name"), node("b", B, "Same name"), node("c", C, "Third")], "hasMore": True}


class SnapshotTests(unittest.TestCase):
    def test_privacy_regions_roles_and_time_units(self):
        data = normalize(DIR, [route(1, [hop("a", A), hop("b", B)])], STATS, NOW)
        self.assertEqual(len(data["nodes"]), 3)
        self.assertEqual(data["nodes"][0]["cluster"], "YKF")
        self.assertEqual(data["nodes"][0]["lastSeen"], NOW-1000)
        self.assertEqual(data["stats"]["totalPackets"], 110)
        self.assertNotEqual(public_id(A), public_id(B))
        for text in [A, B, C, "43.12345", "80.12345", "private sentinel", "hashBytes", "publicKey", "observationCount"]:
            self.assertNotIn(text, json.dumps(data))

    def test_no_bridging_an_unknown_or_ambiguous_hop(self):
        for middle in [None, {}, {"hashBytes": "bb"}, hop("b", A), hop("off-page", B),
                       dict(hop("b", B), ambiguous=True), dict(hop("b", B), nodeId="c")]:
            with self.subTest(middle=middle):
                data = normalize(DIR, [route(1,[hop("a", A), middle, hop("c", C)])], STATS, NOW)
                self.assertEqual(data["links"], [])

    def test_distinct_recent_routes_not_signal_strength(self):
        single = route(1, [hop("a", A), hop("b", B), hop("a", A)])
        reverse = route(2, [hop("b", B), hop("a", A)], NOW-100)
        old = route(3, [hop("c", C), hop("a", A)], NOW-4*DAY)
        result = normalize(DIR, [single, single, reverse, old], STATS, NOW)
        self.assertEqual(len(result["links"]), 1)
        self.assertEqual((result["links"][0]["routes"],result["links"][0]["lastSeen"]), (2,NOW-100))
        self.assertNotIn("snr", result["links"][0])

    def test_malformed_is_not_an_empty_network(self):
        self.assertEqual(normalize({"items":[]}, [], STATS, NOW)["nodes"], [])
        for directory, routes, stats in [({}, [], STATS), (DIR, {}, STATS), (DIR, [], {}),
                                        ({"items":[{"id":"not-a-key"}]}, [], STATS)]:
            with self.assertRaises(ValueError):
                normalize(directory, routes, stats, NOW)

    def test_failed_refresh_keeps_old_snapshot(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"snapshot.json"
            path.write_text("last good")
            for sequence in [(DIR, [], {}), (DIR, OSError("unavailable"))]:
                items = iter(sequence)
                def read(endpoint):
                    self.assertIn(endpoint, ENDPOINTS)
                    value = next(items)
                    if isinstance(value, Exception):
                        raise value
                    return value
                with self.assertRaises((OSError, ValueError)):
                    publish(path, read)
                self.assertEqual(path.read_text(), "last good")
                self.assertEqual(list(path.parent.iterdir()), [path])


if __name__ == "__main__":
    unittest.main()
