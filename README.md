# Krabs Lagoon

[Open the Lagoon](https://canadaverse.org/krab/lagoon/) · [MeshCore Canada Beacon](https://live.meshcore.ca/)

A radio-free view of the Canadian mesh. Islands group recently heard nodes by observer region. Select a node to inspect it, search by callsign, or open the Activity tab for network totals.

For room chat and packet activity, see the [Room viewer](room/README.md).
It runs separately from the map and includes an offline demo. Its [MIT license](room/LICENSE)
and [privacy guidance](room/SECURITY.md) apply to the viewer. To run both apps
at once, keep the map on port 8000 and set `LAGOON_PORT=8001` for the Docker demo.

## Run locally

Requires Python 3.9+ and a modern browser. No installation, radio, serial port, account, or API key is needed.

```sh
python snapshot.py
python -m http.server 8000 --bind 127.0.0.1 --directory public
```

Open [localhost:8000](http://localhost:8000/). Run the first command again to refresh. For hosted use, serve **only** `public/` and run `python snapshot.py --output /path/to/public/data/snapshot.json` on a five-minute timer. Serve the JSON with `Cache-Control: no-store`. Assets work from either a domain root or a subdirectory; there is no build step.

## What the map measures

- Three unauthenticated GETs per scheduled refresh: [up to 1,000 recent nodes](https://live.meshcore.ca/api/v1/nodes?limit=1), [up to 150 recent known routes](https://live.meshcore.ca/api/v1/routes?limit=1), and [Beacon's reporting-window totals](https://live.meshcore.ca/api/v1/stats/overview). Visitors share one snapshot; more visitors do not mean more upstream requests.
- A line joins consecutive identified hops only when Beacon's route and directory identities agree. Missing, ambiguous, or out-of-sample hops break the chain. Seeing the same pair twice in one route does not count as two routes. Line style describes **route evidence**, not RF strength, guaranteed delivery, or present reachability.
- Nodes are grouped by the IATA region that most recently heard them, not by their physical positions. Activity windows use individual last-seen times. Packet and active-observer totals use Beacon's own reporting window, which is displayed separately.
- The snapshot contains display names, regional codes, stable display IDs, timestamps and aggregates. It does not export coordinates, raw node keys, packets, message bodies, observer accounts or credentials. No live data is checked into the repository.
- An upstream failure leaves the previous complete snapshot in place. Its original collection time is preserved and the page marks it stale after ten minutes; an outage is not reported as zero activity.

## Tests

```sh
python -m unittest -v
node --test tests/ui.test.js
```

The tests use synthetic fixtures, make no network calls, and do not need a radio. The browser uses the original Canadaverse Lagoon artwork. The upstream [Beacon server](https://github.com/MeshCore-Beacon/beacon-server) is a separate project.
