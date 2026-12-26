"""Turn a GTFS zip into rail route lines for the viewer's simulated trains.

Usage: python scripts/transit.py data/raw/gtfs.zip
Writes data/derived/transit.json (lists of [east, north] metres).
"""
import csv, io, json, pathlib, sys, zipfile
from geo import xy

z = zipfile.ZipFile(sys.argv[1])
def rows(name): return csv.DictReader(io.TextIOWrapper(z.open(name), "utf-8-sig"))

rail = {r["route_id"] for r in rows("routes.txt") if r["route_type"] in ("0", "1", "2")}
shape_ids = {t["shape_id"] for t in rows("trips.txt") if t["route_id"] in rail}
shapes = {}
for r in rows("shapes.txt"):
    if r["shape_id"] in shape_ids:
        shapes.setdefault(r["shape_id"], []).append((int(r["shape_pt_sequence"]), xy(float(r["shape_pt_lat"]), float(r["shape_pt_lon"]))))
lines = [[p for _, p in sorted(v)] for v in shapes.values()]
pathlib.Path("data/derived").mkdir(parents=True, exist_ok=True)
pathlib.Path("data/derived/transit.json").write_text(json.dumps(lines))
print(len(lines), "rail shapes")
