"""Build one shareable, read-only Lagoon snapshot from MeshCore Canada's Beacon."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import time
from urllib.request import Request, urlopen


API = "https://live.meshcore.ca/api/v1/"
ENDPOINTS = ("nodes?limit=1000", "routes?limit=150", "stats/overview")
HEX_KEY = re.compile(r"[a-f0-9]{64}", re.I)
IATA = re.compile(r"[A-Z0-9]{3}")
MAX_BYTES = 3_000_000
DAY = 86_400_000


def fetch(path):
    req = Request(API + path, headers={"Accept": "application/json", "User-Agent": "Krabs-Lagoon/2 (+https://github.com/n30nex/Krabs-Lagoon)"})
    with urlopen(req, timeout=9) as response:
        if response.headers.get_content_type() != "application/json":
            raise ValueError("Beacon did not return JSON")
        body = response.read(MAX_BYTES + 1)
        if len(body) > MAX_BYTES:
            raise ValueError("Beacon response exceeded the size limit")
        return json.loads(body)


def epoch_ms(value, now):
    return value if type(value) is int and 946684800000 <= value <= now + 60_000 else None


def count(value):
    return value if type(value) is int and value >= 0 else None


def public_id(key):
    digest = hashlib.sha256(("lagoon-r1:" + key.lower()).encode()).hexdigest()
    return "h_" + digest[:16]


def normalize(directory, routes, stats, now):
    if (not isinstance(directory, dict) or not isinstance(directory.get("items"), list)
            or not isinstance(routes, list) or not isinstance(stats, dict)
            or any(count(stats.get(k)) is None for k in ("activeObservers", "totalPackets", "windowHours"))
            or not (epoch_ms(stats.get("since"), now) and epoch_ms(stats.get("until"), now))
            or not stats["since"] < stats["until"] or not stats["windowHours"]):
        raise ValueError("Unexpected Beacon response; keeping the previous snapshot")
    nodes, lookup = {}, {}
    for radio in directory["items"]:
        if not isinstance(radio, dict):
            continue
        key, uid = radio.get("publicKey"), radio.get("id")
        if not isinstance(key, str) or not HEX_KEY.fullmatch(key) or not isinstance(uid, str) or not uid:
            continue
        rid = public_id(key)
        heard = [(x.get("lastHeard") or 0, x["iata"]) for x in radio.get("iatas") or []
                 if isinstance(x, dict) and isinstance(x.get("iata"), str) and IATA.fullmatch(x["iata"])
                 and epoch_ms(x.get("lastHeard"), now)]
        role = {"room_server": "room", "room": "room", "companion": "companion", "repeater": "repeater",
                "observer": "observer"}.get(radio.get("nodeTypeName"), "other")
        last = epoch_ms(radio.get("lastSeen"), now)
        name = radio.get("name")
        name = " ".join(name.split())[:100] if isinstance(name, str) else ""
        if not name or HEX_KEY.search(name):
            name = "Unnamed node"
        lookup[uid] = (rid, key.lower())
        if rid not in nodes or (last or 0) > (nodes[rid]["lastSeen"] or 0):
            nodes[rid] = {"id": rid, "name": name, "role": role, "observer": radio.get("isObserver") is True,
                          "cluster": max(heard)[1] if heard else "Mesh", "lastSeen": last}
    if directory["items"] and not nodes:
        raise ValueError("Node list contained no valid identities")

    def resolve(hop):
        if not isinstance(hop, dict) or hop.get("ambiguous") or not isinstance(hop.get("node"), dict):
            return None
        node = hop["node"]
        ident = hop.get("nodeId")
        if not isinstance(ident, str) or node.get("id") != ident or ident not in lookup:
            return None
        rid, key = lookup[ident]
        return rid if isinstance(node.get("publicKey"), str) and node["publicKey"].lower() == key else None

    edges = {}
    route_ids = set()
    for route in routes:
        if not isinstance(route, dict) or not isinstance(route.get("hops"), list):
            continue
        seen = epoch_ms(route.get("lastSeen"), now)
        route_id = count(route.get("id"))
        if not seen or now - seen > 3 * DAY or route_id is None or route_id in route_ids:
            continue
        route_ids.add(route_id)
        # Never bridge a missing, ambiguous, or out-of-sample hop.
        hops = [resolve(h) for h in route["hops"]]
        pairs = {tuple(sorted((a, b))) for a, b in zip(hops, hops[1:]) if a and b and a != b}
        for pair in pairs:
            hits, last = edges.get(pair, (0, 0))
            edges[pair] = (hits + 1, max(last, seen))
    return {"schema": 2, "generatedAt": now, "nodes": sorted(nodes.values(), key=lambda n: n["id"]),
            "links": [{"from": a, "to": b, "routes": hits, "lastSeen": last}
                      for (a, b), (hits, last) in sorted(edges.items())],
            "stats": {k: stats[k] for k in ("activeObservers", "totalPackets", "windowHours", "since", "until")},
            "coverage": {"directoryHasMore": directory.get("hasMore") is True, "sampledRoutes": len(route_ids)}}


def publish(output, reader=fetch):
    payloads = [reader(path) for path in ENDPOINTS]
    snapshot = normalize(*payloads, int(time.time() * 1000))
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=output.parent, delete=False, suffix=".tmp") as f:
        temp = Path(f.name)
        try:
            json.dump(snapshot, f, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
            f.flush()
            os.fsync(f.fileno())
            f.close()
            temp.chmod(0o644)
            os.replace(temp, output)
        finally:
            temp.unlink(missing_ok=True)
    return snapshot


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parent / "public/data/snapshot.json")
    s = publish(parser.parse_args().output)
    print(f"Published {len(s['nodes'])} nodes and {len(s['links'])} route links.")
